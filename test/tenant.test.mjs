import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createReceiptWriter, ReceiptLimitError } from '../src/receipts.mjs';
import { createTenantServer } from '../src/tenant.mjs';
import { mockCatalogPack } from '../src/packs/mock-catalog.mjs';

const sessions = new Map([
  ['alpha-test-session', { tenantId: 'alpha', actor: { id: 'same-user-id', roles: ['member'] } }],
  ['beta-test-session', { tenantId: 'beta', actor: { id: 'same-user-id', roles: ['member'] } }]
]);
const authenticate = req => sessions.get(req.headers.cookie?.match(/^session=(.+)$/)?.[1]);

const app = (id, title) => ({
  id, title, version: 1, blocks: [
    { type: 'workflow', id: 'requests', heading: 'Requests', fieldLabel: 'Request', initial: 'submitted',
      states: [{ id: 'submitted', label: 'Submitted' }] }
  ]
});

async function listen(t, server) {
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = 'http://127.0.0.1:' + server.address().port;
  return (path, { session, data, headers = {} } = {}) => fetch(base + path, {
    headers: { ...(session ? { cookie: 'session=' + session + '-test-session' } : {}), ...headers,
      ...(data ? { origin: base } : {}) },
    ...(data ? { method: 'POST', redirect: 'manual', body: new URLSearchParams(data) } : {})
  });
}

test('dedicated tenant runtimes separate definitions, capabilities and records with the same IDs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-tenant-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const alpha = await listen(t, createTenantServer({ root, tenantId: 'alpha', authenticate, configure(registry, tenantId) {
    assert.equal(tenantId, 'alpha');
    registry.installPack(mockCatalogPack, ['fixtures:read']);
    return { assets: new Map([['/__sintheto/alpha-only.mjs', 'export default "alpha module";']]) };
  } }));
  const beta = await listen(t, createTenantServer({ root, tenantId: 'beta', authenticate }));
  for (const tenant of ['alpha', 'beta']) {
    await writeFile(join(root, tenant, 'apps', 'desk.json'), JSON.stringify(app('desk', tenant + ' workspace')));
  }
  await writeFile(join(root, 'alpha', 'apps', 'private.json'), JSON.stringify(app('private-desk', 'Alpha only work')));
  const submit = (request, session, text, route = 'desk') =>
    request('/' + route + '/requests', { session, data: { text } });
  assert.equal((await submit(alpha, 'alpha', 'Alpha synthetic record')).status, 303);
  assert.equal((await submit(alpha, 'alpha', 'Other app synthetic record', 'private-desk')).status, 303);
  assert.equal((await submit(beta, 'beta', 'Beta synthetic record')).status, 303);
  for (const [request, tenant, own, other] of [
    [alpha, 'alpha', 'Alpha synthetic record', 'Beta synthetic record'],
    [beta, 'beta', 'Beta synthetic record', 'Alpha synthetic record']
  ]) {
    const response = await request('/desk', { session: tenant });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(tenant + ' workspace'));
    assert.ok(html.includes(own));
    assert.ok(!html.includes(other));
    assert.doesNotMatch(html, /Other app synthetic record/);
  }
  assert.equal((await beta('/private-desk', { session: 'beta' })).status, 404);
  assert.equal((await alpha('/private-desk', { session: 'beta' })).status, 401);
  assert.equal((await submit(beta, 'alpha', 'Rejected cross-tenant write')).status, 401);
  assert.equal((await alpha('/__sintheto/catalog', { headers: { 'x-tenant-id': 'alpha' } })).status, 401);
  assert.equal((await alpha('/__sintheto/alpha-only.mjs', { session: 'beta' })).status, 401);
  assert.equal((await alpha('/__sintheto/alpha-only.mjs', { session: 'alpha' })).status, 200);
  const catalog = async (request, session) => (await (await request('/__sintheto/catalog', { session })).json()).packs;
  assert.equal((await catalog(alpha, 'alpha')).length, 1);
  assert.deepEqual(await catalog(beta, 'beta'), []);
});

