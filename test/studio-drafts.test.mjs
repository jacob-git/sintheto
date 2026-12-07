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

test('reviewing a retained revision renders its pages and explains changes without restoring it', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-studio-review-'));
  const directory = join(root, 'drafts');
  const registry = createBuiltinRegistry();
  const saved = createStudioDraftStore(directory, registry);
  const baseline = JSON.parse(await readFile(new URL('../apps/northline.json', import.meta.url), 'utf8'));
  const head = saved.save(baseline, { name: 'Northline release review' });
  const next = structuredClone(baseline);
  const block = next.pages.find(page => page.id === 'requests').blocks.find(item => item.type === 'workflow');
  block.events.created.find(rule => rule.type === 'if').when.value = 10000;
  block.decisionActions[0].label = 'Approve order';
  next.pages.find(page => page.id === 'home').title = 'Updated Northline';
  saved.save(next, { active: head });
  const studio = await start(root, directory, 'showcase');
  t.after(async () => { await studio.close(); await rm(root, { recursive: true, force: true }); });
  assert.equal((await studio.post('/open-draft', { draftId: head.id })).status, 303);
  const bytes = await readFile(join(directory, 'studio-drafts.json'), 'utf8');
  const href = route + '/revision-review/' + head.id + '/1';
  assert.ok((await studio.screen()).includes('href="' + href + '" aria-label="Review revision 1"'));
  const overview = await fetch(studio.base + href);
  assert.equal(overview.status, 200);
  assert.match(overview.headers.get('content-security-policy'), /frame-src 'self'/);
  const html = await overview.text();
  assert.match(html, /Compared with current saved revision 2/);
  assert.match(html, /Workflow rules and actions · 1[\s\S]*decisionActions \/ #1 \/ label[\s\S]*Approve order/);
  assert.match(html, /events \/ created \/ #3 \/ when \/ value: <code>5000<\/code> → <code>10000<\/code>/);
  assert.match(html, /in-flight requests/);
  const frame = html.match(/sandbox="" src="([^"]+)"/)[1];
  const historical = await fetch(studio.base + frame);
  assert.equal(historical.status, 200);
  assert.match(historical.headers.get('content-security-policy'), /form-action 'none'; frame-ancestors 'self'/);
  const history = await historical.text();
  assert.doesNotMatch(history, /Updated Northline/);
  assert.ok(history.includes('href="' + frame + '/intake"'));
  assert.equal((await fetch(studio.base + frame + '/intake')).status, 200);
  assert.equal((await fetch(studio.base + frame + '/requests', { method: 'POST', headers: { origin: studio.base },
    body: new URLSearchParams({ text: 'Do not write this' }) })).status, 404);
  assert.deepEqual(await studio.current(), next);
  assert.equal(await readFile(join(directory, 'studio-drafts.json'), 'utf8'), bytes);
  saved.save({ ...next, title: 'Changed by another Studio instance' }, { active: { ...head, revision: 2 } });
  assert.equal((await fetch(studio.base + href)).status, 409);
});

