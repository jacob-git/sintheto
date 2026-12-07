import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { buildGuidedMaintenance } from '../src/guided-authoring.mjs';
import { exportCatalog } from '../src/catalog.mjs';

const studio = '/__sintheto/studio';
const guide = studio + '/guide';
const id = '/guided-maintenance';
const pending = html => html.match(/name="token" value="([^"]+)"/)[1];
const secondBuilding = 'South Building';
const recordId = '51000000-0000-4000-8000-000000000002';

test('guide asks who may release equipment, reports target gaps, and opens an authorized multi-building preview', async t => {
  const registry = createBuiltinRegistry();
  const target = { catalog: exportCatalog(registry), roles: ['fault-reporter'] };
  target.catalog.capabilities = target.catalog.capabilities.filter(item => item.type !== 'entity-list');
  const server = createStudioServer({ target });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const headers = cookie => cookie ? { cookie } : {};
  const get = (path, cookie) => fetch(origin + path, { headers: headers(cookie) });
  const post = (path, values, cookie) => fetch(origin + path, { method: 'POST', redirect: 'manual',
    headers: { origin, ...headers(cookie) }, body: new URLSearchParams(values) });
  const run = (command, data) => post(guide, { command, revision: '0', ...data });
  assert.match(await (await get(studio)).text(), /Guided creation/);
  const unsupported = await run('goal', { goal: 'Collect payments from a website.' });
  assert.equal(unsupported.status, 422);
  assert.match(await unsupported.text(), /choose a starter or use your own AI chat/);
  assert.equal((await run('goal', { goal: 'A maintenance desk for equipment repairs across multiple buildings.' })).status, 303);
  const first = await (await get(guide)).text();
  assert.match(first, /Who can review repairs and record a return to service/);
  assert.equal((await run('role', { token: pending(first), role: 'anyone' })).status, 422);
  assert.equal((await run('role', { token: pending(first), role: 'maintenance-supervisor' })).status, 303);
  const planned = await (await get(guide)).text();
  assert.match(planned, /Repairs|Repair queue/);
  assert.match(planned, /Equipment by building and linked repair orders/);
  assert.match(planned, /entity-list · equipment[\s\S]*missing/);
  assert.match(planned, /Not listed by the target: maintenance-supervisor/);
  assert.equal((await run('open', { token: pending(first) })).status, 409);
  assert.equal((await get(studio + '/export')).status, 404);
  assert.equal((await run('open', { token: pending(planned) })).status, 303);
  const exportBody = await (await get(studio + '/export')).json();
  assert.deepEqual(exportBody.access.readRoles, ['fault-reporter', 'maintenance-supervisor']);
  assert.equal((await get(id + '/equipment')).status, 401);
  assert.equal((await post(studio + '/actor', { revision: '1', actor: 'demo-maintenance-technician' })).status, 422);
  async function identity(actor) {
    const selected = await post(studio + '/actor', { revision: '1', actor });
    assert.equal(selected.status, 303);
    return selected.headers.get('set-cookie').split(';')[0];
  }
  const staff = await identity('demo-fault-reporter');
  const board = await (await get(id + '/equipment', staff)).text();
  assert.match(board, /North Building/);
  assert.ok(board.includes(secondBuilding));
  assert.match(board, /<td>Not available to this role<\/td>/);
  assert.doesNotMatch(board, /<td>(?:Available|On hold)<\/td>|name="availability-board.availability"/);
  const filtered = await (await get(id + '/equipment?availability-board.availability=ready', staff)).text();
  assert.match(filtered, /<td>Not available to this role<\/td>/);
  assert.match(await (await get('/__sintheto/preview', staff)).text(), /Multi-building Maintenance Desk/);
  const close = { current: 'release-review', next: 'released', approved: 'yes' };
  assert.equal((await post(id + '/repairs/' + recordId, close, staff)).status, 403);
  const lead = await identity('demo-maintenance-supervisor');
  const fullBoard = await (await get(id + '/equipment', lead)).text();
  assert.match(fullBoard, /<td>On hold<\/td>/);
  assert.match(fullBoard, /<td>Available<\/td>/);
  const decisionPath = id + '/repairs/' + recordId;
  const queue = await (await get(id + '/queue', lead)).text();
  assert.equal((await post(decisionPath, workflowFields(queue, decisionPath, close), lead)).status, 303);
  assert.match(await (await get(id + '/work-order/' + recordId, lead)).text(), /Status: Returned to service/);
});

test('choosing maintenance technicians changes the actual workflow role, not just the displayed label', async () => {
  const registry = createBuiltinRegistry();
  const { definition } = await buildGuidedMaintenance('maintenance-technician', registry);
  assert.deepEqual(definition.access.writeRoles, ['fault-reporter', 'maintenance-technician']);
  const workflow = definition.pages.find(page => page.id === 'queue').blocks.find(block => block.type === 'workflow');
  assert.deepEqual(workflow.access.reviewRoles, ['maintenance-technician']);
});
