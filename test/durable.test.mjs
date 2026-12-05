import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { tickDurableRecord, validateDurable } from '../src/workflow-durable.mjs';
import { runWorkflowEvent } from '../src/workflow-rules.mjs';

async function until(read, condition) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (condition(value)) return value;
    await wait(10);
  }
  throw Error('Timed out waiting for expected durable workflow state.');
}
async function start(apps, data, workflow) {
  const server = createAppServer({ directory: apps, dataDirectory: data, workflow: { pollMs: 15, ...workflow } });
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
  assert.equal(await post(path, { current: 'approval', next: 'hold' }), 422);
  assert.equal(await post(path, { current: 'approval', next: 'hold', approved: 'yes' }), 303);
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
  const result = tickDurableRecord(block, record, 100, () => { throw Error('unavailable'); });
  assert.equal(result.run.jobs[0].status, 'failed');
  assert.equal(result.run.jobs[0].attempts, 2);
  assert.equal(tickDurableRecord(block, result, 1000, () => assert.fail('no third attempt')), result);
});
