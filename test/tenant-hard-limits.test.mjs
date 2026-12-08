import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import {
  createAppServer, createBuiltinRegistry, createTenantServer,
  measureReceiptUsage, startTenantProcess
} from '../src/index.mjs';

async function listen(t, server) {
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return 'http://127.0.0.1:' + server.address().port;
}

function durableApp(id, title) {
  return {
    id,
    title,
    version: 1,
    blocks: [{
      type: 'workflow',
      id: 'requests',
      heading: 'Requests',
      fieldLabel: 'Request',
      initial: 'submitted',
      states: [{ id: 'submitted', label: 'Submitted' }],
      durable: {
        onEnter: [{
          state: 'submitted',
          action: 'write-receipt',
          message: 'Receipt recorded',
          retry: { maxAttempts: 2, delayMs: 100 }
        }]
      }
    }]
  };
}

test('hard limit options validate ranges and combinations', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-limit-validate-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const hostModule = join(root, 'host.mjs');
  await writeFile(hostModule, 'export default () => ({ authenticate: () => null });');

  assert.throws(() => createAppServer({ directory: root, dataDirectory: root, requestTimeoutMs: 10 }), /requestTimeoutMs/);
  assert.throws(() => createAppServer({ directory: root, dataDirectory: root, workerTimeoutMs: 49 }), /workerTimeoutMs/);
  assert.throws(() => createTenantServer({
    root, tenantId: 'alpha', authenticate: () => null,
    configure: () => ({ limits: { requestTimeoutMs: 30 } })
  }), /requestTimeoutMs/);
  assert.throws(() => createTenantServer({
    root, tenantId: 'alpha', authenticate: () => null,
    configure: () => ({ limits: { workerTimeoutMs: 400_000 } })
  }), /workerTimeoutMs/);
  assert.throws(() => startTenantProcess({ root, tenantId: 'alpha', hostModule, maxMemoryMb: 16 }), /maxMemoryMb/);
  assert.throws(() => startTenantProcess({
    root, tenantId: 'alpha', hostModule, maxMemoryMb: 64, maxHeapMb: 128
  }), /maxHeapMb cannot exceed maxMemoryMb/);
  assert.throws(() => startTenantProcess({ root, tenantId: 'alpha', hostModule, maxCpuMs: 20 }), /maxCpuMs/);
  assert.throws(() => startTenantProcess({ root, tenantId: 'alpha', hostModule, cpuWindowMs: 500 }), /cpuWindowMs requires maxCpuMs/);
});

test('foreground execution cancellation bounds hanging auth, slow actions, and client disconnects', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-fg-cancel-'));
  const data = join(root, 'data');
  t.after(() => rm(root, { force: true, recursive: true }));
  await writeFile(join(root, 'desk.json'), JSON.stringify({
    version: 1,
    id: 'desk',
    title: 'Cancellation Desk',
    blocks: [{ type: 'slow-action', id: 'slow', label: 'Slow work' }]
  }));

  let authAborted = false;
  let actionAborted = false;
  let disconnectedAborted = false;
  const authEntered = Promise.withResolvers();
  const actionEntered = Promise.withResolvers();
  const disconnectEntered = Promise.withResolvers();
  const diagnostics = [];

  const registry = createBuiltinRegistry();
  registry.register('slow-action', {
    validate() {},
    render: (block, { appId }) => '<form method="post" action="/' + appId + '/' + block.id + '"><button>Run</button></form>',
    action(_block, { data: formData, signal }) {
      const mode = formData.get('mode');
      return new Promise(() => {
        if (mode === 'hang') {
          signal.addEventListener('abort', () => { actionAborted = true; }, { once: true });
          actionEntered.resolve();
        } else if (mode === 'disconnect') {
          signal.addEventListener('abort', () => { disconnectedAborted = true; }, { once: true });
          disconnectEntered.resolve();
        }
      });
    }
  });

  const server = createAppServer({
    directory: root,
    dataDirectory: data,
    registry,
    maxRequests: 1,
    requestTimeoutMs: 100,
    onDiagnostic: event => diagnostics.push(event),
    authenticate: async (req, { signal }) => {
      if (req.headers['x-hang-auth'] === 'yes') {
        signal.addEventListener('abort', () => { authAborted = true; }, { once: true });
        authEntered.resolve();
        await new Promise(() => {});
      }
      return { id: 'operator', roles: ['member'] };
    }
  });
  const base = await listen(t, server);

  // 1. Hanging authenticate times out cleanly with 504 and frees the concurrency slot.
  const authReq = fetch(base + '/desk', { headers: { 'x-hang-auth': 'yes' } });
  await authEntered.promise;
  const authRes = await authReq;
  assert.equal(authRes.status, 504);
  assert.match(await authRes.text(), /execution limit/);
  assert.equal(authAborted, true);

  // Concurrency slot must be free immediately.
  const okAfterAuth = await fetch(base + '/desk');
  assert.equal(okAfterAuth.status, 200);
  await okAfterAuth.text();

  // 2. Hanging capability action times out cleanly with 504 and frees the slot.
  const postHanging = mode => fetch(base + '/desk/slow', {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ mode })
  });
  const actionReq = postHanging('hang');
  await actionEntered.promise;
  const actionRes = await actionReq;
  assert.equal(actionRes.status, 504);
  await actionRes.text();
  assert.equal(actionAborted, true);

  const okAfterAction = await fetch(base + '/desk');
  assert.equal(okAfterAction.status, 200);
  await okAfterAction.text();

  // 3. Client disconnect aborts action signal and frees the concurrency slot before requestTimeoutMs.
  const clientAbort = new AbortController();
  const disconnectReq = fetch(base + '/desk/slow', {
    method: 'POST',
    redirect: 'manual',
    signal: clientAbort.signal,
    headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ mode: 'disconnect' })
  });
  await disconnectEntered.promise;
  clientAbort.abort();
  await assert.rejects(disconnectReq, error => error.name === 'AbortError');
  for (let i = 0; i < 20 && !disconnectedAborted; i++) await wait(10);
  assert.equal(disconnectedAborted, true);

  const okAfterDisconnect = await fetch(base + '/desk');
  assert.equal(okAfterDisconnect.status, 200);
  await okAfterDisconnect.text();

  assert.equal(diagnostics.filter(event => event.type === 'http.timeout').length, 2);
});

