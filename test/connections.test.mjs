import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { createConnectionStore, formatRecoveryGuidance, renderConnectionBanner } from '../src/connections.mjs';
import { ConnectorError, invokeConnectorAsync } from '../src/connectors.mjs';
import { validate } from '../src/definition.mjs';

test('scoped connections isolate secrets, enforce workspace/app/env boundaries, and guide recovery on expiry or revocation', async t => {
  let rejectRequests = false;
  const externalApi = createServer((req, res) => {
    if (rejectRequests) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'token expired' }));
      return;
    }
    if (req.headers.authorization !== 'Bearer live-secret-token-9876' && req.headers.authorization !== 'Bearer rotated-secret-4321') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, items: [{ id: 'po-1', total: 250 }] }));
  });
  const ready = once(externalApi, 'listening');
  externalApi.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => externalApi.close(resolve)));
  await ready;
  const endpoint = 'http://127.0.0.1:' + externalApi.address().port;

  // Reject unsafe endpoints and embedded credentials.
  const store = createConnectionStore();
  assert.throws(() => store.connect({
    workspaceId: 'acme', appId: 'northline', environment: 'production', connectorId: 'erp',
    endpoint: 'http://remote.example.com/api', secret: 'abc'
  }), /https:\/\//);
  assert.throws(() => store.connect({
    workspaceId: 'acme', appId: 'northline', environment: 'production', connectorId: 'erp',
    endpoint: 'https://user:pass@remote.example.com/api', secret: 'abc'
  }), /embedded|Do not embed/i);

  const scope = { workspaceId: 'acme', appId: 'northline', environment: 'production', connectorId: 'erp' };
  const initial = store.connect({
    ...scope,
    endpoint,
    authType: 'bearer',
    secret: 'live-secret-token-9876',
    ownerRole: 'finance-ops'
  });
  assert.equal(initial.status, 'untested');
  assert.equal(initial.keyHint, '••••9876');
  assert.ok(!JSON.stringify(initial).includes('live-secret-token-9876'));

  // Untested connection cannot execute yet.
  assert.throws(() => store.resolveForExecution(scope),
    err => err instanceof ConnectorError && err.kind === 'permission-denied' && /finance-ops/.test(err.message));

  // Verify testConnection against live loopback HTTP server.
  const tested = await store.testConnection(scope);
  assert.equal(tested.ok, true);
  assert.equal(tested.status, 'connected');

  const resolved = store.resolveForExecution(scope);
  assert.equal(resolved.headers.authorization, 'Bearer live-secret-token-9876');

  // Strict scoping: different workspace, app, or environment cannot resolve the production connection.
  assert.throws(() => store.resolveForExecution({ ...scope, environment: 'staging' }),
    err => err instanceof ConnectorError && err.kind === 'permission-denied' && /acme\/northline\/staging\/erp/.test(err.message));
  assert.throws(() => store.resolveForExecution({ ...scope, appId: 'facilities' }),
    err => err instanceof ConnectorError && err.kind === 'permission-denied');
  assert.throws(() => store.resolveForExecution({ ...scope, workspaceId: 'globex' }),
    err => err instanceof ConnectorError && err.kind === 'permission-denied');

  // Expiry during test (upstream 401) transitions to expired with recovery guidance.
  rejectRequests = true;
  const expiredTest = await store.testConnection(scope);
  assert.equal(expiredTest.ok, false);
  assert.equal(expiredTest.status, 'expired');
  assert.match(expiredTest.guidance, /finance-ops/);
  assert.match(expiredTest.guidance, /reconnect/i);
  assert.throws(() => store.resolveForExecution(scope),
    err => err instanceof ConnectorError && err.kind === 'permission-denied' && err.code === 'connection-expired');

  // Reconnect with refreshed token and confirm recovery.
  rejectRequests = false;
  store.reconnect(scope, { secret: 'rotated-secret-4321' });
  assert.equal((await store.testConnection(scope)).ok, true);

  // Use inside an async connector operation, then revoke mid-run and confirm clear recovery banner & error.
  const registry = createBuiltinRegistry().installPack({
    id: 'erp-sync',
    version: '1.0.0',
    connectors: {
      erp: {
        permissions: ['erp:read'],
        operations: {
          ping: {
            mode: 'read',
            requiredPermissions: ['erp:read'],
            input: {},
            result: { ok: 'boolean' },
            async run(_input, { signal, connection }) {
              const res = await fetch(connection.endpoint, { headers: connection.headers, signal });
              return { ok: res.ok };
            }
          }
        }
      }
    }
  }, ['erp:read']);
  const blueprint = validate({
    version: 1, id: 'northline', title: 'Northline', blocks: [{ type: 'text', heading: 'App', body: 'External sync' }]
  }, registry);
  assert.equal(blueprint.id, 'northline');
  assert.ok(!JSON.stringify(blueprint).includes('rotated-secret-4321'));

  const okResult = await invokeConnectorAsync(registry.getConnector('erp').operations.ping, {}, {
    permissions: ['erp:read'],
    connection: store.resolveForExecution(scope)
  });
  assert.deepEqual(okResult, { ok: true });

  const revoked = store.revoke(scope, { actor: 'sec-admin', reason: 'key rotation audit' });
  assert.equal(revoked.status, 'revoked');
  assert.equal(revoked.keyHint, 'None');
  const banner = renderConnectionBanner(revoked);
  assert.match(banner, /revoked/);
  assert.match(banner, /finance-ops/);
  assert.match(banner, /key rotation audit/);
  assert.ok(!banner.includes('rotated-secret-4321'));

  assert.throws(() => store.resolveForExecution(scope),
    err => err instanceof ConnectorError && err.kind === 'permission-denied' && /revoked/i.test(err.message) && /finance-ops/.test(err.message));

  // Expiry timestamp automatically triggers expiry before operation invocation.
  store.reconnect(scope, { secret: 'rotated-secret-4321', expiresAt: '2020-01-01T00:00:00Z' });
  const pastTest = await store.testConnection(scope, { now: Date.parse('2026-12-07T00:00:00Z') });
  assert.equal(pastTest.status, 'expired');
  assert.match(formatRecoveryGuidance(pastTest.connection), /finance-ops/);
});

