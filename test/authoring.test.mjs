import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { acceptAuthoringResponse, authorBlueprint, createAuthoringRequest } from '../src/authoring.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { createAppServer } from '../src/server.mjs';

const invoke = args => execFileSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });
const sample = async name => JSON.parse(await readFile('apps/' + name + '.json', 'utf8'));

test('approval tracker and website go directly from offline intent to running blueprints', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-author-'));
  const directory = join(root, 'apps');
  await mkdir(directory);
  const server = createAppServer({ directory, dataDirectory: join(root, 'storage') });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const approval = invoke(['draft', 'Create an approval tracker called "Gear Requests" for "Equipment needed"']);
  const site = invoke(['draft', 'Create a website called "Club" with "Practice is on Saturday."']);
  await writeFile(join(directory, 'gear.json'), approval);
  await writeFile(join(directory, 'site.json'), site);
  assert.match(invoke(['validate', directory]), /Validated 2 app definitions/);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;
  const submit = (path, values) => fetch(origin + path, {
    method: 'POST', headers: { origin }, body: new URLSearchParams(values), redirect: 'manual'
  });
  assert.match(await (await fetch(origin + '/club')).text(), /Practice is on Saturday/);
  assert.match(await (await fetch(origin + '/gear-requests')).text(), /Equipment needed/);
  const response = await submit('/gear-requests/requests', { text: 'Tripod' });
  assert.equal(response.status, 303);
  await response.text();
  const html = await (await fetch(origin + '/gear-requests')).text();
  const id = html.match(/\/gear-requests\/requests\/([0-9a-f-]+)"/)[1];
  const action = '/gear-requests/requests/' + id;
  const approve = await submit(action, workflowFields(html, action, { current: 'submitted', next: 'approved' }));
  assert.equal(approve.status, 303);
  await approve.text();
  const updated = invoke(['draft', 'Rename this app to "Gear Desk"', '--base', join(directory, 'gear.json')]);
  assert.equal(JSON.parse(updated).id, 'gear-requests');
  assert.equal(JSON.parse(approval).title, 'Gear Requests');
  await writeFile(join(directory, 'gear.json'), updated);
  const changed = await (await fetch(origin + '/gear-requests')).text();
  assert.match(changed, /Gear Desk/);
  assert.match(changed, /Tripod<\/strong><span class="record-state">Approved/);
});

test('provider receives the installed catalog; validated candidates are data, not executable output', async t => {
  const registry = createBuiltinRegistry();
  const goal = 'Create a one-page welcome site';
  const provider = request => {
    assert.equal(request.goal, goal);
    assert.equal(request.baseFingerprint, null);
    assert.ok(request.catalog.capabilities.find(entry => entry.type === 'text'));
    assert.ok(!request.catalog.capabilities.find(entry => entry.type === 'connector-table'));
    return { kind: 'draft', baseFingerprint: request.baseFingerprint,
      definition: { version: 1, id: 'welcome', title: 'Welcome', blocks: [{ type: 'text', heading: 'Welcome', body: 'Hello' }] } };
  };
  const results = await authorBlueprint({ goal, registry, propose: provider });
  assert.equal(results.definition.id, 'welcome');
  const root = await mkdtemp(join(tmpdir(), 'sintheto-provider-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const response = join(root, 'response.json');
  const request = JSON.parse(invoke(['author-request', goal]));
  await writeFile(response, JSON.stringify(provider(request)));
  assert.deepEqual(JSON.parse(invoke(['author-apply', response])), results.definition);
  const unsupported = spawnSync(process.execPath, ['src/cli.mjs', 'draft', 'Build a checkout that charges a card'], { encoding: 'utf8' });
  assert.equal(unsupported.status, 2);
  assert.equal(unsupported.stdout, '');
  assert.match(unsupported.stderr, /Unsupported.*approval tracker or a content site/);
  assert.throws(() => acceptAuthoringResponse({ response: 'javascript: run()', registry }), /plain JSON/);
  assert.throws(() => acceptAuthoringResponse({ response: { kind: 'draft', baseFingerprint: null,
    definition: { ...results.definition, scripts: ['anything'] } }, registry }), /unknown key scripts/);
  assert.throws(() => acceptAuthoringResponse({ response: { kind: 'draft', baseFingerprint: null,
    definition: { ...results.definition, blocks: [{ type: 'payments' }] } }, registry }), /unsupported block type/);
});

test('edits reject stale bases, changed IDs and records that would need a migration', async () => {
  const registry = createBuiltinRegistry();
  const existing = await sample('requests');
  const request = createAuthoringRequest({ goal: 'Change copy', existing, registry });
  const apply = (definition, base = existing) => acceptAuthoringResponse({ existing: base, registry,
    response: { kind: 'draft', baseFingerprint: request.baseFingerprint, definition } });
  assert.throws(() => apply({ ...existing, id: 'new-id' }), /cannot change the app ID/);
  assert.throws(() => apply(existing, { ...existing, title: 'Changed base' }), /does not match the current base/);
  assert.throws(() => apply({ ...existing, blocks: existing.blocks.filter(block => block.type !== 'workflow') }),
    /cannot remove, move, or rebind action/);
  const modified = structuredClone(existing);
  const workflow = modified.blocks.find(block => block.type === 'workflow');
  const dropped = workflow.states.find(state => state.id !== workflow.initial).id;
  workflow.states = workflow.states.filter(state => state.id !== dropped);
  for (const state of workflow.states) if (state.next) state.next = state.next.filter(next => next !== dropped);
  assert.throws(() => apply(modified), /cannot remove workflow state/);
});
