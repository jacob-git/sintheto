import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';

function fixture() {
  return {
    version: 1, id: 'equipment-test', title: 'Equipment fixture',
    entities: [{ id: 'inventory', label: 'Inventory',
      fields: [{ id: 'name', label: 'Name', type: 'text' }] }],
    blocks: [{
      type: 'workflow', id: 'repairs', heading: 'Repairs', fieldLabel: 'Fault',
      initial: 'reported',
      states: [
        { id: 'reported', label: 'Reported' },
        { id: 'watch', label: 'Watch', next: ['done'] },
        { id: 'done', label: 'Done' }
      ],
      referenceFields: [{ id: 'asset', label: 'Asset', target: 'inventory' }],
      numberFields: [{ id: 'priority', label: 'Priority' }],
      events: {
        created: [{
          type: 'if', when: { op: 'reference-is', field: 'asset', value: 'priority-id' },
          then: [{ type: 'set-state', state: 'watch' }]
        }],
        transitioned: [{
          type: 'require', when: { op: 'reference-present', field: 'asset' },
          message: 'Restore the linked equipment record.'
        }]
      },
      durable: { timers: [{ state: 'watch', next: 'done', delayMs: 100 }] }
    }]
  };
}

test('workflow reference rules require a declared link and exact IDs rather than labels', () => {
  const registry = createBuiltinRegistry();
  assert.doesNotThrow(() => validate(fixture(), registry));
  const invalid = [
    [{ op: 'reference-present', field: 'priority' }, /declared workflow reference field/],
    [{ op: 'reference-present', field: 'asset', value: 'extra' }, /unknown key value/],
    [{ op: 'reference-is', field: 'asset', value: ' padded ' }, /surrounding whitespace/],
    [{ op: 'reference-is', field: 'asset', value: 123 }, /non-empty string/],
    [{ op: 'reference-is', field: 'asset', value: 'x'.repeat(513) }, /up to 512/]
  ];
  const protectedApp = fixture();
  protectedApp.access = { readRoles: ['staff'], writeRoles: ['staff'] };
  const workflow = protectedApp.blocks[0];
  workflow.access = { submitRoles: ['staff'], reviewRoles: ['staff'] };
  delete workflow.durable;
  assert.throws(() => validate(protectedApp, registry), /do not support automatic state changes/);
  delete workflow.events.created;
  assert.doesNotThrow(() => validate(protectedApp, registry));

  for (const [when, error] of invalid) {
    const app = fixture();
    app.blocks[0].events.created[0].when = when;
    assert.throws(() => validate(app, registry), error);
  }
});

test('exact reference routing and timer guards use the live target collection', async t => {
  const app = fixture();
  const inventory = [
    { id: 'priority-id', values: { name: 'Two items can share a name' } },
    { id: 'ordinary-id', values: { name: 'Two items can share a name' } }
  ];
  let linked = inventory;
  let workOrders = [];
  let now = 0;
  const storage = {
    read(scope, appId, collection) {
      assert.equal(appId, app.id);
      if (scope === 'entity') {
        assert.equal(collection, 'inventory');
        return linked;
      }
      return structuredClone(workOrders);
    },
    save(_scope, _app, _collection, rows) { workOrders = structuredClone(rows); }
  };
  const server = createAppServer({ storage, getDefinitions: () => ({ apps: new Map([[app.id, app]]) }),
    workflow: { now: () => now, pollMs: 10 } });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const submit = async (text, asset) => {
    const fields = { text, ...(asset === undefined ? {} : { asset }) };
    const response = await fetch(origin + '/' + app.id + '/repairs', { method: 'POST', headers: { origin },
      body: new URLSearchParams(fields), redirect: 'manual' });
    await response.text();
    return response.status;
  };
  assert.equal(await submit('Ordinary fixture', 'ordinary-id'), 303);
  assert.equal(await submit('No equipment supplied'), 303);
  assert.equal(await submit('Fake record', 'not-an-id'), 422);
  assert.equal(await submit('Still registered', 'priority-id'), 303);
  assert.deepEqual(workOrders.map(row => row.state), ['reported', 'reported', 'watch']);
  now = 100;
  for (let i = 0; i < 100 && workOrders[2].state !== 'done'; i++) await wait(10);
  assert.equal(workOrders[2].state, 'done');

  assert.equal(await submit('Record removed before timer', 'priority-id'), 303);
  assert.equal(workOrders[3].state, 'watch');
  linked = inventory.filter(row => row.id !== 'priority-id');
  now = 200;
  for (let i = 0; i < 100 && workOrders[3].run.timer.status !== 'blocked'; i++) await wait(10);
  assert.equal(workOrders[3].run.timer.status, 'blocked');
  assert.equal(workOrders[3].state, 'watch');
  assert.equal(workOrders[3].values.asset, 'priority-id');
});
