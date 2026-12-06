import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { deliverDurableReceipts, enterDurableState, validateDurable } from '../src/workflow-durable.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { runWorkflowEvent } from '../src/workflow-rules.mjs';

async function until(read, condition) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (condition(value)) return value;
    await wait(10);
  }
  throw Error('Timed out waiting for expected durable workflow state.');
}
async function start(apps, data, workflow, storage) {
  const server = createAppServer({ directory: apps, dataDirectory: data, storage, workflow: { pollMs: 15, ...workflow } });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: async () => { if (server.listening) await new Promise(resolve => server.close(resolve)); }
  };
}

test('approval, timer, and retry survive restart; lost acknowledgement creates one receipt', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-durable-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  await cp('apps', apps, { recursive: true });
  const storage = join(data, 'onboarding.provision.json');
  const read = async () => JSON.parse(await readFile(storage, 'utf8'))[0];
  const receiptFiles = () => readdir(join(data, 'receipts'));
  let time = 100000;
  const now = () => time;
  let running = await start(apps, data, { now });
  t.after(async () => { await running.close(); await rm(root, { recursive: true, force: true }); });
  const post = async (path, values) => {
    const result = await fetch(running.url + path, {
      method: 'POST', headers: { origin: running.url },
      body: new URLSearchParams(values), redirect: 'manual'
    });
    await result.text();
    return result.status;
  };
  const html = async () => (await fetch(running.url + '/onboarding')).text();
  assert.equal(await post('/onboarding/provision', { text: 'Demo laptop' }), 303);
  const path = '/onboarding/provision/' + (await read()).id;
  await running.close();
  time += 10000;
  running = await start(apps, data, { now });
  assert.match(await html(), /Awaiting human confirmation/);
  const approval = workflowFields(await html(), path, { current: 'approval', next: 'hold' });
  assert.equal(await post(path, approval), 422);
  assert.equal(await post(path, { ...approval, approved: 'yes' }), 303);
  const timer = (await read()).run.timer;
  assert.equal(timer.dueAt, time + 3000);
  assert.equal(await post(path, { current: 'hold', next: 'ready' }), 409);
  await running.close();
  time = timer.dueAt - 1;
  running = await start(apps, data, { now, deliverReceipt: (_job, persist) => {
    persist();
    throw new Error('Simulated lost acknowledgement after receipt publication');
  } });
  assert.match(await html(), /Timer due/);
  assert.equal((await read()).state, 'hold');
  time += 1;
  const retry = await until(read, row => row.run.jobs[0]?.attempts === 1);
  assert.equal(retry.state, 'ready');
  assert.equal(retry.run.jobs[0].status, 'pending');
  assert.match(await html(), /Receipt retry pending/);
  const filesBefore = await receiptFiles();
  assert.equal(filesBefore.length, 1);
  const receiptBefore = await readFile(join(data, 'receipts', filesBefore[0]), 'utf8');
  assert.equal(JSON.parse(receiptBefore).id, retry.run.jobs[0].id);
  await running.close();
  time = retry.run.jobs[0].dueAt;
  running = await start(apps, data, { now });
  const done = await until(read, row => row.run.jobs[0]?.status === 'completed');
  assert.equal(done.run.jobs[0].attempts, 2);
  assert.deepEqual(await receiptFiles(), filesBefore);
  assert.equal(await readFile(join(data, 'receipts', filesBefore[0]), 'utf8'), receiptBefore);
  assert.match(await html(), /Receipt written/);
});

