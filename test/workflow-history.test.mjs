import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createAppServer, createBuiltinRegistry, validateBlueprint } from '@pallattu/sintheto';
import { createMemoryStorage } from '../src/preview.mjs';

function fixture() {
  const workflow = {
    type: 'workflow', id: 'requests', heading: 'Review requests', fieldLabel: 'Request',
    textFields: [{ id: 'department', label: 'Department' }],
    initial: 'submitted', states: [
      { id: 'submitted', label: 'Submitted', next: ['approved', 'returned'] },
      { id: 'approved', label: 'Approved' },
      { id: 'returned', label: 'Returned', next: ['submitted'] }
    ],
    access: { submitRoles: ['requester'], reviewRoles: ['reviewer'] },
    durable: { approvalStates: ['submitted'] },
    decisionActions: [
      { id: 'approve', label: 'Approve request', from: 'submitted', to: 'approved', reasonLabel: 'Approval reason' },
      { id: 'return', label: 'Send back', from: 'submitted', to: 'returned', reasonLabel: 'What needs changing?' }
    ]
  };
  return { workflow, app: {
    version: 1, id: 'desk', title: 'Request Desk',
    access: { readRoles: ['requester', 'reviewer'], writeRoles: ['requester', 'reviewer'] },
    pages: [
      { id: 'home', title: 'Home', blocks: [workflow] },
      { id: 'detail', title: 'Request detail', recordSource: 'requests', blocks: [{ type: 'record', heading: 'Request', columns: ['department'] }] }
    ]
  } };
}
test('decision action contracts reject undeclared, duplicate, and timer-owned edges', () => {
  const registry = createBuiltinRegistry();
  const { app, workflow } = fixture();
  validateBlueprint(app, registry);
  workflow.decisionActions.push({ ...workflow.decisionActions[0], id: 'again' });
  assert.throws(() => validateBlueprint(app, registry), /duplicate action ID or transition/);
  workflow.decisionActions.pop();
  workflow.decisionActions[0].to = 'missing';
  assert.throws(() => validateBlueprint(app, registry), /declared transition/);
  workflow.decisionActions[0].to = 'approved';
  workflow.durable = { timers: [{ state: 'submitted', next: 'approved', delayMs: 100 }] };
  assert.throws(() => validateBlueprint(app, registry), /cannot replace a scheduled transition/);
});

