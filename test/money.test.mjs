import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { applyEntityCsv, exportEntityCsv, planEntityCsv, previewEntityCsv } from '../src/entity-csv.mjs';
import { parseMoneyInput } from '../src/money.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { assessReleaseData } from '../src/release-data.mjs';
import { createAppServer } from '../src/server.mjs';

const cost = { id: 'price', label: 'Price', type: 'money', currency: 'USD', scale: 2 };
const definition = (field = cost, listChanges = {}) => ({
  version: 1, id: 'price-fixture', title: 'Fictional Invoice Items',
  entities: [{ id: 'lines', label: 'Items', fields: [{ id: 'name', label: 'Name', type: 'text', required: true }, field] }],
  blocks: [
    { type: 'entity-form', id: 'add-item', heading: 'Add item', entity: 'lines' },
    { type: 'entity-list', id: 'browse', heading: 'Browse items', entity: 'lines', columns: ['name', 'price'],
      search: ['name'], sort: ['price'], moneyTotals: ['price'], pageSize: 1, ...listChanges }
  ]
});
const registry = createBuiltinRegistry();

test('money input and defaults are exact and reject silent rounding', () => {
  assert.equal(parseMoneyInput('19.9', cost), '19.90');
  assert.equal(parseMoneyInput('-0.00', cost), '0.00');
  assert.equal(parseMoneyInput('9007199254740999.01', cost), '9007199254740999.01');
  assert.equal(parseMoneyInput('10', { ...cost, currency: 'JPY', scale: 0 }), '10');
  for (const value of ['1.005', 'Infinity', '1e3', '1,000', '19.99\n', '1234567890123456789.00']) {
    assert.equal(parseMoneyInput(value, cost), null);
  }
  assert.throws(() => validate(definition({ ...cost, currency: 'usd' }), registry), /three-letter currency/);
  assert.throws(() => validate(definition({ ...cost, scale: 5 }), registry), /integer scale/);
  assert.throws(() => validate(definition({ ...cost, default: 0 }), registry), /invalid default/);
  assert.throws(() => validate(definition({ ...cost, default: '0.0' }), registry), /invalid default/);
  assert.doesNotThrow(() => validate(definition({ ...cost, default: '0.00' }), registry));
  assert.throws(() => validate(definition(cost, { moneyTotals: ['name'] }), registry), /displayed money column/);
});

test('runtime forms, sorted filtered totals, CSV round trip and release validation share exact money', async t => {
  const app = validate(definition(), registry), storage = createMemoryStorage();
  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[app.id, app]]) }) });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const page = origin + '/' + app.id, read = () => storage.read('entity', app.id, 'lines');
  const submit = (name, price) => fetch(page + '/add-item', {
    method: 'POST', headers: { origin }, redirect: 'manual', body: new URLSearchParams({ name, price })
  });
  for (const [name, price] of [['Order A', '10.0'], ['Order B', '2.99'], ['Refund', '-3.25'], ['Estimate', '']]) {
    assert.equal((await submit(name, price)).status, 303);
  }
  assert.equal((await submit('Bad', '3.255')).status, 422);
  assert.deepEqual(read().map(r => r.values.price), ['10.00', '2.99', '-3.25', undefined]);
  const sorted = await (await fetch(page + '?browse.sort=price&browse.q=Order')).text();
  assert.match(sorted, /Price \(USD\).*inputmode="decimal"/);
  assert.match(sorted, /Totals across all matching records.*Price total<\/dt><dd>USD 12\.99/);
  assert.match(sorted, /<td>Order B<\/td><td>USD 2\.99<\/td>/);
  assert.doesNotMatch(sorted, /<td>Order A<\/td>/);
  const unpriced = await (await fetch(page + '?browse.q=Estimate')).text();
  assert.match(unpriced, /Price total<\/dt><dd>No amounts/);
  const grand = await (await fetch(page)).text();
  assert.match(grand, /Price total<\/dt><dd>USD 9\.74/);

  const { csv, rows } = exportEntityCsv({ app, entityId: 'lines', storage });
  assert.equal(rows, 4);
  assert.match(csv, /"Order B","USD 2\.99"/);
  assert.match(csv, /"Refund","USD -3\.25"/);
  const destination = createMemoryStorage();
  const options = { app, entityId: 'lines', storage: destination, scope: 'test-store' };
  const report = previewEntityCsv({ ...options, csv });
  assert.equal(report.rejected, 0);
  const applied = applyEntityCsv({ ...options, csv, expectedDigest: report.digest });
  assert.equal(applied.imported, 4);
  assert.deepEqual(destination.read('entity', app.id, 'lines').map(r => r.values), read().map(r => r.values));
  const bad = planEntityCsv({ ...options, csv: 'name,price\nA,EUR 1.00\nB,1.00\nC,USD 1.001\n' }).report;
  assert.deepEqual(bad.examples.map(e => e.code), ['money-currency', 'money-currency', 'invalid-value']);

  const eur = validate(definition({ ...cost, currency: 'EUR' }), registry);
  const preflight = assessReleaseData({ before: new Map([[app.id, app]]), after: new Map([[app.id, eur]]), registry, storage });
  assert.equal(preflight.issues, 3);
  assert.ok(preflight.examples.every(e => e.code === 'money-definition-changed'));
  storage.save('entity', app.id, 'lines', read().map((r,i) => i ? r : { ...r, values: { ...r.values, price: 10 } }));
  const invalid = assessReleaseData({ after: new Map([[app.id, app]]), registry, storage });
  assert.equal(invalid.examples[0].code, 'invalid-field-value');
  assert.match(await (await fetch(page)).text(), /Price total<\/dt><dd>Total unavailable/);
});