test('tenant provisioning requires host membership and rejects aliased directories', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-tenant-path-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  assert.throws(() => createTenantServer({ root, tenantId: 'alpha' }), /membership resolver/);
  assert.throws(() => createTenantServer({ root, tenantId: '../alpha', authenticate }), /lowercase slug/);
  createTenantServer({ root, tenantId: 'alpha', authenticate });
  await symlink(join(root, 'alpha'), join(root, 'beta'), 'dir');
  assert.throws(() => createTenantServer({ root, tenantId: 'beta', authenticate }), /not symbolic links/);
});

test('tenant connectors are denied by default and explicitly granted per app and operation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-tenant-grants-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const attached = await listen(t, createTenantServer({ root, tenantId: 'alpha', authenticate, configure(registry) {
    const base = mockCatalogPack.connectors['demo-catalog'];
    registry.installPack({
      ...mockCatalogPack, connectors: {
        'demo-catalog': { ...base, operations: { ...base.operations, second: base.operations.list } }
      }
    }, ['fixtures:read']);
    return { connectorGrants: { 'catalog-desk': ['demo-catalog.list'] } };
  } }));
  const connectorApp = (id, operation) => ({ id, title: id, version: 1, blocks: [{
    type: 'layout', mode: 'stack', blocks: [{ type: 'connector-table', heading: 'Catalog',
      connector: 'demo-catalog', operation, input: { catalog: 'equipment' }, columns: ['item'] }]
  }] });
  const dir = join(root, 'alpha', 'apps');
  await writeFile(join(dir, 'desk.json'), JSON.stringify(connectorApp('catalog-desk', 'list')));
  await writeFile(join(dir, 'other.json'), JSON.stringify(connectorApp('other-catalog', 'list')));
  const open = path => attached(path, { session: 'alpha' });
  const allowed = await open('/catalog-desk');
  assert.equal(allowed.status, 200);
  assert.match(await allowed.text(), /Projector/);
  const blocked = await open('/other-catalog');
  assert.equal(blocked.status, 404);
  assert.doesNotMatch(await blocked.text(), /Projector/);
  await writeFile(join(dir, 'desk.json'), JSON.stringify(connectorApp('catalog-desk', 'second')));
  assert.equal((await open('/catalog-desk')).status, 404);
});

test('managed tenant limits reject excess requests and records without changing stored data', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-tenant-limits-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const entered = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const request = await listen(t, createTenantServer({
    root, tenantId: 'alpha',
    authenticate: async req => {
      if (req.headers['x-fixture-wait'] === 'yes') {
        entered.resolve();
        await resume.promise;
      }
      return authenticate(req);
    },
    configure: () => ({ limits: { apps: 1, rowsPerCollection: 1, bytesPerCollection: 256, activeRequests: 1 } })
  }));
  const dir = join(root, 'alpha', 'apps');
  await writeFile(join(dir, 'desk.json'), JSON.stringify(app('desk', 'Capacity desk')));
  const session = 'alpha';
  const first = request('/desk', { session, headers: { 'x-fixture-wait': 'yes' } });
  await entered.promise;
  try { assert.equal((await request('/desk', { session })).status, 429); }
  finally { resume.resolve(); }
  assert.equal((await first).status, 200);
  const submit = text => request('/desk/requests', { session, data: { text } });
  assert.equal((await submit('A'.repeat(190))).status, 507);
  assert.equal((await submit('One permitted record')).status, 303);
  assert.equal((await submit('Second record')).status, 507);
  const page = await (await request('/desk', { session })).text();
  assert.match(page, /One permitted record/);
  assert.doesNotMatch(page, /Second record/);
  await writeFile(join(dir, 'other.json'), JSON.stringify(app('other', 'Other desk')));
  const limited = await request('/desk', { session });
  assert.equal(limited.status, 507);
  assert.match(await limited.text(), /definition limit/);
});

