import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { projectEntityValues, totalCalculatedRows } from '../src/entity-calculation.mjs';
import { applyEntityCsv, exportEntityCsv, previewEntityCsv } from '../src/entity-csv.mjs';
import { entityRevision } from '../src/entity-operations.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { assessReleaseData } from '../src/release-data.mjs';
import { createAppServer } from '../src/server.mjs';

const registry = createBuiltinRegistry();
const number = (id, label, extra = {}) => ({ id, label, type: 'number', ...extra });
const formula = (op = 'multiply', fields = ['cartons', 'units']) => ({ op, fields });
const calculated = number('total', 'Total units', { calculation: formula() });
const definition = (field = calculated) => ({
  version: 1, id: 'shipping-fixture', title: 'Fictional Dispatch',
  entities: [{ id: 'lines', label: 'Shipment lines', fields: [
    { id: 'name', label: 'Name', type: 'text', required: true },
    number('cartons', 'Cartons'), number('units', 'Units per carton', { default: 8 }), field
  ] }],
  pages: [{ id: 'home', title: 'Shipments', selections: [{ id: 'line', entity: 'lines' }], blocks: [
    { type: 'entity-form', id: 'add-line', heading: 'Add shipment', entity: 'lines' },
    { type: 'entity-list', id: 'browse', heading: 'Browse shipments', entity: 'lines', columns: ['name', 'total'],
      search: ['name'], sort: ['total'], calculatedTotals: ['total'], pageSize: 1, editable: true },
    { type: 'browse-detail', id: 'selected-list', entity: 'lines', selection: 'line',
      list: { heading: 'Choose a line', columns: ['name', 'total'], calculatedTotals: ['total'] },
      detail: { heading: 'Selected shipment', fields: ['total'] } },
    { type: 'operations-overview', eyebrow: 'Dispatch status', heading: 'Shipments in the queue',
      body: 'Track line readiness.', links: [{ page: 'home', label: 'Shipments' }], entitySource: 'lines',
      metrics: [{ label: 'Calculated lines', where: { field: 'total', presence: 'present' } }] }
  ] }]
});

test('calculated numbers validate their scope and do not turn missing or nonfinite values into zero', () => {
  const invalid = [
    [{ ...calculated, required: false }, /without required or default/],
    [{ ...calculated, default: 0 }, /without required or default/],
    [{ ...calculated, type: 'text' }, /requires a number field/],
    [{ ...calculated, calculation: formula('eval') }, /use add, subtract/],
    [{ ...calculated, calculation: formula('multiply', ['cartons', 'total']) }, /two stored number/],
    [{ ...calculated, calculation: formula('divide', ['cartons', 'name']) }, /two stored number/]
  ];
  for (const [field, error] of invalid) assert.throws(() => validate(definition(field), registry), error);
  const unique = definition();
  unique.entities[0].unique = [['total']];
  assert.throws(() => validate(unique, registry), /unique keys cannot/);
  const invalidTotal = definition();
  invalidTotal.pages[0].blocks[1].calculatedTotals = ['name'];
  assert.throws(() => validate(invalidTotal, registry), /displayed calculated column/);

  const divide = projectEntityValues(definition({ ...calculated, calculation: formula('divide') }).entities[0]);
  assert.equal(divide({ cartons: 4, units: 2 }).total, 2);
  assert.equal(divide({ cartons: -0, units: 2 }).total, 0);
  assert.equal(divide({ cartons: 5, units: 0, total: 123 }).total, undefined);
  assert.equal(divide({ cartons: 4 }).total, undefined);
  assert.equal(divide({ cartons: '4', units: 2 }).total, undefined);
  const project = op => projectEntityValues(definition({ ...calculated, calculation: formula(op) }).entities[0]);
  assert.equal(project('add')({ cartons: 0.1, units: 0.2 }).total, 0.30000000000000004);
  assert.equal(project('subtract')({ cartons: 4, units: 9 }).total, -5);
  assert.equal(project('multiply')({ cartons: Number.MAX_VALUE, units: 2 }).total, undefined);
  assert.equal(totalCalculatedRows([{ values: { total: 1e308 } }, { values: { total: 1e308 } }], calculated).status, 'unavailable');
});

