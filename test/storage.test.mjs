import { enterDurableState } from '../src/workflow-durable.mjs';
import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { createFileStorage } from '../src/storage.mjs';

const run = (...args) => spawnSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });
function succeed(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
}
async function start(directory, dataDirectory, now) {
  const server = createAppServer({ directory, dataDirectory, workflow: { now, pollMs: 15 } });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  return { url: 'http://127.0.0.1:' + server.address().port, close: async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  } };
}

test('offline migration rehearses backfills, references and states, restores recovery point and resumes work', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-backup-test-'));
  const initial = join(root, 'initial'), restored = join(root, 'restored'), directory = join(root, 'apps');
  const backup = join(root, 'backup.json'), migrated = join(root, 'migrated.json'), plan = join(root, 'plan.json');
  const oldReceipt = { id: '00000000-0000-4000-8000-000000000001', state: 'hold', message: 'Historical receipt' };
  await cp('apps', directory, { recursive: true });
  const storage = createFileStorage(initial);
  storage.save('entity', 'inventory', 'equipment', [
    { id: 'sample', values: { name: 'Demo camera', quantity: 2 } },
    { id: 'replacement', values: { name: 'Replacement camera', quantity: 1, 'asset-label': 'Existing label' } }
  ]);
  storage.save('entity', 'inventory', 'requests', [{ id: 'request-fixture', values: { requester: 'Demo volunteer', item: 'sample' } }]);
  storage.writeReceipt('onboarding', 'provision', oldReceipt);
  let time = 5000;
  let running = await start(directory, initial, () => time);
  t.after(async () => { await running.close(); await rm(root, { recursive: true, force: true }); });
  const send = async (path, values) => {
    const response = await fetch(running.url + path, {
      method: 'POST', headers: { origin: running.url }, body: new URLSearchParams(values), redirect: 'manual'
    });
    await response.text();
    return response.status;
  };
  assert.equal(await send('/onboarding/provision', { text: 'Demo laptop' }), 303);
  const [row] = storage.read('workflow', 'onboarding', 'provision');
  const action = '/onboarding/provision/' + row.id;
  const page = await (await fetch(running.url + '/onboarding')).text();
  assert.equal(await send(action, workflowFields(page, action, { current: 'approval', next: 'hold', approved: 'yes' })), 303);
  await running.close();

  const appPath = join(directory, 'onboarding.json');
  const originalBlueprint = await readFile(appPath, 'utf8');
  const workflow = JSON.parse(originalBlueprint).blocks.find(block => block.id === 'provision');
  const alreadyPending = enterDurableState(workflow, { id: 'queued-receipt', text: 'Other device', state: 'ready' }, 'hold', 100_000).record;
  storage.save('workflow', 'onboarding', 'provision', [...storage.read('workflow', 'onboarding', 'provision'), alreadyPending]);
  succeed('backup', backup, '--data-dir', initial);
  assert.notEqual(run('backup', backup, '--data-dir', initial).status, 0);
  const originalBytes = await readFile(backup, 'utf8');
  const inventoryPath = join(directory, 'inventory.json');
  const inventory = JSON.parse(await readFile(inventoryPath, 'utf8'));
  inventory.entities[0].fields.push({ id: 'asset-label', label: 'Asset label', type: 'text', required: true });
  await writeFile(inventoryPath, JSON.stringify(inventory));
  await writeFile(appPath, originalBlueprint.replaceAll('"hold"', '"cooldown"').replaceAll('"ready"', '"provisioned"'));
  const commands = ['migrate', backup, '--plan', plan, '--target-apps', directory];
  const steps = item => [
    { app: 'onboarding', workflow: 'provision', states: { hold: 'cooldown', ready: 'provisioned' } },
    { app: 'inventory', entity: 'equipment', backfill: { 'asset-label': 'Backfilled label' } },
    { app: 'inventory', entity: 'requests', references: { item: { sample: item } } }
  ];
  await writeFile(plan, JSON.stringify(steps('missing-asset')));
  const blocked = run(...commands, '--dry-run');
  assert.equal(blocked.status, 1);
  assert.ok(JSON.parse(blocked.stdout).targetCheck.examples.some(issue => issue.code === 'broken-reference'));
  assert.notEqual(run(...commands, '--output', migrated).status, 0);
  await assert.rejects(stat(migrated), { code: 'ENOENT' });

  await writeFile(plan, JSON.stringify(steps('replacement')));
  const preview = run(...commands, '--dry-run');
  assert.equal(preview.status, 0, preview.stderr);
  const rehearsal = JSON.parse(preview.stdout);
  assert.deepEqual(rehearsal.before, { records: 5, waitingTimers: 1, pendingReceipts: 1, receiptFiles: 1 });
  assert.deepEqual(rehearsal.after, rehearsal.before);
  assert.equal(rehearsal.targetCheck.issues, 0);
  assert.equal(rehearsal.collections.reduce((sum, collection) => sum + collection.records, 0), 4);
  assert.notEqual(run(...commands, '--output', migrated, '--expect-digest', '0'.repeat(64)).status, 0);
  await assert.rejects(stat(migrated), { code: 'ENOENT' });
  const applied = run(...commands, '--output', migrated, '--expect-digest', rehearsal.resultDigest);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(JSON.parse(applied.stdout), rehearsal);
  assert.equal(await readFile(backup, 'utf8'), originalBytes);

  succeed('restore', migrated, '--data-dir', restored);
  assert.notEqual(run('restore', migrated, '--data-dir', restored).status, 0);
  const restoredStorage = createFileStorage(restored);
  const [equipment, replacement] = restoredStorage.read('entity', 'inventory', 'equipment');
  assert.equal(equipment.values['asset-label'], 'Backfilled label');
  assert.equal(replacement.values['asset-label'], 'Existing label');
  assert.equal(restoredStorage.read('entity', 'inventory', 'requests')[0].values.item, 'replacement');
  assert.equal(storage.read('entity', 'inventory', 'requests')[0].values.item, 'sample');
  const [restoredRow, migratedPending] = restoredStorage.read('workflow', 'onboarding', 'provision');
  assert.equal(restoredRow.id, row.id);
  assert.equal(restoredRow.state, 'cooldown');
  assert.equal(restoredRow.run.timer.next, 'provisioned');
  assert.equal(restoredRow.run.timer.dueAt, storage.read('workflow', 'onboarding', 'provision')[0].run.timer.dueAt);
  assert.deepEqual(migratedPending.run.jobs, [{ ...alreadyPending.run.jobs[0], state: 'provisioned' }]);
  const receiptPath = join(restored, 'receipts', 'onboarding.provision.' + oldReceipt.id + '.json');
  assert.deepEqual(JSON.parse(await readFile(receiptPath, 'utf8')), oldReceipt);

  const recovered = join(root, 'recovered-original');
  succeed('restore', backup, '--data-dir', recovered);
  assert.deepEqual(createFileStorage(recovered).read('workflow', 'onboarding', 'provision'), storage.read('workflow', 'onboarding', 'provision'));
  time = restoredRow.run.timer.dueAt;
  running = await start(directory, restored, () => time);
  let provisioned;
  for (let i = 0; i < 100; i++) {
    [provisioned] = restoredStorage.read('workflow', 'onboarding', 'provision');
    if (provisioned.state === 'provisioned' && provisioned.run.jobs[0]?.status === 'completed') break;
    await wait(10);
  }
  assert.equal(provisioned.state, 'provisioned');
  assert.equal(provisioned.run.jobs[0]?.status, 'completed');
  assert.equal(storage.read('workflow', 'onboarding', 'provision')[0].state, 'hold');
});

test('restore refuses corrupted checksums and paths outside the storage layout', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-snapshot-bad-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'data'), backup = join(root, 'valid.json'), output = join(root, 'restored');
  const storage = createFileStorage(directory);
  storage.save('entity', 'inventory', 'equipment', [{ id: 'sample' }]);
  succeed('backup', backup, '--data-dir', directory);
  const snapshot = JSON.parse(await readFile(backup, 'utf8'));
  const corrupt = join(root, 'corrupt.json');
  snapshot.files[0].content = '[{"id":"different"}]';
  await writeFile(corrupt, JSON.stringify(snapshot));
  const refused = run('restore', corrupt, '--data-dir', output);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /checksum mismatch/);
  snapshot.files[0].path = '../other.json';
  await writeFile(corrupt, JSON.stringify(snapshot));
  assert.match(run('restore', corrupt, '--data-dir', output).stderr, /Unrecognized snapshot storage path/);
});