test('named decisions validate input and record a timeline on the authorized detail route', async t => {
  const registry = createBuiltinRegistry();
  const { app } = fixture();
  const storage = createMemoryStorage();
  const at = Date.parse('2026-12-05T18:00:00Z');
  let clock = at;
  const sessions = new Map([
    ['requester', { id: 'owner', roles: ['requester', 'reviewer'] }],
    ['reviewer', { id: 'trusted-reviewer', roles: ['reviewer'] }],
    ['other', { id: 'other', roles: ['requester'] }]
  ]);
  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[app.id, app]]), errors: [] }),
    authenticate: request => sessions.get(request.headers.cookie), workflow: { now: () => clock } });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const rows = () => storage.read('workflow', 'desk', 'requests');
  const post = (path, who, data) => fetch(base + path, { method: 'POST', redirect: 'manual',
    headers: { origin: base, cookie: who }, body: new URLSearchParams(data) });
  const get = (path, who) => fetch(base + path, { headers: { cookie: who } });
  assert.equal((await post('/desk/requests', 'requester', { text: 'Safety gear' })).status, 303);
  const row = rows()[0];
  assert.deepEqual(row.history.map(step => step.kind), ['submitted']);
  const endpoint = '/desk/requests/' + row.id;
  const detail = '/desk/detail/' + row.id;
  const queue = await (await get('/desk', 'reviewer')).text();
  assert.match(queue, /Approval reason[\s\S]*Approve request[\s\S]*What needs changing\?/);
  assert.equal((await post(endpoint, 'requester', { current: 'submitted', decision: 'approve', approved: 'yes', decisionReason: 'Self' })).status, 403);
  assert.equal((await post(endpoint, 'reviewer', { current: 'submitted', next: 'approved', approved: 'yes' })).status, 409);
  const original = workflowFields(queue, endpoint, { current: 'submitted', decision: 'approve', approved: 'yes', decisionReason: 'Stale reason' });
  const missing = await post(endpoint, 'reviewer', { ...original, decisionReason: '  ' });
  assert.equal(missing.status, 422);
  assert.match(await missing.text(), /textarea name="decisionReason"[^>]*aria-invalid="true"[^>]*autofocus/);
  const returnDecision = { ...original, decision: 'return', approved: 'no', decisionReason: 'Check vendor quote' };
  const unconfirmed = await post(endpoint, 'reviewer', returnDecision);
  assert.equal(unconfirmed.status, 422);
  assert.match(await unconfirmed.text(), /Check vendor quote<\/textarea>[\s\S]*aria-invalid="true"/);
  assert.equal(rows()[0].history.length, 1);
  clock += 60_000;
  assert.equal((await post(endpoint, 'reviewer', { ...returnDecision, approved: 'yes', decisionReason: '  Need <quote>  ', actorId: 'fake' })).status, 303);
  const moved = await post(endpoint, 'reviewer', original);
  assert.equal(moved.status, 409);
  assert.match(await moved.text(), /Current status: Returned/);
  const currentQueue = async () => (await get('/desk', 'reviewer')).text();
  assert.equal((await post(endpoint, 'reviewer', workflowFields(await currentQueue(), endpoint, { current: 'returned', next: 'submitted' }))).status, 303);
  const stale = await post(endpoint, 'reviewer', original);
  assert.equal(stale.status, 409);
  const conflict = await stale.text();
  assert.match(conflict, /This decision was not saved[\s\S]*Current status: Submitted/);
  assert.doesNotMatch(conflict, /Stale reason/);
  const fresh = workflowFields(conflict, endpoint, { ...original, decisionReason: 'Quote verified' });
  assert.notEqual(fresh._sintheto_revision, original._sintheto_revision);
  assert.equal((await post(endpoint, 'reviewer', fresh)).status, 303);
  const final = rows()[0];
  assert.deepEqual(final.history.map(step => [step.kind, step.from, step.to]), [
    ['submitted', undefined, 'submitted'], ['decision', 'submitted', 'returned'],
    ['decision', 'returned', 'submitted'], ['decision', 'submitted', 'approved']
  ]);
  assert.equal(final.history[1].actorId, 'trusted-reviewer');
  assert.equal(final.history[1].at, '2026-12-05T18:01:00.000Z');
  assert.equal(final.history[1].reason, 'Need <quote>');
  const visible = await get(detail, 'requester');
  assert.equal(visible.status, 200);
  assert.match(await visible.text(), /Decision history[\s\S]*Approve request[\s\S]*Quote verified[\s\S]*Send back[\s\S]*Need &lt;quote&gt;/);
  assert.equal((await get(detail, 'other')).status, 404);
});

test('automatic steps are visible without treating them as named human decisions', async () => {
  const { runWorkflowEvent } = await import('../src/workflow-rules.mjs');
  const { advanceDurableTimer, enterDurableState } = await import('../src/workflow-durable.mjs');
  const { rememberWorkflowStep } = await import('../src/workflow-history.mjs');
  const block = {
    decisionActions: [{ id: 'approve', from: 'submitted', to: 'approved' }],
    states: [{ id: 'waiting', next: ['submitted'] }, { id: 'submitted', next: ['approved'] }, { id: 'approved' }],
    durable: { timers: [{ state: 'waiting', next: 'submitted', delayMs: 100 }] }
  };
  const row = enterDurableState(block, { id: 'example', state: 'waiting' }, undefined, 0).record;
  rememberWorkflowStep(block, row, { kind: 'submitted', at: 0 });
  const later = advanceDurableTimer(block, row, 100);
  assert.equal(later.state, 'submitted');
  assert.ok(later.revision);
  assert.notEqual(later.revision, row.revision);
  assert.deepEqual(later.history.map(entry => [entry.kind, entry.to]), [['submitted', 'waiting'], ['timer', 'submitted']]);
  assert.equal(row.history.length, 1);
  block.events = { transitioned: [{ type: 'set-state', state: 'approved' }] };
  assert.match(runWorkflowEvent(block, 'transitioned', { state: 'submitted' }).error.message, /cannot perform a named decision/);
  for (let i = 0; i < 51; i++) rememberWorkflowStep(block, later, { kind: 'decision', at: i + 1000 });
  assert.equal(later.history.length, 50);
  assert.equal(later.historyTruncated, true);
});