test('scoped connection store persists metadata and encrypted secrets cleanly across restarts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-conn-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scope = { workspaceId: 'acme', appId: 'northline', environment: 'staging', connectorId: 'erp' };
  const store1 = createConnectionStore({ directory: dir, secretKey: 'host-master-key-material-123' });
  store1.connect({
    ...scope,
    endpoint: 'https://erp.example.com/v1',
    authType: 'header',
    headerName: 'x-api-key',
    secret: 'super-secret-value-7777',
    ownerRole: 'ops-lead'
  });
  await store1.testConnection(scope, {
    probe: ({ headers }) => {
      assert.equal(headers['x-api-key'], 'super-secret-value-7777');
      return { status: 200 };
    }
  });
  const metaRaw = readFileSync(join(dir, 'connections.json'), 'utf8');
  const secretRaw = readFileSync(join(dir, 'secrets.json'), 'utf8');
  assert.ok(!metaRaw.includes('super-secret-value-7777'));
  assert.ok(!secretRaw.includes('super-secret-value-7777'));
  assert.match(secretRaw, /aes-256-gcm/);

  // Reload store from disk with the same secretKey.
  const store2 = createConnectionStore({ directory: dir, secretKey: 'host-master-key-material-123' });
  const resolved = store2.resolveForExecution(scope);
  assert.equal(resolved.headers['x-api-key'], 'super-secret-value-7777');
  assert.equal(resolved.connection.keyHint, '••••7777');
  assert.equal(store2.listConnections({ environment: 'staging' }).length, 1);
  assert.equal(store2.listConnections({ environment: 'production' }).length, 0);
});
