import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { workflowFields } from '../scripts/workflow-form-fixture.mjs';

const hour = 3600000;
const submitted = Date.parse('2026-12-06T20:30:00Z');
const id = 'service-desk', queue = '/' + id + '/queue', postTo = '/' + id + '/tickets';

test('deadlines distinguish on-time, overdue, and escalation at UTC boundaries across restart', async t => {
  const { definition, fixtures } = await loadStarter(id, submitted);
  const root = await mkdtemp(join(tmpdir(), 'sintheto-deadline-'));
  let now = submitted;
  let storage = createFileStorage(root);
  for (const { scope, collection, rows } of fixtures) storage.save(scope, id, collection, rows);
  const old = { id: 'f98e1305-0527-48e9-9333-c5ef5d19be30', state: 'new', text: 'Restored before deadlines' };
  storage.save('workflow', id, 'tickets', [...storage.read('workflow', id, 'tickets'), old]);
  let server, origin;
  async function start() {
    server = createAppServer({ storage, getDefinitions: () => ({ apps: new Map([[id, definition]]) }), workflow: { now: () => now } });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  const close = () => server?.listening && new Promise(resolve => server.close(resolve));
  t.after(async () => { await close(); await rm(root, { recursive: true, force: true }); });
  await start();
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = async (path, fields) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { origin },
      body: new URLSearchParams(fields), redirect: 'manual' });
    await response.text();
    assert.equal(response.status, 303);
    return response.headers.get('location');
  };
  const dueQuery = '?tickets.deadline=overdue';
  const escalation = '?tickets.deadline=escalation';
  const title = 'Verify office network port';
  assert.match(await get(queue + escalation), /Provision queue access for new dispatcher/);
  assert.doesNotMatch(await get(queue + dueQuery), /Reconnect the east training room display|Replace damaged headset|Restored before deadlines/);
  assert.match(await get(queue), /No deadline recorded/);

  // Untrusted form fields cannot change the server's due timestamp.
  await post(postTo, { text: title, category: 'Hardware', team: 'Facilities', priority: 'Routine', dueAt: '1' });
  const row = storage.read('workflow', id, 'tickets').find(r => r.text === title);
  const due = submitted + 48 * hour;
  assert.equal(row.dueAt, due);
  assert.equal(row.state, 'new');
  const detail = '/' + id + '/request/' + row.id;
  assert.match(await get(detail), new RegExp(new Date(due).toISOString().replace('.', '\\.')));
  assert.doesNotMatch(await get(queue + dueQuery), /Verify office network port/);
  now = due - 1;
  assert.doesNotMatch(await get(queue + dueQuery), /Verify office network port/);
  now = due;
  assert.match(await get(queue + dueQuery), /Verify office network port/);
  assert.doesNotMatch(await get(queue + escalation), /Verify office network port/);

  await close();
  storage = createFileStorage(root);
  const block = definition.pages.find(page => page.id === 'queue').blocks[0];
  block.deadline.hours = 72; // Future tickets use the new duration; stored tickets do not.
  now = due + 12 * hour;
  await start();
  assert.match(await get(queue + escalation), /Verify office network port/);
  const action = postTo + '/' + row.id;
  const decide = async fields => post(action + escalation,
    workflowFields(await get(queue + escalation), action, { ...fields, _sintheto_focus: 'record' }));
  await decide({ _sintheto_assignee: 'nia-helpdesk' });
  await decide({ current: 'new', next: 'assigned' });
  await decide({ current: 'assigned', next: 'in-progress' });
  const redirect = await decide({ current: 'in-progress', decision: 'resolve', decisionReason: 'Port tested.' });
  assert.equal(redirect, queue + escalation + '#workflow-filters-tickets');
  assert.doesNotMatch(await get(queue + escalation), /Verify office network port/);
  assert.match(await get(detail), /Status: Resolved/);
  assert.doesNotMatch(await get(detail), /Needs escalation/);
  assert.match(await get('/' + id + '/register'), /Latest activity[\s\S]*Port tested|Latest activity[\s\S]*Resolve request/);
  await post(action, workflowFields(await get(queue), action, { current: 'resolved', decision: 'reopen', decisionReason: 'Still down.' }));
  assert.equal(storage.read('workflow', id, 'tickets').find(r => r.id === row.id).dueAt, due);
  assert.match(await get(queue + escalation), /Verify office network port/);
});