test('background worker cancellation stops hanging async ticks while subsequent ticks and HTTP proceed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-bg-cancel-'));
  t.after(() => rm(root, { force: true, recursive: true }));

  let hangingCalls = 0;
  let healthyCalls = 0;
  let tickAborted = false;
  const abortedSignal = Promise.withResolvers();
  const healthyDone = Promise.withResolvers();
  const diagnostics = [];

  const requestServer = createTenantServer({
    root,
    tenantId: 'alpha',
    authenticate: (_req, tenantId) => ({ tenantId, actor: { id: 'op', roles: ['member'] } }),
    configure(registry) {
      registry.register('hanging-tick', {
        validate() {},
        render: () => '<p>Hanging worker block</p>',
        tick(_block, { signal }) {
          hangingCalls++;
          if (hangingCalls === 1) {
            return new Promise(() => {
              signal.addEventListener('abort', () => {
                tickAborted = true;
                abortedSignal.resolve();
              }, { once: true });
            });
          }
        }
      });
      registry.register('healthy-tick', {
        validate() {},
        render: () => '<p>Healthy worker block</p>',
        tick() {
          healthyCalls++;
          if (healthyCalls >= 2) healthyDone.resolve();
        }
      });
      return {
        limits: { workerTimeoutMs: 80 },
        workflow: { pollMs: 50 },
        onDiagnostic: event => diagnostics.push(event)
      };
    }
  });

  await writeFile(join(root, 'alpha', 'apps', 'one.json'), JSON.stringify({
    id: 'one',
    title: 'Hanging Worker App',
    version: 1,
    blocks: [{ type: 'hanging-tick', id: 'slow-worker' }]
  }));
  await writeFile(join(root, 'alpha', 'apps', 'two.json'), JSON.stringify({
    id: 'two',
    title: 'Healthy Worker App',
    version: 1,
    blocks: [{ type: 'healthy-tick', id: 'fast-worker' }]
  }));

  const base = await listen(t, requestServer);
  await abortedSignal.promise;
  assert.equal(tickAborted, true);
  await healthyDone.promise;
  assert.ok(healthyCalls >= 2);
  const res = await fetch(base + '/two');
  assert.equal(res.status, 200);
  await res.text();
  assert.ok(diagnostics.some(event =>
    event.type === 'workflow.worker-failed' && event.app === 'one' && event.failure === 'timeout'
  ));
});