test('setup creates separate named starter copies with pinned sample and empty baselines', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-starter-copy-'));
  let studio = await start(root, 'drafts');
  t.after(async () => { await studio.close(); await rm(root, { recursive: true, force: true }); });
  const fields = { template: 'purchase-approvals', starterVersion: '1.1.0' };
  const configure = async (name, preset) => studio.post('/template', {
    ...fields, name, title: name, headline: name + ' welcome', preset
  });
  assert.equal((await configure('Lab Procurement', 'sample')).status, 303);
  assert.equal((await studio.current()).title, 'Lab Procurement');
  assert.match(await studio.screen(), /purchase-approvals<\/a> v1\.1\.0 · Fictional sample baseline/);
  const register = async () => (await fetch(studio.base + '/northline/register')).text();
  assert.match(await register(), /Counter microphones/);
  const purchase = await fetch(studio.base + '/northline/spend', {
    method: 'POST', headers: { origin: studio.base }, redirect: 'manual',
    body: new URLSearchParams({ text: 'Disposable lab test request', team: 'Technology', supplier: 'Example', amount: '10' })
  });
  assert.equal(purchase.status, 303);
  assert.match(await register(), /Disposable lab test request/);

  const comparison = await fetch(studio.base + route + '/starter-comparison');
  assert.equal(comparison.status, 200);
  const review = await comparison.text();
  assert.match(review, /Copy started at v1\.1\.0 · Bundled v1\.1\.0/);
  assert.match(review, /customizations, not an upgrade/);
  assert.match(review, /Lab Procurement[\s\S]*Northline Spend Desk/);
  assert.match(review, /Exact blueprint fields/);
  assert.doesNotMatch(review, /Disposable lab test request/);
  assert.equal((await studio.post('/starter-comparison', {})).status, 404);

  const originalStore = await readFile(join(root, 'drafts', 'studio-drafts.json'), 'utf8');
  const reset = await fetch(studio.base + route + '/reset-starter-preview');
  assert.equal(reset.status, 200);
  assert.match(await reset.text(), /original fictional sample records will be restored/);
  assert.match(await register(), /Disposable lab test request/);
  assert.equal((await studio.post('/reset-starter-preview', {})).status, 422);
  assert.match(await register(), /Disposable lab test request/);
  const resetVersion = await studio.version();
  assert.equal((await studio.post('/reset-starter-preview', { confirm: 'yes' }, resetVersion, 'http://example.test')).status, 403);
  assert.equal((await studio.post('/reset-starter-preview', { confirm: 'yes' }, resetVersion)).status, 303);
  assert.equal((await studio.post('/reset-starter-preview', { confirm: 'yes' }, resetVersion)).status, 409);
  assert.match(await register(), /Counter microphones/);
  assert.doesNotMatch(await register(), /Disposable lab test request/);
  assert.equal(await readFile(join(root, 'drafts', 'studio-drafts.json'), 'utf8'), originalStore);


  assert.equal((await configure('Office Procurement', 'empty')).status, 303);
  assert.doesNotMatch(await register(), /Counter microphones|Disposable lab|Sample request \(preview only\)/);
  assert.match(await (await fetch(studio.base + '/__sintheto/preview')).text(), /starts without records/);
  assert.equal((await studio.post('/edit', { title: 'Office Procurement Revised' })).status, 303);
  assert.doesNotMatch(await register(), /Counter microphones|Sample request \(preview only\)/);
  const versionConflict = await studio.post('/template', {
    ...fields, starterVersion: '0.1.0', name: 'Stale', title: 'Stale', preset: 'empty'
  });
  assert.equal(versionConflict.status, 409);
  const invalid = await studio.post('/template', { ...fields, name: 'Invalid', title: '', preset: 'empty' });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /App title must be a non-empty string/);
  assert.equal((await studio.current()).title, 'Office Procurement Revised');

  const bytes = await readFile(join(root, 'drafts', 'studio-drafts.json'), 'utf8');
  const [lab, office] = JSON.parse(bytes).drafts;
  assert.notEqual(lab.id, office.id);
  assert.deepEqual(lab.starter, { id: 'purchase-approvals', version: '1.1.0', preset: 'sample' });
  assert.equal(office.starter.preset, 'empty');
  assert.doesNotMatch(bytes, /Counter microphones|Disposable lab test request/);

  await studio.close();
  studio = await start(root, 'drafts');
  assert.equal((await studio.post('/open-draft', { draftId: lab.id })).status, 303);
  assert.equal((await studio.current()).title, 'Lab Procurement');
  assert.match(await (await fetch(studio.base + '/northline')).text(), /Lab Procurement welcome/);
  assert.match(await register(), /Counter microphones/);
  assert.doesNotMatch(await register(), /Disposable lab test request/);
  assert.equal((await studio.post('/open-draft', { draftId: office.id })).status, 303);
  const exported = await studio.current();
  assert.equal(exported.title, 'Office Procurement Revised');
  assert.equal(Object.hasOwn(exported, 'starter'), false);
  assert.doesNotMatch(await register(), /Counter microphones|Sample request \(preview only\)/);
  const olderStore = JSON.parse(bytes);
  olderStore.drafts[0].starter.version = '0.9.0';
  await writeFile(join(root, 'drafts', 'studio-drafts.json'), JSON.stringify(olderStore));
  assert.equal((await studio.post('/open-draft', { draftId: lab.id })).status, 303);
  assert.doesNotMatch(await register(), /Counter microphones|Sample request \(preview only\)/);
  const older = await (await fetch(studio.base + route + '/starter-comparison')).text();
  assert.match(older, /Copy started at v0\.9\.0 · Bundled v1\.1\.0/);
  assert.match(older, /both release changes and any customizations/);
  assert.match(await (await fetch(studio.base + route + '/reset-starter-preview')).text(), /original samples are unavailable/);

});
