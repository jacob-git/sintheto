import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { backupStorage, restoreStorage } from '../src/storage-snapshot.mjs';

test('offline entity lifecycle preserves IDs, reserves unique keys, and blocks broken Facilities references', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-archive-'));
  const directory = join(root, 'records');
  const storage = createFileStorage(directory);
  const definitionFile = 'apps/hospital-facilities.json';
  const { definition, fixtures } = await loadStarter('hospital-facilities');
  const { id } = definition;
  for (const { scope, collection, rows } of fixtures) storage.save(scope, id, collection, rows);
  let server, origin;
  const close = async () => { if (server?.listening) await new Promise(resolve => server.close(resolve)); };
  t.after(async () => { await close(); await rm(root, { recursive: true, force: true }); });
  const run = (command, record, ...flags) => {
    const result = spawnSync(process.execPath, ['src/cli.mjs', command, definitionFile, 'equipment', record,
      '--data-dir', directory, ...flags], { encoding: 'utf8' });
    return { status: result.status, error: result.stderr, report: result.stdout ? JSON.parse(result.stdout) : null };
  };
  const original = storage.read('entity', id, 'equipment');
  const chair = original.find(row => row.values.tag === 'TC-104'), linked = original.find(row => row.values.tag === 'TC-108');
  const blocked = run('entity-archive', linked.id, '--dry-run');
  assert.equal(blocked.status, 1);
  assert.equal(blocked.report.blocked, true);
  assert.ok(blocked.report.examples.some(issue => issue.code === 'broken-reference' && issue.collection === 'repairs'));
  assert.doesNotMatch(JSON.stringify(blocked.report), /Loose frame handle|Workshop intake/);
  const preview = run('entity-archive', chair.id, '--dry-run');
  assert.equal(preview.status, 0, preview.error);
  assert.equal(preview.report.applied, false);
  assert.deepEqual(storage.read('entity', id, 'equipment'), original);

  const changed = original.map(row => row.id === chair.id ? { ...row, revision: 'newer-revision' } : row);
  storage.save('entity', id, 'equipment', changed);
  const stale = run('entity-archive', chair.id, '--expect-digest', preview.report.digest);
  assert.equal(stale.status, 1);
  assert.match(stale.error, /Run the dry run again/);
  assert.deepEqual(storage.read('entity', id, 'equipment'), changed);

  const next = run('entity-archive', chair.id, '--dry-run');
  // A new qualifying reference elsewhere invalidates the approval even
  // though the reviewed entity collection and its digest are unchanged.
  const repairs = storage.read('workflow', id, 'repairs');
  storage.save('workflow', id, 'repairs', [...repairs,
    { id: 'synthetic-late-link', text: 'Fictional chair repair', state: 'reported', values: { asset: chair.id, unit: 'Test', priority: 'Routine' } }]);
  const late = run('entity-archive', chair.id, '--expect-digest', next.report.digest);
  assert.equal(late.status, 1);
  assert.equal(late.report.blocked, true);
  storage.save('workflow', id, 'repairs', repairs);
  const archived = run('entity-archive', chair.id, '--expect-digest', next.report.digest);
  assert.equal(archived.status, 0, archived.error);
  assert.equal(archived.report.applied, true);
  const stored = storage.read('entity', id, 'equipment').find(row => row.id === chair.id);
  assert.equal(typeof stored.archivedAt, 'string');
  assert.deepEqual(stored.values, chair.values);
  assert.notEqual(stored.revision, 'newer-revision');

  // A normal archive participates in existing backup and restore.
  const backup = join(root, 'backup.json'), recovered = join(root, 'recovered');
  backupStorage(directory, backup);
  restoreStorage(backup, recovered);
  assert.deepEqual(createFileStorage(recovered).read('entity', id, 'equipment').find(row => row.id === chair.id), stored);

  const start = async () => {
    server = createAppServer({ storage, getDefinitions: () => ({ apps: new Map([[id, definition]]) }) });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    origin = 'http://127.0.0.1:' + server.address().port;
  };
  const get = async path => {
    const response = await fetch(origin + '/' + id + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = async (path, values) => {
    const response = await fetch(origin + '/' + id + path, { method: 'POST', headers: { origin },
      body: new URLSearchParams(values), redirect: 'manual' });
    return { status: response.status, body: await response.text() };
  };
  await start();
  assert.doesNotMatch(await get('/equipment?availability-board.record=' + chair.id), /TC-104|Equipment alcove A/);
  assert.doesNotMatch(await get('/queue'), new RegExp(chair.id));
  const duplicate = await post('/add-equipment', { ...chair.values, name: 'Another fictional chair' });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.body, /already uses this combination/);
  const submitted = await post('/repairs', { text: 'New chair fault', asset: chair.id, unit: 'Test', priority: 'Routine' });
  assert.equal(submitted.status, 422);
  const created = await post('/add-equipment', { ...chair.values, tag: 'CH-TEST' });
  assert.equal(created.status, 303);
  assert.deepEqual(storage.read('entity', id, 'equipment').find(row => row.id === chair.id), stored);
  await close();

  const restore = run('entity-restore', chair.id, '--dry-run');
  assert.equal(restore.status, 0, restore.error);
  assert.equal(run('entity-restore', chair.id, '--expect-digest', restore.report.digest).report.applied, true);
  const restored = storage.read('entity', id, 'equipment').find(row => row.id === chair.id);
  assert.equal(Object.hasOwn(restored, 'archivedAt'), false);
  assert.notEqual(restored.revision, stored.revision);
  assert.deepEqual(restored.values, chair.values);
  await start();
  assert.match(await get('/queue'), new RegExp(chair.id));
  assert.match(await get('/equipment?availability-board.q=TC-104'), /TC-104/);
});