test('supervisor enforces sliding-window CPU limits without affecting sibling tenants', { timeout: 15_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-cpu-limit-'));
  const hostModule = join(root, 'host.mjs');
  const children = [];
  t.after(async () => {
    await Promise.all(children.map(child => child.stop()));
    await rm(root, { force: true, recursive: true });
  });
  await writeFile(hostModule, `
    import { performance } from 'node:perf_hooks';
    let burning = false;
    function spinChunk() {
      if (!burning) return;
      const until = performance.now() + 18;
      while (performance.now() < until) {}
      setImmediate(spinChunk);
    }
    export default () => ({
      authenticate(req, tenantId) {
        if (req.url === '/burn' && !burning) {
          burning = true;
          setImmediate(spinChunk);
        }
        if (req.headers.cookie === 'fixture=' + tenantId) {
          return { tenantId, actor: { id: 'op', roles: ['member'] } };
        }
        return null;
      }
    });
  `);

  const alpha = startTenantProcess({
    root, tenantId: 'alpha', hostModule, heartbeatMs: 250, maxCpuMs: 200, cpuWindowMs: 2_000
  });
  const beta = startTenantProcess({
    root, tenantId: 'beta', hostModule, heartbeatMs: 250
  });
  children.push(alpha, beta);

  const [one, two] = await Promise.all([alpha.ready, beta.ready]);
  const trigger = await fetch(one.url + '/burn', {
    headers: { cookie: 'fixture=alpha' }
  });
  assert.equal(trigger.status, 404);
  await trigger.text();

  const status = await alpha.exited;
  assert.deepEqual(status, { reason: 'cpu-limit', code: null, signal: 'SIGKILL' });
  assert.ok(alpha.metrics().cpuMs > 0);
  assert.equal((await fetch(two.url + '/', { headers: { cookie: 'fixture=beta' } })).status, 200);
});

test('supervisor enforces RSS memory cap and V8 heap OOM isolation', { timeout: 15_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-mem-limit-'));
  const hostModule = join(root, 'host.mjs');
  const children = [];
  t.after(async () => {
    await Promise.all(children.map(child => child.stop()));
    await rm(root, { force: true, recursive: true });
  });
  await writeFile(hostModule, `
    const retained = [];
    export default () => ({
      authenticate(req, tenantId) {
        if (req.url === '/rss-spike') {
          const buf = Buffer.alloc(160 * 1024 * 1024, 1);
          retained.push(buf);
        } else if (req.url === '/heap-oom') {
          const churn = () => {
            retained.push('x'.repeat(1024 * 1024));
            setImmediate(churn);
          };
          setImmediate(churn);
        }
        if (req.headers.cookie === 'fixture=' + tenantId) {
          return { tenantId, actor: { id: 'op', roles: ['member'] } };
        }
        return null;
      }
    });
  `);

  const alpha = startTenantProcess({ root, tenantId: 'alpha', hostModule, heartbeatMs: 200, maxMemoryMb: 128 });
  const beta = startTenantProcess({ root, tenantId: 'beta', hostModule, heartbeatMs: 200 });
  const gamma = startTenantProcess({ root, tenantId: 'gamma', hostModule, heartbeatMs: 2_000, maxHeapMb: 32 });
  children.push(alpha, beta, gamma);

  const [one, two, three] = await Promise.all([alpha.ready, beta.ready, gamma.ready]);

  await fetch(one.url + '/rss-spike', { headers: { cookie: 'fixture=alpha' } }).catch(() => {});
  assert.deepEqual(await alpha.exited, { reason: 'memory-limit', code: null, signal: 'SIGKILL' });

  await fetch(three.url + '/heap-oom', { headers: { cookie: 'fixture=gamma' } }).catch(() => {});
  const gammaExited = await gamma.exited;
  assert.equal(gammaExited.reason, 'memory-limit');

  assert.equal((await fetch(two.url + '/', { headers: { cookie: 'fixture=beta' } })).status, 200);
});

