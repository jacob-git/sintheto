import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { createStudioDraftStore, StaleStudioSaveError } from '../src/studio-drafts.mjs';

const cli = new URL('../src/cli.mjs', import.meta.url).pathname;
const route = '/__sintheto/studio';
async function start(root, directory, command = 'studio') {
  const child = spawn(process.execPath, [cli, command, '--port', '0', '--draft-dir', directory],
    { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit'); child.kill(); await exit;
    }
  };
  try {
    const base = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Studio did not bind')), 5000);
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0];
        if (origin) { clearTimeout(timer); resolve(origin); }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('Studio exited: ' + code)); });
    });
    const screen = async () => {
      const r = await fetch(base + route);
      assert.equal(r.status, 200);
      return r.text();
    };
    const version = async () => (await screen()).match(/name="revision" value="([^"]+)"/)[1];
    const post = async (path, data, rev, origin = base, autosave = false) => fetch(base + route + path, { method: 'POST',
      body: new URLSearchParams({ revision: rev ?? await version(), ...data }), redirect: 'manual',
      headers: autosave ? { origin, 'x-sintheto-autosave': '1' } : { origin } });
    const current = async () => (await fetch(base + route + '/export')).json();
    return { base, close, screen, version, post, current };
  } catch (error) {
    await close();
    throw error;
  }
}

test('local Studio saves, copies, switches and restores definitions after restart without preview records', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-studio-local-'));
  const store = join(root, 'drafts');
  let studio;
  t.after(async () => {
    await studio?.close();
    await rm(root, { recursive: true, force: true });
  });
  studio = await start(root, 'drafts');
  assert.match(await studio.screen(), /No drafts saved in this workspace yet/);
  const create = await studio.post('/draft', { goal: 'Create an approval tracker called "Gear Desk" for "Requested gear"' });
  assert.equal(create.status, 303);
  const originalTab = await studio.version();
  assert.equal((await studio.post('/save-copy', { name: 'Procurement <draft>' })).status, 303);
  const stale = await studio.post('/edit', { title: 'Stale <title>', fieldLabel: 'Keep this input' }, originalTab);
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /Edits not saved[\s\S]*Stale &lt;title&gt;[\s\S]*Keep this input/);
  assert.equal((await studio.current()).title, 'Gear Desk');
  const previewRecord = await fetch(studio.base + '/gear-desk/requests', { method: 'POST', redirect: 'manual',
    headers: { origin: studio.base }, body: new URLSearchParams({ text: 'Disposable sample row' }) });
  assert.equal(previewRecord.status, 303);
  const beforeAutosave = await studio.version();
  const saved = await studio.post('/edit', { title: 'Gear Desk Revised' }, beforeAutosave, studio.base, true);
  assert.equal(saved.status, 200);
  assert.match(saved.headers.get('content-security-policy'), /script-src 'self'; connect-src 'self'/);
  assert.match(await saved.text(), /All changes saved · Revision 2/);
  assert.equal((await studio.post('/edit', { title: 'Stale autosave' }, beforeAutosave, studio.base, true)).status, 409);
  assert.equal((await studio.post('/edit', { title: '' }, undefined, studio.base, true)).status, 422);
  assert.equal((await studio.current()).title, 'Gear Desk Revised');
  assert.match(await studio.screen(), /Saved as <strong>Procurement &lt;draft&gt;<\/strong> · revision 2/);
  assert.match(await studio.screen(), /Restore revision 1/);
  const foreign = await studio.post('/edit', { title: 'Foreign edit' }, undefined, 'http://example.test');
  assert.equal(foreign.status, 403);
  assert.equal((await studio.post('/save-copy', { name: 'Experiment' })).status, 303);
  assert.equal((await studio.post('/edit', { title: 'Independent Experiment' })).status, 303);
  assert.equal((await studio.current()).title, 'Independent Experiment');
  assert.equal((await studio.post('/draft', { goal: 'Create a website called "Unsaved Experiment" with "Fixture copy."' })).status, 303);
  assert.equal((await studio.current()).title, 'Unsaved Experiment');
  const beforeRestart = await studio.version();
  const path = join(store, 'studio-drafts.json');
  const bytes = await readFile(path, 'utf8');
  assert.doesNotMatch(bytes, /Unsaved Experiment|Stale autosave|Disposable sample row|"goal"|Requested gear.*Create an approval tracker/);
  const storeBody = JSON.parse(bytes);
  assert.equal(storeBody.drafts.length, 2);
  const [original, copy] = storeBody.drafts;
  assert.notEqual(original.id, copy.id);
  assert.equal(original.definition.id, copy.definition.id);
  assert.equal(original.revision, 2);
  assert.equal(copy.revision, 2);
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);

  await studio.close();
  studio = await start(root, 'drafts', 'showcase');
  assert.match(await studio.screen(), /No draft yet/);
  assert.match(await studio.screen(), /Open saved draft Experiment/);
  assert.equal((await studio.post('/open-draft', { draftId: original.id }, beforeRestart)).status, 409);
  assert.equal((await studio.post('/open-draft', { draftId: '../other-file' })).status, 404);
  assert.equal((await studio.post('/open-draft', { draftId: original.id })).status, 303);
  assert.equal((await studio.current()).title, 'Gear Desk Revised');
  assert.match(await studio.screen(), /href="\/__sintheto\/studio\/preview">Open preview/);
  const response = await fetch(studio.base + route + '/apps/gear-desk');
  assert.equal(response.status, 200);
  const runtime = await response.text();
  assert.doesNotMatch(runtime, /Disposable sample row/);
  assert.equal((await studio.post('/restore-revision', { restoreRevision: '99' })).status, 404);
  assert.equal((await studio.post('/restore-revision', { restoreRevision: '1' })).status, 303);
  assert.equal((await studio.current()).title, 'Gear Desk');
  assert.match(await studio.screen(), /Saved as <strong>Procurement &lt;draft&gt;<\/strong> · revision 3/);
  assert.match(await studio.screen(), /Restore revision 2/);
  assert.equal((await studio.post('/open-draft', { draftId: copy.id })).status, 303);
  assert.equal((await studio.current()).title, 'Independent Experiment');
  assert.match(await studio.screen(), /Saved as <strong>Experiment<\/strong> · revision 2/);
});

