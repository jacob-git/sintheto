import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer, createBuiltinRegistry } from '@pallattu/sintheto';

test('opt-in host diagnostics classify requests, skipped definitions and workflow failures without payloads', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-diagnostics-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const registry = createBuiltinRegistry();
  registry.register('diagnostic-fixture', {
    validate() {},
    render() { return '<p>Fixture enabled</p>'; },
    tick() { throw new Error('synthetic confidential worker detail'); }
  });
  await writeFile(join(root, 'desk.json'), JSON.stringify({
    id: 'desk', title: 'Work desk', version: 1, blocks: [
      { type: 'workflow', id: 'requests', heading: 'Queue', fieldLabel: 'Request', initial: 'new',
        states: [{ id: 'new', label: 'New' }] },
      { type: 'diagnostic-fixture', id: 'worker' }
    ]
  }));
  await writeFile(join(root, 'synthetic-private-filename.json'), '{');
  const events = [];
  const tick = Promise.withResolvers();
  const server = createAppServer({ directory: root, dataDirectory: join(root, 'data'), registry,
    onDiagnostic(event) {
      events.push(event);
      if (event.type === 'workflow.worker-failed') tick.resolve();
      if (event.type === 'workflow.rejected') throw new Error('observer errors cannot break the app');
    }
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = await fetch(base + '/desk/requests?payload=synthetic-query', {
    method: 'POST', redirect: 'manual', headers: { origin: base, cookie: 'fixture-cookie' },
    body: new URLSearchParams({ text: '', extra: 'synthetic-form-data' })
  });
  assert.equal(request.status, 422);
  assert.match(await request.text(), /Enter 1 to 200 characters/);
  await Promise.race([tick.promise, new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('Expected worker diagnostic')), 2000);
    timer.unref();
  })]);
  assert.ok(events.some(event => event.type === 'http.request' && event.app === 'desk' && event.action === 'requests' &&
    event.method === 'POST' && event.status === 422 && Number.isFinite(event.elapsedMs)));
  assert.ok(events.some(event => event.type === 'definitions.skipped' && event.source === 'request' && event.count === 1));
  assert.ok(events.some(event => event.type === 'workflow.rejected' && event.app === 'desk' && event.status === 422));
  assert.ok(events.some(event => event.type === 'workflow.worker-failed' && event.action === 'worker'));
  assert.doesNotMatch(JSON.stringify(events), /synthetic-(?:private|query|form)|confidential|fixture-cookie/);
});

test('support reference joins a request, its safe failure class, and audit outcome without trusting client IDs', async t => {
  const registry = createBuiltinRegistry();
  const { validateBlueprint } = await import('../src/index.mjs');
  const { createMemoryStorage } = await import('../src/preview.mjs');
  const storage = createMemoryStorage();
  const app = validateBlueprint({ id: 'desk', title: 'Desk', version: 1, blocks: [
    { type: 'workflow', id: 'queue', heading: 'Queue', fieldLabel: 'Request', initial: 'ready',
      states: [{ id: 'ready', label: 'Ready' }] }
  ] }, registry);
  const events = [], audits = [];
  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[app.id, app]]), errors: [] }),
    authenticate(req) {
      if (req.url === '/unavailable') throw new Error('Private identity failure');
      return { id: 'fixture-operator', roles: [] };
    },
    onDiagnostic: async event => { events.push(event); throw new Error('Fixture observer error'); },
    writeAudit: async event => { audits.push(event); throw new Error('Private audit failure'); }
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const bad = await fetch(base + '/unavailable', { headers: { 'x-sintheto-request-id': 'client-secret' } });
  assert.equal(bad.status, 500);
  const id = bad.headers.get('x-sintheto-request-id');
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.match(await bad.text(), new RegExp('Support reference: <code>' + id + '</code>'));
  const posted = await fetch(base + '/desk/queue', { method: 'POST', redirect: 'manual',
    headers: { origin: base }, body: new URLSearchParams({ text: 'Private submitted content' }) });
  assert.equal(posted.status, 303);
  const savedId = posted.headers.get('x-sintheto-request-id');
  assert.notEqual(id, savedId);
  assert.equal(storage.read('workflow', 'desk', 'queue').length, 1);
  await posted.text();
  assert.equal(audits[0].requestId, savedId);
  assert.ok(events.some(e => e.requestId === id && e.type === 'http.failure' && e.failure === 'load'));
  assert.ok(events.some(e => e.requestId === id && e.type === 'http.request' && e.status === 500));
  assert.ok(events.some(e => e.requestId === savedId && e.type === 'http.request' && e.status === 303));
  assert.ok(events.some(e => e.requestId === savedId && e.type === 'action.audit-failed' && e.eventId === audits[0].eventId));
  assert.ok(events.every(e => Number.isFinite(Date.parse(e.at)) && Object.isFrozen(e)));
  assert.doesNotMatch(JSON.stringify(events), /client-secret|Private|fixture-operator/);
});

test('receipt retries retain the same job reference across different worker scans', { timeout: 5000 }, async t => {
  const registry = createBuiltinRegistry();
  const { validateBlueprint } = await import('../src/index.mjs');
  const { createMemoryStorage } = await import('../src/preview.mjs');
  const storage = createMemoryStorage();
  const blueprint = validateBlueprint({ id: 'desk', title: 'Desk', version: 1, blocks: [
    { type: 'workflow', id: 'queue', heading: 'Queue', fieldLabel: 'Request', initial: 'ready',
      states: [{ id: 'ready', label: 'Ready' }],
      durable: { onEnter: [{ state: 'ready', action: 'write-receipt', message: 'Private receipt content',
        retry: { maxAttempts: 2, delayMs: 100 } }] } }
  ] }, registry);
  const failures = [], tried = Promise.withResolvers();
  const server = createAppServer({ registry, storage,
    getDefinitions: () => ({ apps: new Map([['desk', blueprint]]), errors: [] }),
    workflow: { pollMs: 30, deliverReceipt() { throw new Error('Private receipt provider error'); } },
    onDiagnostic: event => {
      if (event.type === 'workflow.receipt-failed') {
        failures.push(event);
        if (failures.length === 2) tried.resolve();
      }
    }
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const result = await fetch(base + '/desk/queue', { method: 'POST', redirect: 'manual',
    headers: { origin: base }, body: new URLSearchParams({ text: 'Private input' }) });
  assert.equal(result.status, 303);
  await tried.promise;
  const [row] = storage.read('workflow', 'desk', 'queue');
  const [job] = row.run.jobs;
  assert.equal(job.status, 'failed');
  assert.equal(job.attempts, 2);
  assert.equal(failures[0].jobId, job.id);
  assert.equal(failures[1].jobId, job.id);
  assert.match(failures[0].scanId, /^[a-f0-9-]{36}$/);
  assert.notEqual(failures[0].scanId, failures[1].scanId);
  assert.ok(failures.every(e => e.app === 'desk' && e.action === 'queue'));
  assert.ok(!JSON.stringify(failures).includes(row.id));
  assert.doesNotMatch(JSON.stringify(failures), /Private/);
});
