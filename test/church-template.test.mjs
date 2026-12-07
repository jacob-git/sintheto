import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { loadStarterBlueprint } from '../src/starter-templates.mjs';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const app = '/ministry-hub';
const morning = '40000000-0000-4000-8000-000000000001';
const sam = '41000000-0000-4000-8000-000000000003';
const taylor = '41000000-0000-4000-8000-000000000004';
const jordan = '41000000-0000-4000-8000-000000000001';
const west = '42000000-0000-4000-8000-000000000003';

test('ministry starter schedules a service, fills the roster, and exposes a read-only adaptive assignment view', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, values) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { origin },
      body: new URLSearchParams(values), redirect: 'manual' });
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  assert.match(await get(studio), /Church Ministry Hub template/);
  assert.equal((await post(studio + '/template', { template: 'church-ministry', revision: 0 })).status, 303);
  const home = await get(app);
  assert.match(home, /data-typography="humanist" data-density="comfortable"[^>]+--sin-accent:#8b2c54/);
  assert.match(home, /Open slots<\/dt><dd>2<\/dd>/);
  assert.match(home, /Covered slots<\/dt><dd>3<\/dd>/);
  assert.match(home, /href="\/ministry-hub\/roster\?rota\.filter-volunteer=__unassigned"[^>]*aria-label="Open slots: 2 · Filter in Coordinator roster"/);
  assert.match(home, /data-tone="warning"><dt>Open slots<\/dt>/);
  assert.match(home, /data-tone="success"><dt>Covered slots<\/dt>/);

  const params = '?rota.filter-service=' + morning + '&rota.filter-volunteer=__unassigned';
  const roster = await get(app + '/roster' + params);
  assert.match(roster, /Greeter · west doors/);
  assert.doesNotMatch(roster, /Greeter · east doors|Welcome desk host/);
  const editPath = app + '/roster' + params + '&rota.record=' + west;
  const editor = await get(editPath);
  assert.match(editor, /Save record/);
  const [, revision] = editor.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/);
  const values = { _sintheto_revision: revision, role: 'Greeter · west doors', service: morning, arrival: '09:00',
    meeting: 'West lobby welcome desk', notes: 'Pick up the name tags.' };
  const duplicate = await post(app + '/rota/' + west, { ...values, volunteer: jordan });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.html, /A record already uses this combination/);
  const assignPath = app + '/rota/' + west + params;
  assert.ok((await get(editPath)).includes('action="' + assignPath.replaceAll('&', '&amp;') + '"'));
  const assigned = await post(assignPath, { ...values, volunteer: taylor });
  assert.equal(assigned.status, 303);
  assert.equal(assigned.location, app + '/roster' + params);
  assert.match(await get(app), /Open slots<\/dt><dd>1<\/dd>/);
  assert.match(await get(app), /Covered slots<\/dt><dd>4<\/dd>/);
  assert.doesNotMatch(await get(app + '/roster' + params), /Greeter · west doors/);

  const search = app + '/assignments?my-rota.filter-volunteer=' + taylor + '&my-rota.filter-service=' + morning;
  const assignments = await get(search);
  assert.match(assignments, /entity-mobile-cards/);
  assert.match(assignments, /Greeter · west doors/);
  assert.doesNotMatch(assignments, /Greeter · east doors|Save record/);
  const selected = await get(search + '&selection%3Aassignment=' + west);
  assert.match(selected, /09:00/);
  assert.match(selected, /West lobby welcome desk/);
  assert.match(selected, /Pick up the name tags/);
  assert.match(await get('/__sintheto/preview?device=phone'), /Phone app preview/);
  assert.equal((await post(app + '/my-rota/' + west, { ...values, volunteer: jordan })).status, 404);

  const plan = await get(app + '/plan');
  assert.match(plan, /type="date" name="date"/);
  assert.match(plan, /type="time" name="start"/);
  assert.equal((await post(app + '/add-service', { name: 'Invalid date', date: '2026-02-29', start: '09:30', location: 'Chapel' })).status, 422);
  assert.equal((await post(app + '/add-service', { name: 'Invalid hour', date: '2026-12-20', start: '24:30', location: 'Chapel' })).status, 422);
  assert.equal((await post(app + '/add-service', { name: 'Dec 20 · Sunday morning', date: '2026-12-20', start: '09:30', location: 'Main sanctuary' })).status, 303);
  assert.match(await get(app + '/plan'), /Dec 20 · Sunday morning/);
  const exported = await get(studio + '/export');
  assert.equal(JSON.parse(exported).entities.length, 3);
  assert.doesNotMatch(exported, /Jordan Lee|Taylor Quinn|Pick up the name tags/);
});

