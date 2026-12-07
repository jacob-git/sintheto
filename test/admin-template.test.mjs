import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';
import { createAppServer } from '../src/server.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { exportCatalog } from '../src/catalog.mjs';
import { validate } from '../src/definition.mjs';

const studio = '/__sintheto/studio';
const app = '/admin-operations';
const miaId = '60000000-0000-4000-8000-000000000001';
const taylorId = '60000000-0000-4000-8000-000000000002';
async function launch(server, t) {
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('Admin Operations enforces request ownership and review permission in both UI and direct requests', async t => {
  const origin = await launch(createStudioServer({ target: { catalog: exportCatalog(createBuiltinRegistry()), roles: ['requester'] } }), t);
  const get = async (path, cookie, extra = {}) => {
    const r = await fetch(origin + path, { headers: { ...extra, ...(cookie ? { cookie } : {}) } });
    return { status: r.status, html: await r.text() };
  };
  const post = async (path, fields, cookie, extra = {}) => {
    const r = await fetch(origin + path, { method: 'POST', body: new URLSearchParams(fields),
      headers: { origin, ...extra, ...(cookie ? { cookie } : {}) }, redirect: 'manual' });
    return { status: r.status, html: await r.text(), cookie: r.headers.get('set-cookie') };
  };
  const actor = async id => {
    const selected = await post(studio + '/actor', { revision: 1, actor: id });
    assert.equal(selected.status, 303);
    assert.match(selected.cookie, /HttpOnly; SameSite=Strict/);
    return selected.cookie.split(';')[0];
  };
  assert.equal((await post(studio + '/template', { revision: 0, template: 'admin-operations' })).status, 303);
  assert.match((await get(studio)).html, /Demo identity/);
  assert.doesNotMatch((await get(studio)).html, /href="\/__sintheto\/preview"/);
  assert.equal((await get(app, null, { 'x-role': 'reviewer', 'x-actor': 'devon-reviewer' })).status, 401);
  assert.equal((await get('/__sintheto/preview')).status, 404);
  assert.doesNotMatch((await get('/')).html, /Admin Operations Desk/);
  assert.equal((await get(app, 'sin_studio_demo=devon-reviewer')).status, 401);

  const mia = await actor('mia-requester');
  const devon = await actor('devon-reviewer');
  const taylor = await actor('taylor-dual-role');
  const rehearsal = (await get('/__sintheto/preview', mia)).html;
  assert.match(rehearsal, /Admin Operations Desk/);
  assert.match(rehearsal, /Role rehearsal · blueprint rules/);
  assert.ok(rehearsal.includes('<th scope="row">Signed out</th><td>Not applicable</td><td>Denied</td><td>Denied</td><td>0 of 1</td><td>0 of 1</td>'));
  assert.ok(rehearsal.includes('<th scope="row">requester</th><td>Listed</td><td>Allowed</td><td>Allowed</td><td>1 of 1</td><td>0 of 1</td>'));
  assert.ok(rehearsal.includes('<th scope="row">reviewer</th><td>Not listed</td><td>Allowed</td><td>Allowed</td><td>0 of 1</td><td>1 of 1</td>'));
  const miaHome = (await get(app, mia)).html;
  assert.match(miaHome, /data-density="compact"[^>]+--sin-accent:#33475b/);
  assert.match(miaHome, /Visible requests<\/dt><dd>2<\/dd>/);
  const queue = await get(app + '/queue', mia);
  assert.match(queue.html, /Read-only shipment dashboard access/);
  assert.doesNotMatch(queue.html, /name="next"|Reserve the training workspace/);
  assert.doesNotMatch((await get(app + '/history', mia)).html, /Reserve the training workspace/);
  assert.equal((await get(app + '/request/' + taylorId, mia)).status, 404);
  const decision = { current: 'submitted', next: 'approved', approved: 'yes' };
  assert.equal((await post(app + '/requests/' + miaId, decision, mia, { 'x-role': 'reviewer' })).status, 403);
  assert.equal((await post(app + '/requests/' + taylorId, decision, taylor)).status, 403);
  const dual = await get(app + '/queue', taylor);
  assert.match(dual.html, new RegExp('/requests/' + miaId));
  assert.doesNotMatch(dual.html, new RegExp('/requests/' + taylorId));
  assert.match((await get(app + '/queue', devon)).html, /Review-only view/);
  const form = { text: 'Issue a visitor badge', category: 'Operations support', team: 'Facilities',
    reason: 'A waste pickup is scheduled.', createdBy: 'devon-reviewer' };
  assert.equal((await post(app + '/requests', form, devon)).status, 403);
  assert.equal((await post(app + '/requests', form, mia)).status, 303);
  const history = await get(app + '/history', mia);
  const url = history.html.match(/href="(\/admin-operations\/request\/[0-9a-f-]+)">Issue a visitor badge/)[1];
  assert.equal((await get(url, mia)).status, 200);
  const decide = async (recordId, fields) => {
    const path = app + '/requests/' + recordId;
    return post(path, workflowFields((await get(app + '/queue', devon)).html, path, fields), devon);
  };
  assert.equal((await decide(miaId, { ...decision, approved: 'no' })).status, 422);
  assert.equal((await decide(miaId, decision)).status, 303);
  const record = await get(app + '/request/' + miaId, mia);
  assert.match(record.html, /Status: Approved/);
  assert.match(record.html, /Last decision: <strong>devon-reviewer<\/strong>/);
  assert.equal((await decide(url.split('/').at(-1), decision)).status, 303);
  const exported = await get(studio + '/export');
  assert.equal(JSON.parse(exported.html).id, 'admin-operations');
  assert.doesNotMatch(exported.html, /Issue a visitor badge|mia-requester|devon-reviewer/);
});

test('trusted host identity is required and protected workflows reject automatic or missing policy', async t => {
  const registry = createBuiltinRegistry();
  const { definition: appDefinition, fixtures } = await loadStarter('admin-operations');
  const storage = createMemoryStorage();
  for (const { scope, collection, rows } of fixtures) storage.save(scope, appDefinition.id, collection, rows);
  const definitions = { apps: new Map([[appDefinition.id, validate(appDefinition, registry)]]), errors: [] };
  const base = { registry, storage, getDefinitions: () => definitions };
  const anonymous = await launch(createAppServer(base), t);
  const decision = new URLSearchParams({ current: 'submitted', next: 'approved', approved: 'yes' });
  assert.equal((await fetch(anonymous + app)).status, 401);
  const trusted = await launch(createAppServer({ ...base, authenticate(req) {
    return req.headers.authorization === 'Bearer local-session-fixture' ? { id: 'host-reviewer', roles: ['reviewer'] } : null;
  } }), t);
  assert.equal((await fetch(trusted + app + '/requests/' + miaId, { method: 'POST', body: decision, redirect: 'manual',
    headers: { origin: trusted, 'x-role': 'reviewer' } })).status, 401);
  const authorization = 'Bearer local-session-fixture';
  const queue = await (await fetch(trusted + app + '/queue', { headers: { authorization } })).text();
  const action = app + '/requests/' + miaId;
  const fields = workflowFields(queue, action, Object.fromEntries(decision));
  assert.equal((await fetch(trusted + action, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual',
    headers: { origin: trusted, authorization } })).status, 303);
  assert.equal(storage.read('workflow', appDefinition.id, 'requests')[0].lastDecision.actorId, 'host-reviewer');

  const invalid = structuredClone(appDefinition);
  const workflow = invalid.pages.find(page => page.id === 'queue').blocks[0];
  workflow.events = { created: [{ type: 'set-state', state: 'approved' }] };
  assert.throws(() => validate(invalid, registry), /do not support automatic state changes/);
  delete workflow.events;
  delete workflow.access;
  assert.throws(() => validate(invalid, registry), /require an explicit workflow access policy/);
});
