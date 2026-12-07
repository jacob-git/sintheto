import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createAppServer, createBuiltinRegistry, validateBlueprint } from '@pallattu/sintheto';
import { createMemoryStorage } from '../src/preview.mjs';

test('workflow pagination applies after record permissions and preserves the page on a decision', async t => {
  const registry = createBuiltinRegistry();
  const app = {
    version: 1, id: 'desk', title: 'Request Desk',
    access: { readRoles: ['submitter', 'reviewer'], writeRoles: ['submitter', 'reviewer'] },
    pages: [
      { id: 'home', title: 'Home', blocks: [{ type: 'text', heading: 'Start', body: 'Open the queue.' }] },
      { id: 'queue', title: 'Queue', blocks: [{
        type: 'workflow', id: 'requests', heading: 'Review requests', fieldLabel: 'Request',
        initial: 'submitted', states: [{ id: 'submitted', label: 'Submitted', next: ['approved'] }, { id: 'approved', label: 'Approved' }],
        access: { submitRoles: ['submitter'], reviewRoles: ['reviewer'] }, pageSize: 2, queueFilters: true
      }] }
    ]
  };
  validateBlueprint(app, registry);
  for (const pageSize of [0, 101, 1.5, '2']) {
    const rejected = structuredClone(app);
    rejected.pages[1].blocks[0].pageSize = pageSize;
    assert.throws(() => validateBlueprint(rejected, registry), /pageSize must be an integer/);
  }
  const invalidFilters = structuredClone(app);
  invalidFilters.pages[1].blocks[0].queueFilters = 'yes';
  assert.throws(() => validateBlueprint(invalidFilters, registry), /queueFilters must be true or false/);
  const storage = createMemoryStorage();
  storage.save('workflow', 'desk', 'requests', [
    ['item-a', 'Own oldest', 'author-a'], ['item-b', 'Other oldest', 'author-b'],
    ['item-c', 'Own middle', 'author-a'], ['item-d', 'Other newest', 'author-b'],
    ['item-e', 'Own newest', 'author-a']
  ].map(([id, text, createdBy]) => ({ id, text, createdBy, state: 'submitted' })));
  const sessions = new Map([
    ['fixture-requester', { id: 'author-a', roles: ['submitter'] }],
    ['fixture-reviewer', { id: 'reviewer', roles: ['reviewer'] }]
  ]);
  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[app.id, app]]), errors: [] }),
    authenticate: request => sessions.get(request.headers.cookie?.split(';')[0]) });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async (query, who = 'requester', confirmation = '') => {
    const response = await fetch(base + '/desk/queue' + query, { headers: { cookie: 'fixture-' + who + confirmation } });
    assert.equal(response.status, 200);
    return response.text();
  };
  const first = await read('');
  assert.match(first, /Own newest[\s\S]*Own middle/);
  assert.doesNotMatch(first, /Own oldest|Other newest|Other oldest/);
  assert.match(first, /Page 1 of 2/);
  assert.match(first, /href="\/desk\/queue\?requests\.page=2">Next/);
  const last = await read('?requests.page=999999');
  assert.match(last, /Own oldest/);
  assert.doesNotMatch(last, /Own newest|Other oldest|>Next<\/a>/);
  const second = await read('?requests.page=2', 'reviewer');
  assert.match(second, /Own middle[\s\S]*Other oldest/);
  assert.match(second, /action="\/desk\/requests\/item-c\?requests\.page=2"/);
  const post = await fetch(base + '/desk/requests/item-c?requests.page=2', {
    method: 'POST', redirect: 'manual', headers: { origin: base, cookie: 'fixture-reviewer' },
    body: new URLSearchParams(workflowFields(second, '/desk/requests/item-c', { current: 'submitted', next: 'approved', _sintheto_focus: 'record' }))
  });
  assert.equal(post.status, 303);
  assert.equal(post.headers.get('location'), '/desk/queue?requests.page=2#workflow-requests.item-c');
  assert.match(await read('?requests.page=2', 'reviewer'), /Own middle<\/strong><span class="record-state">Approved/);

  const filtered = await read('?requests.q=OWN&requests.state=submitted');
  assert.match(filtered, /2 matching requests/);
  assert.match(filtered, /Own newest[\s\S]*Own oldest/);
  assert.doesNotMatch(filtered, /Own middle|Other newest|Other oldest|>Next<\/a>/);
  const forbidden = await read('?requests.q=other');
  assert.match(forbidden, /No requests match these filters/);
  assert.doesNotMatch(forbidden, /Other newest|Other oldest/);
  const queue = '?requests.q=own&requests.state=submitted';
  const filteredReview = await fetch(base + '/desk/requests/item-e' + queue, {
    method: 'POST', redirect: 'manual', headers: { origin: base, cookie: 'fixture-reviewer' },
    body: new URLSearchParams(workflowFields(await read(queue, 'reviewer'), '/desk/requests/item-e', { current: 'submitted', next: 'approved', _sintheto_focus: 'record' }))
  });
  assert.equal(filteredReview.headers.get('location'), '/desk/queue' + queue + '#workflow-filters-requests');
  const cookie = '; ' + filteredReview.headers.get('set-cookie').split(';')[0];
  assert.doesNotMatch(await read(queue + '&success=true', 'reviewer', cookie), /role="status">Decision saved/);
  assert.doesNotMatch(await read(queue, 'requester', cookie), /role="status">Decision saved/);
  const after = await read(queue, 'reviewer', cookie);
  assert.match(after, /id="workflow-filters-requests"[^>]*aria-describedby="workflow-action-confirmation"><p class="workflow-confirmation"[^>]*role="status">Decision saved\./);
  assert.doesNotMatch(await read(queue, 'reviewer', cookie), /role="status">Decision saved/);
  assert.match(after, /1 matching request<\/p>/);
  assert.match(after, /Own oldest/);
  assert.doesNotMatch(after, /Own newest|Own middle/);
});

test('split workflow views must point back to a single intake and the matching record route', () => {
  const registry = createBuiltinRegistry();
  const workflow = { type: 'workflow', id: 'requests', heading: 'Queue', fieldLabel: 'Request',
    initial: 'new', states: [{ id: 'new', label: 'New' }], queueFilters: true, queuePriority: ['new'],
    intakePage: 'intake', detailPage: 'detail' };
  const intake = { id: 'intake', title: 'Intake', blocks: [{ type: 'workflow-intake', source: 'requests', heading: 'New request' }] };
  const app = { version: 1, id: 'desk', title: 'Desk', pages: [
    { id: 'home', title: 'Review', blocks: [workflow] },
    intake, { id: 'detail', title: 'Details', recordSource: 'requests', blocks: [{ type: 'record', heading: 'Detail' }] }
  ] };
  validateBlueprint(app, registry);
  intake.blocks.push({ ...intake.blocks[0] });
  assert.throws(() => validateBlueprint(app, registry), /one matching workflow-intake/);
  intake.blocks.pop();
  workflow.detailPage = 'intake';
  assert.throws(() => validateBlueprint(app, registry), /detailPage must show records/);
  workflow.detailPage = 'detail';
  workflow.queuePriority = ['new', 'new'];
  assert.throws(() => validateBlueprint(app, registry), /queuePriority requires filters and distinct declared states/);
});