test('ministry starter copies an earlier service into a new week, catches duplicates, and revises assignments', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, values) => {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(values), redirect: 'manual'
    });
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };

  assert.equal((await post(studio + '/template', { template: 'church-ministry', revision: 0 })).status, 303);
  assert.match(await get(app), /href="\/ministry-hub\/plan">Plan next service/);
  const planPage = await get(app + '/plan');
  assert.match(planPage, /name="_sintheto_copy_from"/);
  assert.match(planPage, /name="_sintheto_copy_keep" value="yes"/);

  assert.equal((await post(app + '/add-service', {
    name: 'Bad source', date: '2026-12-20', start: '09:30', location: 'Main sanctuary', _sintheto_copy_from: 'missing'
  })).status, 422);
  assert.doesNotMatch(await get(app + '/plan'), /Bad source/);

  const copied = await post(app + '/add-service', {
    name: 'Dec 20 · Sunday morning', date: '2026-12-20', start: '09:30', location: 'Main sanctuary',
    _sintheto_copy_from: morning
  });
  assert.equal(copied.status, 303);
  const home = await get(app);
  assert.match(home, /Serving slots across all services<\/dt><dd>8<\/dd>/);
  assert.match(home, /Open slots<\/dt><dd>5<\/dd>/);
  assert.match(home, /Covered slots<\/dt><dd>3<\/dd>/);

  assert.equal((await post(app + '/add-service', {
    name: 'Duplicate morning', date: '2026-12-20', start: '09:30', location: 'Main sanctuary',
    _sintheto_copy_from: morning
  })).status, 409);
  assert.match(await get(app), /Serving slots across all services<\/dt><dd>8<\/dd>/);

  const rosterBase = await get(app + '/roster');
  const dec20 = rosterBase.match(/<option value="([^"]+)">Dec 20 · Sunday morning<\/option>/)[1];
  const openFilter = '?rota.filter-service=' + dec20 + '&rota.filter-volunteer=__unassigned';
  const openDec20 = await get(app + '/roster' + openFilter);
  assert.match(openDec20, /3 matching records/);
  assert.match(openDec20, /Greeter · east doors[\s\S]*09:00[\s\S]*East lobby welcome desk/);
  assert.match(openDec20, /Slides operator[\s\S]*08:45[\s\S]*Sanctuary media desk/);
  assert.match(openDec20, /Greeter · west doors[\s\S]*09:00[\s\S]*West lobby welcome desk/);

  const slotIdFor = (html, role) => html.match(new RegExp('<td>' + role + '</td>[\\s\\S]*?href="[^"]*rota\\.record=([0-9a-f-]+)'))[1];
  const eastId = slotIdFor(openDec20, 'Greeter · east doors');
  const westId = slotIdFor(openDec20, 'Greeter · west doors');

  const editSlot = async (id, filterQuery) => {
    const html = await get(app + '/roster' + filterQuery + '&rota.record=' + id);
    const [, revision] = html.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/);
    const action = html.match(/<section class="entity-detail">[\s\S]*?action="([^"]+)"/)[1].replaceAll('&amp;', '&');
    const role = html.match(/name="role"[^>]*value="([^"]+)"/)[1];
    const arrival = html.match(/name="arrival"[^>]*value="([^"]+)"/)[1];
    const meeting = html.match(/name="meeting"[^>]*value="([^"]+)"/)[1];
    const notes = html.match(/name="notes"[^>]*value="([^"]*)"/)?.[1] ?? '';
    return { revision, action, fields: { _sintheto_revision: revision, role, service: dec20, arrival, meeting, notes } };
  };

  const eastEdit = await editSlot(eastId, openFilter);
  assert.equal((await post(eastEdit.action, { ...eastEdit.fields, volunteer: jordan })).status, 303);

  const westEdit = await editSlot(westId, openFilter);
  const dupVolunteer = await post(westEdit.action, { ...westEdit.fields, volunteer: jordan });
  assert.equal(dupVolunteer.status, 409);
  assert.match(dupVolunteer.html, /A record already uses this combination: Service and Volunteer/);
  assert.equal((await post(westEdit.action, { ...westEdit.fields, volunteer: taylor })).status, 303);

  const serviceFilter = '?rota.filter-service=' + dec20;
  const reviseEast = await editSlot(eastId, serviceFilter);
  assert.equal((await post(app + '/rota/' + eastId + serviceFilter, { ...eastEdit.fields, volunteer: sam })).status, 409);
  assert.equal((await post(reviseEast.action, { ...reviseEast.fields, volunteer: sam })).status, 303);

  const phoneSearch = app + '/assignments?my-rota.filter-volunteer=' + taylor + '&my-rota.filter-service=' + dec20;
  const phoneView = await get(phoneSearch);
  assert.match(phoneView, /entity-mobile-cards/);
  assert.match(phoneView, /Greeter · west doors/);
  assert.doesNotMatch(phoneView, /Save record|Greeter · east doors/);
  const phoneDetail = await get(phoneSearch + '&selection%3Aassignment=' + westId);
  assert.match(phoneDetail, /09:00[\s\S]*West lobby welcome desk/);

  const kept = await post(app + '/add-service', {
    name: 'Dec 27 · Sunday morning', date: '2026-12-27', start: '09:30', location: 'Main sanctuary',
    _sintheto_copy_from: morning, _sintheto_copy_keep: 'yes'
  });
  assert.equal(kept.status, 303);
  const afterKeep = await get(app);
  assert.match(afterKeep, /Serving slots across all services<\/dt><dd>11<\/dd>/);
  assert.match(afterKeep, /Open slots<\/dt><dd>4<\/dd>/);
  assert.match(afterKeep, /Covered slots<\/dt><dd>7<\/dd>/);
});

test('copyChildren validation rejects invalid target entities, references, and omitted fields', async () => {
  const registry = createBuiltinRegistry();
  const base = await loadStarterBlueprint('church-ministry');
  validate(base, registry);

  const form = app => app.pages.find(page => page.id === 'plan').blocks[0];
  for (const [mutate, message] of [
    [app => { form(app).copyChildren.entity = 'services'; }, /different declared entity/],
    [app => { form(app).copyChildren.entity = 'missing'; }, /different declared entity/],
    [app => { form(app).copyChildren.referenceField = 'volunteer'; }, /referenceField must reference this form entity/],
    [app => { form(app).copyChildren.omitFields = ['service']; }, /omitFields must name optional or defaulted child fields/],
    [app => { form(app).copyChildren.omitFields = ['role']; }, /omitFields must name optional or defaulted child fields/],
    [app => { delete form(app).copyChildren.omitFields; }, /optionalKeepLabel requires omitFields/]
  ]) {
    const draft = structuredClone(base);
    mutate(draft);
    assert.throws(() => validate(draft, registry), message);
  }
});
