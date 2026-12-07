import assert from 'node:assert/strict';
import test from 'node:test';
import { createActionConfirmations } from '../src/action-confirmation.mjs';

test('workflow confirmation is one-time and bound to the destination, actor, record access, and lifetime', () => {
  let clock = 0;
  const confirmations = createActionConfirmations(() => clock);
  const actor = { id: 'reviewer' };
  const url = '/desk/queue?requests.state=submitted';
  const issue = () => confirmations.issue({ location: url + '#workflow-filters-requests', actor,
    blockId: 'requests', outcome: { kind: 'decision', recordId: 'fixture-request' }, secure: true });
  const cookie = issue();
  assert.match(cookie, /^sin_action_confirmation=[a-f0-9-]{36}; Path=\/desk\/queue; HttpOnly; SameSite=Strict; Max-Age=90; Secure$/);
  const consume = overrides => confirmations.take({ cookie, url, actor,
    canSee: (block, record) => block === 'requests' && record === 'fixture-request', ...overrides });
  assert.equal(consume({ cookie: 'sin_action_confirmation=fake' }), undefined);
  assert.equal(consume({ url: '/desk/queue' }), undefined);
  assert.equal(consume({ actor: { id: 'other' } }), undefined);
  assert.equal(consume({}).message, 'Decision saved.');
  assert.equal(consume({}), undefined);
  const hidden = issue();
  assert.equal(consume({ cookie: hidden, canSee: () => false }), undefined);
  assert.equal(consume({ cookie: hidden }), undefined);
  const expiring = issue();
  clock = 90000;
  assert.equal(consume({ cookie: expiring }), undefined);
  const older = issue();
  for (let i = 0; i < 128; i++) issue();
  assert.equal(consume({ cookie: older }), undefined);
  assert.equal(confirmations.issue({ location: url, actor, blockId: 'requests' }), undefined);
});