test('archive recovers related entity records in dependency order', async () => {
  const { maintainEntityRecord } = await import('../src/entity-lifecycle.mjs');
  const { createBuiltinRegistry } = await import('../src/capabilities/builtins.mjs');
  const { validate } = await import('../src/definition.mjs');
  const { createMemoryStorage } = await import('../src/preview.mjs');
  const registry = createBuiltinRegistry();
  const app = validate({
    version: 1, id: 'archive-fixture', title: 'Archive fixture',
    entities: [
      { id: 'sites', label: 'Sites', fields: [{ id: 'name', label: 'Name', type: 'text', required: true }] },
      { id: 'equipment', label: 'Equipment', fields: [{ id: 'site', label: 'Site', type: 'reference', target: 'sites', required: true }] }
    ],
    blocks: [{ type: 'text', heading: 'Demo', body: 'Fictional samples only.' }]
  }, registry);
  const storage = createMemoryStorage();
  storage.save('entity', app.id, 'sites', [{ id: 'warehouse', values: { name: 'Fictional warehouse' } }]);
  storage.save('entity', app.id, 'equipment', [{ id: 'scanner', values: { site: 'warehouse' } }]);
  const change = (action, entityId, recordId) => {
    const args = { action, entityId, recordId, app, registry, storage, now: () => 0 };
    const preview = maintainEntityRecord(args);
    return preview.blocked ? preview : maintainEntityRecord({ ...args, expectedDigest: preview.digest });
  };
  assert.equal(change('archive', 'sites', 'warehouse').blocked, true);
  assert.equal(change('archive', 'equipment', 'scanner').applied, true);
  assert.equal(change('archive', 'sites', 'warehouse').applied, true);
  assert.equal(change('restore', 'equipment', 'scanner').blocked, true);
  assert.equal(change('restore', 'sites', 'warehouse').applied, true);
  assert.equal(change('restore', 'equipment', 'scanner').applied, true);
  assert.equal(storage.read('entity', app.id, 'equipment')[0].values.site, 'warehouse');
});
