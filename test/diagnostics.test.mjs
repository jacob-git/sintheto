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
