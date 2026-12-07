import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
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
  assert.match(home, /data-typography="humanist" data-density="comfortable"[^>]+--sin-accent:#8b2c54/);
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
  const exported = await get(studio + '/export');
  assert.equal(JSON.parse(exported).entities.length, 3);
  assert.doesNotMatch(exported, /Jordan Lee|Taylor Quinn|Pick up the name tags/);
});