test('tenant receipt budget persists across writer recreation and counts encoded bytes and leftover files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-receipt-budget-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const receipt = {
    id: '00000000-0000-4000-8000-000000000001',
    message: 'Résumé 📦'
  };
  const body = JSON.stringify(receipt) + '\n';
  const next = { ...receipt, id: '00000000-0000-4000-8000-000000000002' };
  const maxReceiptBytes = Buffer.byteLength(body);
  assert.throws(() => createReceiptWriter(directory, { maxReceiptBytes: maxReceiptBytes - 1 })(
    'desk', 'requests', receipt), ReceiptLimitError);
  assert.deepEqual(await readdir(directory), []);
  createReceiptWriter(directory, { maxReceiptBytes })('desk', 'requests', receipt);
  const recovered = createReceiptWriter(directory, { maxReceiptBytes });
  recovered('desk', 'requests', { ...receipt, message: 'Replay must not replace receipt' });
  const filename = 'desk.requests.' + receipt.id + '.json';
  assert.equal(await readFile(join(directory, filename), 'utf8'), body);
  assert.throws(() => recovered('another-desk', 'requests', next), ReceiptLimitError);
  await writeFile(join(directory, '.abandoned.tmp'), 'leftover');
  const countLimited = createReceiptWriter(directory, { maxReceipts: 2 });
  assert.throws(() => countLimited('another-desk', 'requests', next), ReceiptLimitError);
  assert.deepEqual((await readdir(directory)).sort(), ['.abandoned.tmp', filename]);
  await rm(join(directory, '.abandoned.tmp'));
  countLimited('another-desk', 'requests', next);
  assert.equal((await readdir(directory)).length, 2);
});

test('background receipt jobs share a tenant cap across apps while foreground requests proceed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-tenant-receipts-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  assert.throws(() => createTenantServer({
    root, tenantId: 'invalid', authenticate, configure: () => ({ limits: { receipts: 0 } })
  }), /receipts must be an integer/);
  const request = await listen(t, createTenantServer({
    root, tenantId: 'alpha', authenticate, configure: () => ({ limits: { receipts: 1 } })
  }));
  const read = async id => JSON.parse(await readFile(join(root, 'alpha', 'records', id + '.requests.json'), 'utf8'))[0];
  const receipts = join(root, 'alpha', 'records', 'receipts');
  const session = 'alpha';
  for (const id of ['desk', 'another-desk']) {
    const blueprint = app(id, 'Receipt demo');
    blueprint.blocks[0].durable = {
      onEnter: [{ state: 'submitted', action: 'write-receipt', message: 'Demo receipt',
        retry: { maxAttempts: 2, delayMs: 100 } }]
    };
    await writeFile(join(root, 'alpha', 'apps', id + '.json'), JSON.stringify(blueprint));
  }
  const submit = id => request('/' + id + '/requests', { session, data: { text: 'Synthetic task' } });
  const responses = await Promise.all([submit('desk'), submit('another-desk')]);
  assert.deepEqual(responses.map(response => response.status), [303, 303]);
  let jobs;
  for (let i = 0; i < 50; i++) {
    const page = await request('/desk', { session });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Synthetic task/);
    jobs = await Promise.all(['desk', 'another-desk'].map(async id => (await read(id)).run.jobs[0]));
    if (jobs.every(job => ['failed', 'completed'].includes(job.status))) break;
    await wait(60);
  }
  assert.deepEqual(jobs.map(job => job.status).sort(), ['completed', 'failed']);
  assert.equal(jobs.find(job => job.status === 'failed').attempts, 2);
  const files = await readdir(receipts);
  assert.equal(files.length, 1);
  assert.ok(files[0].endsWith('.' + jobs.find(job => job.status === 'completed').id + '.json'));
});