test('cumulative receipt limits hold under concurrent foreground/background load and restart', { timeout: 15_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-cumulative-receipts-'));
  const hostModule = join(root, 'host.mjs');
  const children = [];
  t.after(async () => {
    await Promise.all(children.map(child => child.stop()));
    await rm(root, { force: true, recursive: true });
  });
  await writeFile(hostModule, `
    export default ({ tenantId }) => ({
      authenticate(req, id) {
        if (req.headers.cookie === 'fixture=' + id) {
          return { tenantId: id, actor: { id: 'op', roles: ['member'] } };
        }
        return null;
      },
      configure: () => ({
        workflow: { pollMs: 40 },
        limits: tenantId === 'alpha' ? { receipts: 3, receiptBytes: 1200 } : {}
      })
    });
  `);

  let alpha = startTenantProcess({ root, tenantId: 'alpha', hostModule, heartbeatMs: 500 });
  const beta = startTenantProcess({ root, tenantId: 'beta', hostModule, heartbeatMs: 500 });
  children.push(alpha, beta);
  const [one, two] = await Promise.all([alpha.ready, beta.ready]);

  for (const appId of ['desk-a', 'desk-b']) {
    await writeFile(join(root, 'alpha', 'apps', appId + '.json'), JSON.stringify(durableApp(appId, 'Alpha ' + appId)));
  }
  await writeFile(join(root, 'beta', 'apps', 'desk-a.json'), JSON.stringify(durableApp('desk-a', 'Beta desk-a')));

  const post = (base, tenant, appId, text) => fetch(base + '/' + appId + '/requests', {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: 'fixture=' + tenant, origin: base },
    body: new URLSearchParams({ text })
  });
  const get = (base, tenant, appId) => fetch(base + '/' + appId, {
    headers: { cookie: 'fixture=' + tenant }
  });

  // Concurrent foreground reads and writes while durable receipt workers run.
  const writeResults = await Promise.all([
    post(one.url, 'alpha', 'desk-a', 'Alpha A1'),
    post(one.url, 'alpha', 'desk-b', 'Alpha B1'),
    post(one.url, 'alpha', 'desk-a', 'Alpha A2'),
    post(one.url, 'alpha', 'desk-b', 'Alpha B2'),
    post(one.url, 'alpha', 'desk-a', 'Alpha A3'),
    post(two.url, 'beta', 'desk-a', 'Beta 1'),
    post(two.url, 'beta', 'desk-a', 'Beta 2'),
    post(two.url, 'beta', 'desk-a', 'Beta 3'),
    post(two.url, 'beta', 'desk-a', 'Beta 4'),
    get(one.url, 'alpha', 'desk-a'),
    get(one.url, 'alpha', 'desk-b'),
    get(two.url, 'beta', 'desk-a')
  ]);
  for (let i = 0; i < 9; i++) assert.equal(writeResults[i].status, 303);
  for (let i = 9; i < 12; i++) assert.equal(writeResults[i].status, 200);

  const readJobs = async tenant => {
    const names = (await readdir(join(root, tenant, 'records'))).filter(name => name.endsWith('.requests.json'));
    const rows = [];
    for (const name of names) {
      rows.push(...JSON.parse(await readFile(join(root, tenant, 'records', name), 'utf8')));
    }
    return rows.flatMap(row => row.run?.jobs ?? []);
  };

  let alphaJobs = [];
  let betaJobs = [];
  for (let i = 0; i < 80; i++) {
    alphaJobs = await readJobs('alpha');
    betaJobs = await readJobs('beta');
    const alphaDone = alphaJobs.length === 5 && alphaJobs.every(job => ['completed', 'failed'].includes(job.status));
    const betaDone = betaJobs.length === 4 && betaJobs.every(job => job.status === 'completed');
    if (alphaDone && betaDone) break;
    await wait(50);
  }

  assert.equal(alphaJobs.filter(job => job.status === 'completed').length, 3);
  const failedBeforeRestart = alphaJobs.filter(job => job.status === 'failed');
  assert.equal(failedBeforeRestart.length, 2);
  assert.ok(failedBeforeRestart.every(job => job.attempts === 2));
  assert.equal(betaJobs.filter(job => job.status === 'completed').length, 4);

  const receiptsDir = join(root, 'alpha', 'records', 'receipts');
  const usageBefore = measureReceiptUsage(receiptsDir);
  assert.equal(usageBefore.files, 3);
  assert.ok(usageBefore.bytes > 0 && usageBefore.bytes <= 1200);
  const filesBefore = (await readdir(receiptsDir)).sort();
  for (const file of filesBefore) {
    assert.ok(JSON.parse(await readFile(join(receiptsDir, file), 'utf8')).id);
  }

  // Restart alpha and verify the cumulative budget persists across restarts.
  assert.equal((await alpha.stop()).reason, 'stopped');
  alpha = startTenantProcess({ root, tenantId: 'alpha', hostModule, heartbeatMs: 500 });
  children.push(alpha);
  const restarted = await alpha.ready;
  assert.equal((await post(restarted.url, 'alpha', 'desk-b', 'Alpha after restart')).status, 303);

  let jobsAfter = [];
  for (let i = 0; i < 60; i++) {
    jobsAfter = await readJobs('alpha');
    if (jobsAfter.length === 6 && jobsAfter.every(job => ['completed', 'failed'].includes(job.status))) break;
    await wait(50);
  }
  assert.equal(jobsAfter.filter(job => job.status === 'completed').length, 3);
  assert.equal(jobsAfter.filter(job => job.status === 'failed').length, 3);
  assert.deepEqual((await readdir(receiptsDir)).sort(), filesBefore);
  assert.deepEqual(measureReceiptUsage(receiptsDir), usageBefore);
  assert.equal((await get(two.url, 'beta', 'desk-a')).status, 200);
});