test('deadline policy requires bounded UTC hours and distinct existing active states', async () => {
  const { definition } = await loadStarter(id);
  const registry = createBuiltinRegistry();
  for (const [deadline, message] of [
    [{ hours: 0, activeStates: ['new'] }, /whole hours/],
    [{ hours: 24, activeStates: ['new'], escalationHours: 2.5 }, /whole hours/],
    [{ hours: 24, activeStates: ['missing'] }, /distinct declared states/],
    [{ hours: 24, activeStates: ['new', 'new'] }, /distinct declared states/]
  ]) {
    const draft = structuredClone(definition);
    draft.pages.find(page => page.id === 'queue').blocks[0].deadline = deadline;
    assert.throws(() => validate(draft, registry), message);
  }
});

test('local deadline policies require exactly one schedule and validate its calendar inputs', async () => {
  const { definition } = await loadStarter(id);
  const registry = createBuiltinRegistry();
  const activeStates = ['new'];
  const local = { days: 1, time: '17:00', timeZone: 'America/Chicago' };
  const setDeadline = deadline => {
    definition.pages.find(page => page.id === 'queue').blocks[0].deadline = deadline;
    return validate(definition, registry);
  };
  assert.doesNotThrow(() => setDeadline({ local, activeStates }));
  for (const [deadline, message] of [
    [{ local, hours: 24, activeStates }, /exactly one/],
    [{ activeStates }, /exactly one/],
    [{ local: { ...local, timeZone: '+05:30' }, activeStates }, /named time zone/],
    [{ local: { ...local, timeZone: 'America/Nowhere' }, activeStates }, /named time zone/],
    [{ local: { ...local, days: 0 }, activeStates }, /calendar days/],
    [{ local: { ...local, time: '24:00' }, activeStates }, /HH:mm/],
    [{ local: { ...local, repeatedTime: 'guess' }, activeStates }, /reject, earlier or later/]
  ]) assert.throws(() => setDeadline(deadline), message);
});

test('local deadlines use the business date, reject skipped times and resolve repeated times explicitly', async t => {
  const { definition } = await loadStarter(id);
  const root = await mkdtemp(join(tmpdir(), 'sintheto-local-deadline-'));
  const storage = createFileStorage(root);
  let now;
  const block = definition.pages.find(page => page.id === 'queue').blocks[0];
  const server = createAppServer({ storage, getDefinitions: () => ({ apps: new Map([[id, definition]]) }), workflow: { now: () => now } });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const rows = () => storage.read('workflow', id, 'tickets');
  async function submit(text, at, schedule, expected) {
    now = Date.parse(at);
    block.deadline = { local: { days: 1, timeZone: 'America/Chicago', ...schedule }, activeStates: ['new'] };
    const before = rows().length;
    const response = await fetch(origin + postTo, { method: 'POST', headers: { origin },
      body: new URLSearchParams({ text, category: 'Hardware', team: 'Facilities', priority: 'Routine', dueAt: '1' }),
      redirect: 'manual' });
    const body = await response.text();
    if (expected instanceof RegExp) {
      assert.equal(response.status, 422, body);
      assert.match(body, expected);
      assert.equal(rows().length, before);
      return;
    }
    assert.equal(response.status, 303, body);
    const saved = rows().find(row => row.text === text);
    assert.equal(saved.dueAt, Date.parse(expected));
    return saved;
  }
  // Already Sunday UTC, but still Saturday evening at the site.
  const saved = await submit('Close at local five', '2026-03-08T03:30:00Z', { time: '17:00' }, '2026-03-08T22:00:00Z');
  await submit('Missing clock time', '2026-03-08T03:30:00Z', { time: '02:30' }, /local time that does not exist/);
  const fold = '2026-10-31T20:00:00Z';
  await submit('Repeated clock time', fold, { time: '01:30' }, /repeated local time/);
  await submit('First clock time', fold, { time: '01:30', repeatedTime: 'earlier' }, '2026-11-01T06:30:00Z');
  await submit('Second clock time', fold, { time: '01:30', repeatedTime: 'later' }, '2026-11-01T07:30:00Z');
  await submit('Thirty-minute fall back', '2026-04-04T02:00:00Z',
    { timeZone: 'Australia/Lord_Howe', time: '01:45', repeatedTime: 'later' }, '2026-04-04T15:15:00Z');
  await submit('Forty-five-minute zone at midnight', '2026-12-31T15:00:00Z',
    { timeZone: 'Asia/Kathmandu', time: '00:00' }, '2026-12-31T18:15:00Z');

  // A blueprint edit must not retroactively shift already written tickets.
  const detail = await fetch(origin + '/' + id + '/request/' + saved.id);
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /datetime="2026-03-08T22:00:00.000Z"/);
});
