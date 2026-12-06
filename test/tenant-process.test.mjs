import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { startTenantProcess } from '../src/index.mjs';

const hostFixture = `
function pause() {
  // Simulate a synchronous callback blocking the child's event loop. It
  // would eventually return on its own; the watchdog must stop it first.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000);
}
export default () => ({
  authenticate(req, tenantId) {
    if (req.url === '/slow') pause();
    if (req.headers.cookie === 'fixture=' + tenantId) {
      return { tenantId, actor: { id: 'sample', roles: ['member'] } };
    }
    return null;
  },
  configure(registry) {
    registry.register('fixture-tick', {
      validate() {},
      render: () => '<p>Fictional worker</p>',
      tick(block) { if (block.pause) pause(); }
    });
  }
});
`;

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-supervisor-'));
  const hostModule = join(root, 'host.mjs');
  const children = [];
  t.after(async () => {
    await Promise.all(children.map(child => child.stop()));
    await rm(root, { force: true, recursive: true });
  });
  await writeFile(hostModule, hostFixture);
  const start = (tenantId, overrides = {}) => {
    const child = startTenantProcess({ root, tenantId, hostModule, heartbeatMs: 300, ...overrides });
    children.push(child);
    return child;
  };
  const request = (address, tenant, path = '/') => fetch(address.url + path, {
    headers: { cookie: 'fixture=' + tenant }, signal: AbortSignal.timeout(5000)
  });
  return { root, start, request };
}

test('supervisor stops an unresponsive foreground process without stopping another tenant', { timeout: 10_000 }, async t => {
  const { start, request } = await setup(t);
  const alpha = start('alpha'), beta = start('beta');
  const [one, two] = await Promise.all([alpha.ready, beta.ready]);
  assert.notEqual(one.port, two.port);
  assert.throws(() => start('alpha'), /already owns this path/);
  assert.equal((await request(one, 'beta')).status, 401);
  const slow = assert.rejects(request(one, 'alpha', '/slow'), error =>
    error instanceof TypeError && error.cause !== undefined);
  for (let i = 0; i < 4; i++) {
    const response = await request(two, 'beta');
    assert.equal(response.status, 200);
    await response.text();
    await wait(80);
  }
  assert.deepEqual(await alpha.exited, { reason: 'heartbeat-timeout', code: null, signal: 'SIGKILL' });
  await slow;
  assert.equal((await request(two, 'beta')).status, 200);
  const restarted = start('alpha');
  assert.equal((await request(await restarted.ready, 'alpha')).status, 200);
  assert.equal((await restarted.stop()).reason, 'stopped');
});

test('supervisor stops an unresponsive background scan without requiring an HTTP request', { timeout: 10_000 }, async t => {
  const { root, start, request } = await setup(t);
  const alpha = start('alpha'), beta = start('beta');
  const [, two] = await Promise.all([alpha.ready, beta.ready]);
  const app = { id: 'desk', title: 'Fictional desk', version: 1, blocks: [
    { type: 'fixture-tick', id: 'fixture-worker', pause: true }
  ] };
  await writeFile(join(root, 'alpha', 'apps', 'desk.json'), JSON.stringify(app));
  assert.equal((await alpha.exited).reason, 'heartbeat-timeout');
  assert.equal((await request(two, 'beta')).status, 200);
});

test('supervisor kills a process that never finishes starting', { timeout: 10_000 }, async t => {
  const { root, start } = await setup(t);
  const hostModule = join(root, 'never-ready.mjs');
  await writeFile(hostModule, 'export default () => new Promise(() => {});');
  const child = start('alpha', { hostModule, startupMs: 350 });
  await assert.rejects(child.ready, /startup-timeout/);
  assert.deepEqual(await child.exited, { reason: 'startup-timeout', code: null, signal: 'SIGKILL' });
});