test('saved-draft storage checks revision conflicts, size and corrupt state before updating', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-drafts-conflict-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const registry = createBuiltinRegistry();
  const store = createStudioDraftStore(root, registry);
  const definition = { version: 1, id: 'desk', title: 'Desk', blocks: [{ type: 'text', heading: 'Help', body: 'Content' }] };
  const active = store.save(definition, { name: 'Original' });
  const second = createStudioDraftStore(root, registry);
  assert.equal(second.save(definition, { active }).revision, 1);
  let latest = second.save({ ...definition, title: 'Desk 2' }, { active });
  assert.equal(latest.revision, 2);
  assert.throws(() => store.save(definition, { active }), StaleStudioSaveError);
  assert.throws(() => store.save({ ...definition, title: 'x'.repeat(128 * 1024) }, { name: 'Over limit' }), /128 KiB/);
  for (let i = 3; i <= 7; i++) latest = second.save({ ...definition, title: 'Desk ' + i }, { active: latest });
  assert.deepEqual(second.list(latest).history.map(item => item.revision), [6, 5, 4, 3]);
  assert.equal(second.restore(latest, 2), null);
  assert.equal(second.restore(latest, 3).revision, 8);
  assert.equal(second.open(latest.id).definition.title, 'Desk 3');
  const file = join(root, 'studio-drafts.json');
  await writeFile(file, 'not a store', 'utf8');
  assert.throws(() => createStudioDraftStore(root, registry), /saved file was not changed/);
  assert.throws(() => store.save(definition, { name: 'Refuse overwrite' }), /saved file was not changed/);
  assert.equal(await readFile(file, 'utf8'), 'not a store');
});
