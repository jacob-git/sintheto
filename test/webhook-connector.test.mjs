import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConnectionStore, createDeliveryQueue, invokeConnectorAsync } from '../src/index.mjs';
import { createWebhookErpPack, dispatchApprovedOrder } from '../examples/webhook-connector/webhook-erp-pack.mjs';

test('webhook ERP connector pack handles idempotent delivery, 401 expiry/recovery, 429 rate limits, and uncertain drops', async t => {
  const workDir = await mkdtemp(join(tmpdir(), 'sintheto-webhook-test-'));
  t.after(() => rm(workDir, { recursive: true, force: true }));

  let mode = 'ok';
  let activeToken = 'secret-v1';
  let seq = 0;
  let postCount = 0;
  const orders = new Map();

  const server = createServer(async (req, res) => {
    if (mode === 'drop-socket' && req.method === 'POST') {
      req.socket.destroy();
      return;
    }
    if (req.headers.authorization !== 'Bearer ' + activeToken) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'expired' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (mode === 'rate-limit' && req.method === 'POST') {
      res.writeHead(429, { 'retry-after': '1', 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'slow down' }));
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/orders')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ orders: [...orders.values()] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/orders') {
      postCount++;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw || '{}');
      const key = req.headers['idempotency-key'] || body.ref;
      if (!orders.has(key)) {
        seq++;
        orders.set(key, {
          externalId: 'ERP-' + seq,
          ref: body.ref,
          supplier: body.supplier,
          status: 'created'
        });
      }
      const created = orders.get(key);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ externalId: created.externalId, status: created.status }));
      return;
    }
    res.writeHead(404).end();
  });

  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const endpoint = 'http://127.0.0.1:' + server.address().port;

  let currentNow = 1_765_200_000_000;
  const scope = { workspaceId: 'northline', appId: 'northline', environment: 'staging', connectorId: 'erp-webhook' };
  const connectionStore = createConnectionStore({
    directory: join(workDir, 'connections'),
    secretKey: 'test-vault-secret'
  });
  const deliveryQueue = createDeliveryQueue({
    directory: join(workDir, 'queue'),
    now: () => currentNow
  });
  const pack = createWebhookErpPack({ connectionStore, scope });

  connectionStore.connect({
    ...scope,
    endpoint,
    authType: 'bearer',
    secret: activeToken,
    ownerRole: 'finance-ops'
  });
  assert.equal((await connectionStore.testConnection(scope)).status, 'connected');

  // 1. Happy path + duplicate enqueue deduplication.
  const first = await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-1',
    order: { supplier: 'Acme Tools', costCenter: 'Operations', amountCents: 125000 }
  });
  assert.equal(first.job.status, 'delivered');
  assert.equal(first.job.externalId, 'ERP-1');
  assert.equal(first.duplicate, false);

  const dup = await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-1',
    order: { supplier: 'Acme Tools', costCenter: 'Operations', amountCents: 125000 }
  });
  assert.equal(dup.duplicate, true);
  assert.equal(postCount, 1);

  const readBack = await invokeConnectorAsync(
    pack.connectors['erp-webhook'].operations['list-orders'],
    { limit: 10 },
    { permissions: ['erp:read'] }
  );
  assert.equal(readBack.length, 1);
  assert.equal(readBack[0]['external-id'], 'ERP-1');

  // 2. Upstream 401 rotates connection into expired; operator reconnects and replays cleanly.
  activeToken = 'secret-v2';
  const failedAuth = await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-2',
    order: { supplier: 'Northwind', costCenter: 'IT', amountCents: 45000 }
  });
  assert.equal(failedAuth.job.status, 'failed');
  assert.equal(connectionStore.getConnection(scope).status, 'expired');

  connectionStore.reconnect(scope, { secret: 'secret-v2' });
  assert.equal((await connectionStore.testConnection(scope)).status, 'connected');
  deliveryQueue.replay(failedAuth.jobId, { actor: 'finance-ops', reason: 'Rotated ERP bearer token' });
  await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-2',
    order: { supplier: 'Northwind', costCenter: 'IT', amountCents: 45000 }
  });
  assert.equal(deliveryQueue.getJob(failedAuth.jobId).status, 'delivered');
  assert.equal(deliveryQueue.getJob(failedAuth.jobId).externalId, 'ERP-2');

  // 3. 429 rate-limit respects Retry-After and completes on retry after window passes.
  mode = 'rate-limit';
  const rateLimited = await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-3',
    order: { supplier: 'Apex Supply', costCenter: 'Field', amountCents: 80000 }
  });
  assert.equal(rateLimited.job.status, 'retry-wait');
  assert.equal(rateLimited.job.lastError.retryAfterMs, 1000);

  mode = 'ok';
  currentNow += 1500;
  await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-3',
    order: { supplier: 'Apex Supply', costCenter: 'Field', amountCents: 80000 }
  });
  assert.equal(deliveryQueue.getJob(rateLimited.jobId).status, 'delivered');

  // 4. Dropped socket marks job uncertain -> operator reconciles with externalId.
  mode = 'drop-socket';
  const dropped = await dispatchApprovedOrder({
    deliveryQueue, pack, connectionStore, scope, recordId: 'req-4', idempotentProvider: false,
    order: { supplier: 'Contoso Logistics', costCenter: 'Fleet', amountCents: 310000 }
  });
  assert.equal(dropped.job.status, 'uncertain');
  const reconciled = deliveryQueue.reconcile(dropped.jobId, {
    actor: 'finance-ops',
    externalId: 'ERP-MANUAL-99',
    note: 'Confirmed via ERP audit log'
  });
  assert.equal(reconciled.status, 'reconciled');
  assert.equal(reconciled.externalId, 'ERP-MANUAL-99');
});
