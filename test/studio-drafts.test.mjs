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
    const post = async (path, data, rev, origin = base) => fetch(base + route + path, { method: 'POST',
      body: new URLSearchParams({ revision: rev ?? await version(), ...data }), redirect: 'manual', headers: { origin } });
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
  assert.equal((await studio.post('/edit', { title: 'Stale write' }, originalTab)).status, 409);
  const previewRecord = await fetch(studio.base + '/gear-desk/requests', { method: 'POST', redirect: 'manual',
    headers: { origin: studio.base }, body: new URLSearchParams({ text: 'Disposable sample row' }) });
  assert.equal(previewRecord.status, 303);
  assert.equal((await studio.post('/edit', { title: 'Gear Desk Revised' })).status, 303);
  assert.match(await studio.screen(), /Saved as <strong>Procurement &lt;draft&gt;<\/strong> · revision 1 · Unsaved edits/);
  const foreign = await studio.post('/save', {}, undefined, 'http://example.test');
  assert.equal(foreign.status, 403);
  assert.equal((await studio.post('/save', {})).status, 303);
  assert.match(await studio.screen(), /Saved as <strong>Procurement &lt;draft&gt;<\/strong> · revision 2/);
  assert.equal((await studio.post('/save-copy', { name: 'Experiment' })).status, 303);
  assert.equal((await studio.post('/edit', { title: 'Unsaved Experiment' })).status, 303);
  assert.equal((await studio.current()).title, 'Unsaved Experiment');
  const beforeRestart = await studio.version();
  const path = join(store, 'studio-drafts.json');
  const bytes = await readFile(path, 'utf8');
  assert.doesNotMatch(bytes, /Unsaved Experiment|Disposable sample row|"goal"|Requested gear.*Create an approval tracker/);
  const storeBody = JSON.parse(bytes);
  assert.equal(storeBody.drafts.length, 2);
  const [original, copy] = storeBody.drafts;
  assert.notEqual(original.id, copy.id);
  assert.equal(original.definition.id, copy.definition.id);
  assert.equal(original.revision, 2);
  assert.equal(copy.revision, 1);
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
  assert.equal((await studio.post('/open-draft', { draftId: copy.id })).status, 303);
  assert.equal((await studio.current()).title, 'Gear Desk Revised');
  assert.match(await studio.screen(), /Saved as <strong>Experiment<\/strong> · revision 1/);
});

test('saved-draft storage checks revision conflicts, size and corrupt state before updating', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-drafts-conflict-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const registry = createBuiltinRegistry();
  const store = createStudioDraftStore(root, registry);
  const definition = { version: 1, id: 'desk', title: 'Desk', blocks: [{ type: 'text', heading: 'Help', body: 'Content' }] };
  const active = store.save(definition, { name: 'Original' });
  const second = createStudioDraftStore(root, registry);
  assert.equal(second.save(definition, { active }).revision, 2);
  assert.throws(() => store.save(definition, { active }), StaleStudioSaveError);
  assert.throws(() => store.save({ ...definition, title: 'x'.repeat(128 * 1024) }, { name: 'Over limit' }), /128 KiB/);
  const file = join(root, 'studio-drafts.json');
  await writeFile(file, 'not a store', 'utf8');
  assert.throws(() => createStudioDraftStore(root, registry), /saved file was not changed/);
  assert.throws(() => store.save(definition, { name: 'Refuse overwrite' }), /saved file was not changed/);
  assert.equal(await readFile(file, 'utf8'), 'not a store');
});
