import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { loadStarter } from '../src/starter-templates.mjs';

async function launch(t, options) {
  const server = createAppServer(options);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('failed split intake links to its queue without claiming the save failed or resubmitting', async t => {
  const { definition } = await loadStarter('purchase-approvals');
  const fixture = createMemoryStorage();
  let saves = 0;
  const origin = await launch(t, {
    getDefinitions: async () => ({ apps: new Map([[definition.id, definition]]) }),
    storage: {
      ...fixture,
      save(...args) {
        fixture.save(...args);
        saves++;
        throw new Error('synthetic storage detail');
      }
    },
    onDiagnostic() {}
  });
  const response = await fetch(origin + '/northline/spend', {
    method: 'POST', redirect: 'manual', headers: { origin },
    body: new URLSearchParams({ text: 'Synthetic request', team: 'Technology', supplier: 'Fixture', amount: '50' })
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('location'), null);
  assert.equal(response.headers.get('set-cookie'), null);
  const correlationId = response.headers.get('x-correlation-id');
  assert.ok(correlationId);
  const html = await response.text();
  assert.match(html, /<h1 id="problem-heading">Request could not be completed<\/h1>/);
  assert.ok(html.includes('Support reference: <code>' + correlationId + '</code>'));
  assert.match(html, /could not confirm this change[\s\S]*Check whether your change was saved/);
  const [, path] = html.match(/href="(\/northline\/[^"]+)">Open the queue<\/a>/);
  assert.doesNotMatch(html, /synthetic storage detail|Synthetic request|<form/);
  const queue = await fetch(origin + path);
  assert.equal(queue.status, 200);
  assert.match(await queue.text(), /Synthetic request/);
  assert.equal(saves, 1);
});

test('unavailable record recovery does not distinguish missing and inaccessible records', async t => {
  const { definition, fixtures } = await loadStarter('admin-operations');
  const storage = createMemoryStorage();
  for (const { scope, collection, rows } of fixtures) storage.save(scope, definition.id, collection, rows);
  assert.ok(storage.read('workflow', definition.id, 'requests').some(row => row.id === '60000000-0000-4000-8000-000000000002'));
  const origin = await launch(t, {
    getDefinitions: async () => ({ apps: new Map([[definition.id, definition]]) }),
    storage,
    authenticate: req => req.headers['x-fixture-actor'] === 'requester' ? { id: 'mia-requester', roles: ['requester'] } :
      { id: 'auditor', roles: ['auditor'] }
  });
  const denied = await fetch(origin + '/admin-operations/request/60000000-0000-4000-8000-000000000002');
  assert.equal(denied.status, 403);
  assert.doesNotMatch(await denied.text(), /href="\/admin-operations/);
  const get = id => fetch(origin + '/admin-operations/request/' + id, { headers: { 'x-fixture-actor': 'requester' } });
  const [hidden, missing] = await Promise.all([get('60000000-0000-4000-8000-000000000002'), get('60000000-0000-4000-8000-999999999999')]);
  assert.equal(hidden.status, 404);
  assert.equal(missing.status, 404);
  const html = await hidden.text();
  assert.equal(html, await missing.text());
  assert.match(html, /href="\/admin-operations\/queue">Open the queue<\/a>/);
  const queue = await fetch(origin + '/admin-operations/queue', { headers: { 'x-fixture-actor': 'requester' } });
  assert.equal(queue.status, 200);
  assert.doesNotMatch(await queue.text(), /Reserve the training workspace/);
});
