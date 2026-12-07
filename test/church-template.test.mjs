import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createEntityOperations } from '../src/entity-operations.mjs';
import { activeEntityRows, entityCollection } from '../src/entities.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const app = '/ministry-hub';
const morning = '40000000-0000-4000-8000-000000000001';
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
  assert.match(home, /Open slots<\/dt><dd>2<\/dd>/);
  assert.match(home, /Covered slots<\/dt><dd>3<\/dd>/);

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
  assert.equal((await post(app + '/add-service', { name: 'Duplicate morning service', date: '2026-12-20', start: '09:30', location: 'Annex' })).status, 409);
  const copyHtml = await get(app + '/plan');
  assert.match(copyHtml, /Dec 13 · Sunday morning \(3\)/);
  const [, next] = copyHtml.match(/<option value="([a-f0-9-]{36})">Dec 20 · Sunday morning<\/option>/);
  const copy = await post(app + '/copy-roster', { from: morning, to: next });
  assert.equal(copy.status, 303);
  assert.equal(copy.location, app + '/plan#copy-roster');
  const replay = await post(app + '/copy-roster', { from: morning, to: next });
  assert.equal(replay.status, 409);
  assert.match(replay.html, /No records were copied/);
  assert.equal((await post(app + '/copy-roster', { from: morning, to: morning })).status, 422);
  const nextGaps = app + '/roster?rota.filter-service=' + next + '&rota.filter-volunteer=__unassigned';
  const copied = await get(nextGaps);
  assert.match(copied, /3 matching records/);
  assert.match(copied, /Greeter · east doors|West lobby welcome desk/);
  assert.match(copied, /<td>Dec 20 · Sunday morning<\/td><td>Unassigned<\/td><td>09:00<\/td>/);
  assert.doesNotMatch(copied, /Pick up the name tags/);
  const copiedLink = copied.match(/href="([^"]+rota\.record=([a-f0-9-]{36}))"[^>]+aria-label="View record Greeter · east doors"/);
  assert.ok(copiedLink);
  const [, editHref, newSlot] = copiedLink;
  const selectedCopy = await get(editHref.replaceAll('&amp;', '&'));
  assert.doesNotMatch(selectedCopy, /Pick up the welcome cards before doors open/);
  const [, revisionCopy] = selectedCopy.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/);
  assert.equal((await post(app + '/rota/' + newSlot, { _sintheto_revision: revisionCopy, role: 'Greeter · east doors',
    service: next, volunteer: jordan, arrival: '08:55', meeting: 'East lobby welcome desk' })).status, 303);
  assert.match(await get(nextGaps), /2 matching records/);
  const assignmentPath = app + '/assignments?my-rota.filter-service=' + next + '&my-rota.filter-volunteer=' + jordan;
  const nextAssignment = await get(assignmentPath + '&selection%3Aassignment=' + newSlot);
  assert.match(nextAssignment, /08:55/);
  assert.match(nextAssignment, /East lobby welcome desk/);
  assert.match(nextAssignment, /entity-mobile-cards/);
  assert.match(await get(app + '/roster?rota.filter-service=' + morning), /3 matching records/);
  const exported = await get(studio + '/export');
  assert.equal(JSON.parse(exported).entities.length, 3);
  assert.doesNotMatch(exported, /Jordan Lee|Taylor Quinn|Pick up the name tags/);
});

test('copy batches validate the blueprint, do not partially write, and reserve archived destinations', async () => {
  const { definition, fixtures } = await loadStarter('church-ministry');
  const registry = createBuiltinRegistry();
  const app = validate(definition, registry);
  const block = app.pages.find(page => page.id === 'plan').blocks.find(block => block.type === 'entity-copy');
  const storage = createMemoryStorage();
  for (const fixture of fixtures) storage.save(fixture.scope, app.id, fixture.collection, fixture.rows);
  const existing = storage.read('entity', app.id, 'slots');
  const to = '40000000-0000-4000-8000-000000000003';
  storage.save('entity', app.id, 'services', [...storage.read('entity', app.id, 'services'), { id: to, values: { name: 'Future service' } }]);
  const ops = createEntityOperations({ entities: entityCollection(app), readEntity: id => activeEntityRows(storage.read('entity', app.id, id)),
    readAllEntityRows: id => storage.read('entity', app.id, id), saveEntity: (id, rows) => storage.save('entity', app.id, id, rows) });
  const copy = () => ops.copyRelated(block.entity, block.groupBy, morning, to, block.copyFields);
  const corrupt = existing.map((row, index) => index === 1 ? { ...row, values: { ...row.values, arrival: 'wrong' } } : row);
  storage.save('entity', app.id, 'slots', corrupt);
  assert.equal(copy().status, 422);
  assert.deepEqual(storage.read('entity', app.id, 'slots'), corrupt);
  const archived = { ...existing[0], id: '42000000-0000-4000-8000-000000000099',
    archivedAt: '2026-12-07T12:00:00.000Z', values: { ...existing[0].values, service: to } };
  storage.save('entity', app.id, 'slots', [...existing, archived]);
  assert.equal(copy().status, 409);
  assert.deepEqual(storage.read('entity', app.id, 'slots'), [...existing, archived]);
  block.copyFields.push('volunteer');
  assert.throws(() => validate(definition, registry), /not references or calculations/);
  block.copyFields = ['role', 'arrival'];
  assert.throws(() => validate(definition, registry), /include the required field meeting/);
});
