import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { workflowFields } from '../scripts/workflow-form-fixture.mjs';

const queue = app => app.pages.find(page => page.id === 'queue').blocks[0];

test('assignment definitions require an optional reference and valid, distinct editable states', async () => {
  const { definition } = await loadStarter('service-desk');
  const registry = createBuiltinRegistry();
  assert.doesNotThrow(() => validate(definition, registry));
  for (const [modify, message] of [
    [b => { b.assignment.field = 'priority'; }, /requires an optional workflow reference field/],
    [b => { b.referenceFields[0].required = true; }, /requires an optional workflow reference field/],
    [b => { b.assignment.states = ['new', 'new']; }, /distinct declared workflow states/],
    [b => { b.assignment.states = ['wrong']; }, /distinct declared workflow states/]
  ]) {
    const app = structuredClone(definition);
    modify(queue(app));
    assert.throws(() => validate(app, registry), message);
  }
});

test('only a different authorized reviewer can assign a protected workflow record', async t => {
  const { definition, fixtures } = await loadStarter('service-desk');
  definition.access = { readRoles: ['requester', 'reviewer'], writeRoles: ['requester', 'reviewer'] };
  queue(definition).access = { submitRoles: ['requester'], reviewRoles: ['reviewer'] };
  validate(definition, createBuiltinRegistry());
  // The host verifies tokens and supplies the actor; assignee rows carry no access rights.
  const actors = new Map([
    ['submitter', { id: 'submission-owner', roles: ['requester'] }],
    ['same-user-reviewer', { id: 'submission-owner', roles: ['reviewer'] }],
    ['coordinator', { id: 'actual-reviewer', roles: ['reviewer'] }]
  ]);
  const collections = new Map(fixtures.filter(fixture => fixture.scope === 'entity')
    .map(fixture => [fixture.scope + ':' + fixture.collection, fixture.rows]));
  const storage = {
    read(scope, _app, collection) { return structuredClone(collections.get(scope + ':' + collection) ?? []); },
    save(scope, _app, collection, rows) { collections.set(scope + ':' + collection, structuredClone(rows)); }
  };
  const server = createAppServer({ storage, getDefinitions: () => ({ apps: new Map([[definition.id, definition]]) }),
    authenticate: request => actors.get(request.headers.authorization), workflow: { now: () => 1234 } });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, authorization, fields) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { origin, authorization },
      body: new URLSearchParams(fields), redirect: 'manual' });
    await response.text();
    return response.status;
  };
  const path = '/service-desk/tickets';
  assert.equal(await post(path, 'submitter', {
    text: 'Fictional support ticket', category: 'Hardware', team: 'Demo', priority: 'Routine'
  }), 303);
  const id = collections.get('workflow:tickets')[0].id;
  const getQueue = async authorization => (await fetch(origin + '/service-desk/queue', { headers: { authorization } })).text();
  assert.doesNotMatch(await getQueue('submitter'), /name="_sintheto_assignee"/);
  assert.doesNotMatch(await getQueue('same-user-reviewer'), /name="_sintheto_assignee"/);
  const form = await getQueue('coordinator');
  assert.match(form, /name="_sintheto_assignee"/);
  const action = path + '/' + id;
  const data = workflowFields(form, action, { _sintheto_assignee: 'nia-helpdesk' });
  assert.equal(await post(action, 'submitter', data), 403);
  assert.equal(await post(action, 'same-user-reviewer', data), 403);
  assert.equal(await post(action, 'coordinator', data), 303);
  const [row] = collections.get('workflow:tickets');
  assert.equal(row.state, 'new');
  assert.equal(row.createdBy, 'submission-owner');
  assert.equal(row.values.owner, 'nia-helpdesk');
  assert.equal(row.history.at(-1).actorId, 'actual-reviewer');
  assert.equal(row.history.at(-1).at, new Date(1234).toISOString());
  assert.deepEqual(row.history.at(-1).assignment, { toId: 'nia-helpdesk', toLabel: 'Nia Brooks' });
});