test('durable validation prevents timer cycles and rule-driven approval bypass; retries stop at the cap', () => {
  const states = [{ id: 'a', next: ['b'] }, { id: 'b', next: ['a'] }];
  assert.throws(() => validateDurable({ states, durable: {
    timers: [{ state: 'a', next: 'b', delayMs: 100 }, { state: 'b', next: 'a', delayMs: 100 }]
  } }, 'workflow'), /timer cycle/);
  assert.throws(() => validateDurable({ states, durable: {
    approvalStates: ['a'], timers: [{ state: 'a', next: 'b', delayMs: 100 }]
  } }, 'workflow'), /non-approval transition/);
  const block = { states, durable: { approvalStates: ['a'] }, events: { created: [{ type: 'set-state', state: 'b' }] } };
  assert.match(runWorkflowEvent(block, 'created', { state: 'a' }).error.message, /cannot bypass/);
  const record = { id: 'demo', state: 'b', run: { jobs: [{ status: 'pending', attempts: 1, maxAttempts: 2, dueAt: 0 }] } };
  const result = deliverDurableReceipts(record, 100, () => { throw Error('unavailable'); });
  assert.equal(result.run.jobs[0].status, 'failed');
  assert.equal(result.run.jobs[0].attempts, 2);
  assert.equal(deliverDurableReceipts(result, 1000, () => assert.fail('no third attempt')), result);
});

test('timer commits a job ID before delivery and reuses it after acknowledgement persistence fails', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-timer-commit-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  let running;
  t.after(async () => { await running?.close(); await rm(root, { recursive: true, force: true }); });
  await cp('apps', apps, { recursive: true });
  const block = JSON.parse(await readFile(join(apps, 'onboarding.json'), 'utf8')).blocks.find(item => item.type === 'workflow');
  const original = enterDurableState(block, { id: 'sample-record', state: 'hold', text: 'Demo device' }, 'approval', 0).record;
  const store = createFileStorage(data);
  const receipts = join(data, 'receipts');
  const read = () => store.read('workflow', 'onboarding', 'provision')[0];
  store.save('workflow', 'onboarding', 'provision', [original]);
  let now = original.run.timer.dueAt;
  const clock = () => now;

  let attemptedSaves = 0;
  let deliveryCalls = 0;
  running = await start(apps, data, { now: clock, deliverReceipt(_receipt, persist) {
    deliveryCalls++;
    persist();
  } }, { ...store, save() {
    attemptedSaves++;
    throw new Error('Simulated failure persisting the timer transition');
  } });
  await until(() => attemptedSaves, count => count > 0);
  await running.close();
  assert.equal(deliveryCalls, 0);
  assert.deepEqual(read(), original);
  await assert.rejects(readdir(receipts), { code: 'ENOENT' });

  let foundOnDiskAtDelivery;
  let acknowledgementSaves = 0;
  running = await start(apps, data, { now: clock, deliverReceipt(_receipt, persist) {
    foundOnDiskAtDelivery ??= read();
    persist();
  } }, { ...store, save(scope, app, collection, rows) {
    if (rows[0].run.jobs[0]?.status === 'completed') {
      acknowledgementSaves++;
      throw new Error('Simulated failure saving acknowledgement after receipt publication');
    }
    store.save(scope, app, collection, rows);
  } });
  await until(() => acknowledgementSaves, count => count > 0);
  await running.close();
  const pending = read();
  assert.equal(foundOnDiskAtDelivery.state, 'ready');
  assert.deepEqual(foundOnDiskAtDelivery, pending);
  assert.equal(pending.run.jobs[0].status, 'pending');
  assert.equal(pending.run.jobs[0].attempts, 0);
  const [filename, ...extras] = await readdir(receipts);
  assert.deepEqual(extras, []);
  const firstReceipt = await readFile(join(receipts, filename), 'utf8');
  assert.equal(JSON.parse(firstReceipt).id, pending.run.jobs[0].id);

  now += 10000;
  running = await start(apps, data, { now: clock });
  const completed = await until(read, row => row.run.jobs[0]?.status === 'completed');
  assert.equal(completed.run.jobs[0].id, pending.run.jobs[0].id);
  assert.equal(completed.run.jobs[0].attempts, 1);
  assert.deepEqual(await readdir(receipts), [filename]);
  assert.equal(await readFile(join(receipts, filename), 'utf8'), firstReceipt);
});