test('HTTP forms, browsable details, filtered totals and CSV round trips use the same virtual value', async t => {
  let app = validate(definition(), registry);
  const storage = createMemoryStorage();
  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[app.id, app]]) }) });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const root = origin + '/' + app.id;
  const get = async (query = '') => {
    const response = await fetch(root + query);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = (path, body) => fetch(root + '/' + path, { method: 'POST', headers: { origin },
    redirect: 'manual', body: new URLSearchParams(body) });
  const read = () => storage.read('entity', app.id, 'lines');
  for (const data of [{ name: 'East cartons', cartons: '2' }, { name: 'East zero', cartons: '0' },
    { name: 'East pending' }, { name: 'West cartons', cartons: '50', units: '10' }]) {
    assert.equal((await post('add-line', data)).status, 303);
  }
  const rejected = await post('add-line', { name: 'Forged', cartons: '3', total: '999' });
  assert.equal(rejected.status, 422);
  assert.match(await rejected.text(), /is calculated and cannot be entered/);
  assert.equal(read().length, 4);
  assert.ok(read().every(row => !Object.hasOwn(row.values, 'total')));
  const list = await get('?browse.sort=total&browse.q=East');
  assert.match(list, /Total units total<\/dt><dd>16 \(2 of 3 records\)/);
  assert.match(list, /<td>East zero<\/td><td>0<\/td>/);
  assert.match(list, /Calculated lines<\/dt><dd>3<\/dd>/);
  assert.doesNotMatch(list, /name="total"/);
  assert.match(await get('?browse.q=East%20pending'), /Total units total<\/dt><dd>No calculated values/);
  const first = read()[0], selected = '?selection%3Aline=' + first.id;
  assert.match(await get(selected), /<dt>Total units<\/dt><dd>16<\/dd>/);
  const forgedEdit = await post('browse/' + first.id, { name: first.values.name, cartons: '3',
    _sintheto_revision: entityRevision(first), total: '' });
  assert.equal(forgedEdit.status, 422);
  assert.equal((await post('browse/' + first.id, { name: first.values.name, cartons: '3',
    _sintheto_revision: entityRevision(first) })).status, 303);
  assert.match(await get(selected), /<dt>Total units<\/dt><dd>24<\/dd>/);

  const { csv } = exportEntityCsv({ app, entityId: 'lines', storage });
  assert.ok(csv.startsWith('"name","cartons","units"\r\n'));
  const destination = createMemoryStorage();
  const options = { app, entityId: 'lines', scope: 'test-memory', storage: destination, csv };
  assert.throws(() => previewEntityCsv({ ...options, csv: 'name,total\nForbidden,900\n' }), /cannot include calculated/);
  const report = previewEntityCsv(options);
  assert.equal(applyEntityCsv({ ...options, expectedDigest: report.digest }).imported, 4);
  const imported = destination.read('entity', app.id, 'lines');
  assert.deepEqual(imported.map(row => row.values), read().map(row => row.values));
  assert.equal(projectEntityValues(app.entities[0])(imported[0].values).total, 24);

  const before = read();
  app = validate(definition({ ...calculated, calculation: formula('add') }), registry);
  assert.match(await get(selected), /<dt>Total units<\/dt><dd>11<\/dd>/);
  assert.deepEqual(read(), before);
  storage.save('entity', app.id, 'lines', before.map((row, index) => index === 2 ?
    { ...row, values: { ...row.values, total: 99 } } : row));
  const preflight = assessReleaseData({ after: new Map([[app.id, app]]), registry, storage });
  assert.equal(preflight.examples[0].code, 'stored-calculated-value');
  assert.match(await get('?selection%3Aline=' + before[2].id), /<dt>Total units<\/dt><dd><\/dd>/);
});
