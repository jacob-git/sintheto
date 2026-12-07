import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { loadApps } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';
import {
  createCoordinatedStorage,
  StorageConflictError,
  WorkerLeaseError
} from '../src/storage-coordinated.mjs';

test('coordinated storage serializes concurrent updates, rejects stale versions, and transfers expired worker leases across restarts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-coord-storage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let clock = Date.parse('2026-12-07T14:00:00Z');
  const storage = createCoordinatedStorage(dir, {
    leaseMs: 1000,
    lockTimeoutMs: 2000,
    now: () => clock
  });

  // 1. Concurrent updateAtomic writers preserve all 20 appends with zero lost updates.
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      storage.updateAtomic('entity', 'demo-app', 'items', rows => [
        ...rows,
        { id: 'item-' + i, seq: i }
      ]))
  );
  const { version, rows } = storage.readVersioned('entity', 'demo-app', 'items');
  assert.equal(rows.length, 20);
  assert.equal(version, 20);

  // 2. Optimistic saveVersioned succeeds with fresh version and rejects stale version without overwriting.
  const nextVer = storage.saveVersioned('entity', 'demo-app', 'items', [...rows, { id: 'item-20', seq: 20 }], 20);
  assert.equal(nextVer, 21);
  assert.throws(
    () => storage.saveVersioned('entity', 'demo-app', 'items', [{ id: 'stale-clobber' }], 20),
    err => err instanceof StorageConflictError && err.expectedVersion === 20 && err.actualVersion === 21
  );
  assert.equal(storage.readVersioned('entity', 'demo-app', 'items').rows.length, 21);

  // 3. Worker lease ownership: live worker A blocks worker B; crash + expiry lets worker B take over cleanly.
  const leaseA = storage.acquireWorkerLease('worker-a', { task: 'workflow-worker' });
  assert.equal(leaseA.acquired, true);
  const deniedB = storage.acquireWorkerLease('worker-b', { task: 'workflow-worker' });
  assert.equal(deniedB.acquired, false);
  assert.equal(deniedB.holder, 'worker-a');
  assert.throws(
    () => storage.acquireWorkerLease('worker-b', { task: 'workflow-worker', strict: true }),
    err => err instanceof WorkerLeaseError && err.holder === 'worker-a'
  );

  // Worker A renews while healthy.
  clock += 600;
  const renewed = storage.renewWorkerLease('worker-a', leaseA.token, { task: 'workflow-worker' });
  assert.equal(renewed.renewed, true);

  // Worker A stops renewing (crashes). Clock passes leaseMs -> restarted store / worker B reclaims lease.
  clock += 1200;
  const storageRestarted = createCoordinatedStorage(dir, {
    leaseMs: 1000,
    lockTimeoutMs: 2000,
    now: () => clock
  });
  const reclaimedB = storageRestarted.acquireWorkerLease('worker-b', { task: 'workflow-worker' });
  assert.equal(reclaimedB.acquired, true);
  assert.equal(reclaimedB.reclaimedFrom, 'worker-a');
  assert.throws(
    () => storageRestarted.renewWorkerLease('worker-a', leaseA.token, { task: 'workflow-worker' }),
    WorkerLeaseError
  );
  assert.deepEqual(
    storageRestarted.releaseWorkerLease('worker-b', reclaimedB.token, { task: 'workflow-worker' }),
    { released: true }
  );
});

test('coordinated storage works as drop-in provider for createAppServer across durable workflow restart recovery', async t => {
  const { workflowFields } = await import('../scripts/workflow-form-fixture.mjs');
  const { cpSync } = await import('node:fs');
  const { once } = await import('node:events');
  const { setTimeout: wait } = await import('node:timers/promises');

  const dir = mkdtempSync(join(tmpdir(), 'sintheto-coord-server-'));
  const appsDir = join(dir, 'apps');
  const dataDir = join(dir, 'data');
  mkdirSync(appsDir, { recursive: true });
  cpSync('apps/onboarding.json', join(appsDir, 'onboarding.json'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let clock = 100_000;
  const storage1 = createCoordinatedStorage(dataDir, { leaseMs: 1000, now: () => clock });
  const registry = createBuiltinRegistry();
  const server1 = createAppServer({
    directory: appsDir,
    registry,
    storage: storage1,
    workflow: { pollMs: 15, now: () => clock },
    getDefinitions: () => loadApps(appsDir, registry)
  });

  const ready1 = once(server1, 'listening');
  server1.listen(0, '127.0.0.1');
  await ready1;
  const origin1 = 'http://127.0.0.1:' + server1.address().port;

  const submitRes = await fetch(origin1 + '/onboarding/provision', {
    method: 'POST',
    headers: { origin: origin1 },
    body: new URLSearchParams({ text: 'Restart test laptop' }),
    redirect: 'manual'
  });
  assert.equal(submitRes.status, 303);
  await submitRes.text();

  const row = storage1.read('workflow', 'onboarding', 'provision')[0];
  const html = await (await fetch(origin1 + '/onboarding')).text();
  const actionPath = '/onboarding/provision/' + row.id;
  const approval = workflowFields(html, actionPath, { current: 'approval', next: 'hold' });
  const approveRes = await fetch(origin1 + actionPath, {
    method: 'POST',
    headers: { origin: origin1 },
    body: new URLSearchParams({ ...approval, approved: 'yes' }),
    redirect: 'manual'
  });
  assert.equal(approveRes.status, 303);
  await approveRes.text();
  await new Promise(resolve => server1.close(resolve));

  // Worker 1 holds lease, crashes while work is in hold/timer, clock passes timer & leaseMs.
  const lease1 = storage1.acquireWorkerLease('worker-1', { task: 'onboarding-worker' });
  assert.equal(lease1.acquired, true);
  clock += 5000;

  const storage2 = createCoordinatedStorage(dataDir, { leaseMs: 1000, now: () => clock });
  const lease2 = storage2.acquireWorkerLease('worker-2', { task: 'onboarding-worker' });
  assert.equal(lease2.acquired, true);
  assert.equal(lease2.reclaimedFrom, 'worker-1');

  const server2 = createAppServer({
    directory: appsDir,
    registry,
    storage: storage2,
    workflow: { pollMs: 15, now: () => clock },
    getDefinitions: () => loadApps(appsDir, registry)
  });
  const ready2 = once(server2, 'listening');
  server2.listen(0, '127.0.0.1');
  t.after(() => server2.listening ? new Promise(resolve => server2.close(resolve)) : undefined);
  await ready2;

  let finished;
  for (let i = 0; i < 40; i++) {
    finished = storage2.read('workflow', 'onboarding', 'provision')[0];
    if (finished?.state === 'ready' && finished?.run?.jobs?.[0]?.status === 'completed') break;
    await wait(15);
  }
  assert.equal(finished.state, 'ready');
  assert.equal(finished.run.jobs[0].status, 'completed');
});
