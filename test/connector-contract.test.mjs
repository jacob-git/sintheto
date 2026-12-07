import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { connectorError, ConnectorError, defineConnector, invokeConnectorAsync } from '../src/connectors.mjs';
import { validate } from '../src/definition.mjs';
import { invokeConnector } from '../src/connectors.mjs';

test('async connector operations support read/write modes, deadlines, permissions, and two-app reuse over HTTP', async t => {
  const requests = [];
  const orders = [
    { ref: 'PO-100', supplier: 'North Wind', due: '2026-12-20', ready: true },
    { ref: 'PO-101', supplier: 'Harbor Supply', due: '2026-12-21', ready: false }
  ];
  const provider = createServer(async (req, res) => {
    requests.push({ method: req.method, url: req.url });
    if (req.url === '/slow') {
      await new Promise(resolve => setTimeout(resolve, 400));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(orders));
    }
    if (req.url === '/rate-limit') {
      res.writeHead(429, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'slow down' }));
    }
    if (req.url === '/bad-request') {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'invalid account' }));
    }
    if (req.method === 'GET' && req.url.startsWith('/orders')) {
      const limit = Number(new URL(req.url, 'http://127.0.0.1').searchParams.get('limit') ?? 10);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(orders.slice(0, limit)));
    }
    if (req.method === 'POST' && req.url === '/orders') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const saved = { id: 'ext-' + (orders.length + 1), ref: body.ref, scheduled: body.scheduled };
      res.writeHead(201, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(saved));
    }
    res.writeHead(404).end();
  });
  const ready = once(provider, 'listening');
  provider.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => provider.close(resolve)));
  await ready;
  const endpoint = 'http://127.0.0.1:' + provider.address().port;

  const pack = {
    id: 'erp-bridge',
    version: '1.0.0',
    capabilities: {
      'erp-lookup': {
        validate() {},
        render() { return '<p>ERP</p>'; }
      }
    },
    connectors: {
      erp: {
        permissions: ['erp:read', 'erp:write'],
        operations: {
          'list-orders': {
            mode: 'read',
            maxRows: 2,
            timeoutMs: 1200,
            requiredPermissions: ['erp:read'],
            input: { mode: { type: 'text', choices: ['normal', 'slow', 'rate-limit', 'bad-request', 'overflow'] }, limit: { type: 'number', required: false } },
            rows: { ref: 'text', supplier: 'text', due: 'date', ready: 'boolean' },
            async run(input, { signal }) {
              if (input.mode === 'overflow') {
                return [...orders, { ref: 'PO-102', supplier: 'Third', due: '2026-12-22', ready: true }];
              }
              const path = input.mode === 'normal' ? '/orders?limit=' + (input.limit ?? 2) : '/' + input.mode;
              const res = await fetch(endpoint + path, { signal });
              if (res.status === 429 || res.status >= 500) {
                throw connectorError('temporary-failure', 'Upstream rate limited.', { status: res.status });
              }
              if (!res.ok) {
                throw connectorError('permanent-failure', 'Upstream rejected request.', { status: res.status });
              }
              return res.json();
            }
          },
          'create-order': {
            mode: 'write',
            timeoutMs: 1200,
            requiredPermissions: ['erp:write'],
            input: { ref: { type: 'text' }, scheduled: { type: 'time' } },
            result: { id: 'text', ref: 'text', scheduled: 'time' },
            async run(input, { signal }) {
              const res = await fetch(endpoint + '/orders', {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify(input), signal
              });
              if (!res.ok) throw connectorError('permanent-failure', 'Create failed.', { status: res.status });
              return res.json();
            }
          }
        }
      }
    }
  };

  // Register on shared host registry and validate two distinct app definitions using the same connector pack.
  const registry = createBuiltinRegistry().installPack(pack, ['erp:read', 'erp:write']);
  const procurementApp = validate({
    version: 1, id: 'procurement-erp', title: 'Procurement',
    blocks: [{ type: 'erp-lookup' }]
  }, registry);
  const warehouseApp = validate({
    version: 1, id: 'warehouse-erp', title: 'Warehouse',
    blocks: [{ type: 'erp-lookup' }]
  }, registry);
  assert.equal(procurementApp.id, 'procurement-erp');
  assert.equal(warehouseApp.id, 'warehouse-erp');

  const connector = registry.getConnector('erp');
  const readOp = connector.operations['list-orders'];
  const writeOp = connector.operations['create-order'];

  // Successful bounded read (optional input omitted) and write with date/time scalars.
  const fetched = await invokeConnectorAsync(readOp, { mode: 'normal' }, { permissions: ['erp:read'] });
  assert.equal(fetched.length, 2);
  assert.equal(fetched[0].due, '2026-12-20');

  const created = await invokeConnectorAsync(writeOp, { ref: 'PO-200', scheduled: '14:30' }, { permissions: ['erp:write'] });
  assert.deepEqual(created, { id: 'ext-3', ref: 'PO-200', scheduled: '14:30' });

  // Distinguishable error taxonomy:
  await assert.rejects(
    () => invokeConnectorAsync(readOp, { mode: 'unknown' }, { permissions: ['erp:read'] }),
    err => err instanceof ConnectorError && err.kind === 'invalid-input' && err.retryable === false
  );
  await assert.rejects(
    () => invokeConnectorAsync(writeOp, { ref: 'PO-201', scheduled: '24:00' }, { permissions: ['erp:write'] }),
    err => err instanceof ConnectorError && err.kind === 'invalid-input' && err.retryable === false
  );
  await assert.rejects(
    () => invokeConnectorAsync(writeOp, { ref: 'PO-201', scheduled: '09:00' }, { permissions: ['erp:read'] }),
    err => err instanceof ConnectorError && err.kind === 'permission-denied' && err.retryable === false
  );
  await assert.rejects(
    () => invokeConnectorAsync(readOp, { mode: 'slow' }, { permissions: ['erp:read'], timeoutMs: 75 }),
    err => err instanceof ConnectorError && err.kind === 'temporary-failure' && err.retryable === true && err.code === 'timeout'
  );
  await assert.rejects(
    () => invokeConnectorAsync(readOp, { mode: 'rate-limit' }, { permissions: ['erp:read'] }),
    err => err instanceof ConnectorError && err.kind === 'temporary-failure' && err.retryable === true && err.status === 429
  );
  await assert.rejects(
    () => invokeConnectorAsync(readOp, { mode: 'bad-request' }, { permissions: ['erp:read'] }),
    err => err instanceof ConnectorError && err.kind === 'permanent-failure' && err.retryable === false && err.status === 400
  );
  await assert.rejects(
    () => invokeConnectorAsync(readOp, { mode: 'overflow' }, { permissions: ['erp:read'] }),
    err => err instanceof ConnectorError && err.kind === 'invalid-output' && err.retryable === false
  );
});

test('defineConnector validates deadlines, bounds, and permissions, and keeps sync invokeConnector strict', () => {
  assert.throws(() => defineConnector('bad-timeout', {
    permissions: ['a:read'],
    operations: { op: { input: {}, rows: { x: 'text' }, timeoutMs: 10, run: () => [] } }
  }), /timeoutMs/);

  assert.throws(() => defineConnector('bad-perm', {
    permissions: ['a:read'],
    operations: { op: { input: {}, rows: { x: 'text' }, requiredPermissions: ['a:write'], run: () => [] } }
  }), /requiredPermissions/);

  const asyncConn = defineConnector('async-only', {
    permissions: ['a:read'],
    operations: { op: { input: {}, rows: { x: 'text' }, async run() { return []; } } }
  });
  assert.throws(() => invokeConnector(asyncConn.operations.op, {}), /async operation/);
});
