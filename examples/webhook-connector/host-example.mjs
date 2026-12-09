import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWebhookErpPack, dispatchApprovedOrder } from './webhook-erp-pack.mjs';

async function loadSintheto() {
  try {
    return await import('@pallattu/sintheto');
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND' && error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
      throw error;
    }
    return await import(new URL('../../src/index.mjs', import.meta.url).href);
  }
}

const { createConnectionStore, createDeliveryQueue, invokeConnectorAsync } = await loadSintheto();

async function startLocalReceiver(expectedToken) {
  const orders = new Map();
  let nextSeq = 100;
  const receiver = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer ' + expectedToken) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/orders')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ orders: [...orders.values()] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/orders') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body || '{}');
      const key = req.headers['idempotency-key'] || input.ref;
      if (!orders.has(key)) {
        nextSeq++;
        orders.set(key, {
          externalId: 'PO-' + nextSeq,
          ref: input.ref,
          supplier: input.supplier,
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
  await once(receiver.listen(0, '127.0.0.1'), 'listening');
  return {
    endpoint: 'http://127.0.0.1:' + receiver.address().port,
    close: () => new Promise(done => { receiver.close(done); receiver.closeAllConnections(); })
  };
}

const workDir = mkdtempSync(join(tmpdir(), 'sintheto-webhook-example-'));
const envEndpoint = process.env.ERP_WEBHOOK_URL?.trim();
const envToken = process.env.ERP_WEBHOOK_TOKEN?.trim() || 'demo-erp-token';
const demoReceiver = envEndpoint ? null : await startLocalReceiver(envToken);

try {
  const endpoint = envEndpoint || demoReceiver.endpoint;
  const scope = {
    workspaceId: 'northline',
    appId: 'northline',
    environment: 'staging',
    connectorId: 'erp-webhook'
  };

  const connectionStore = createConnectionStore({
    directory: join(workDir, 'connections'),
    secretKey: process.env.SINTHETO_VAULT_KEY || 'local-demo-vault-secret'
  });
  connectionStore.connect({
    ...scope,
    endpoint,
    authType: 'bearer',
    secret: envToken,
    ownerRole: 'finance-ops'
  });

  const probe = await connectionStore.testConnection(scope);
  if (!probe.ok) {
    throw new Error('Connection verification failed: ' + probe.guidance);
  }

  const deliveryQueue = createDeliveryQueue({ directory: join(workDir, 'queue') });
  const pack = createWebhookErpPack({ connectionStore, scope });

  const dispatch = await dispatchApprovedOrder({
    deliveryQueue,
    pack,
    connectionStore,
    scope,
    recordId: 'req-1001',
    order: {
      supplier: 'Northwind Hardware',
      costCenter: 'Engineering',
      amountCents: 625000
    }
  });

  const listed = await invokeConnectorAsync(
    pack.connectors['erp-webhook'].operations['list-orders'],
    { limit: 10 },
    { permissions: ['erp:read'], connection: connectionStore.resolveForExecution(scope) }
  );

  console.log(JSON.stringify({
    endpoint,
    connectionStatus: probe.status,
    jobStatus: dispatch.job.status,
    externalId: dispatch.job.externalId,
    listedOrders: listed
  }, null, 2));
} finally {
  if (demoReceiver) await demoReceiver.close();
  rmSync(workDir, { recursive: true, force: true });
}
