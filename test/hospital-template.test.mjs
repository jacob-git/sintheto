import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from '../src/server.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { createStudioServer } from '../src/studio.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { validate } from '../src/definition.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';

const studio = '/__sintheto/studio';
const app = '/hospital-facilities';
const asset = '50000000-0000-4000-8000-000000000001';
const board = app + '/equipment?availability-board.q=TC-104';

test('hospital facilities ties one active repair to asset availability and requires explicit return review', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = async (path, fields) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { origin },
      body: new URLSearchParams(fields), redirect: 'manual' });
    return { status: response.status, html: await response.text() };
  };

  assert.match(await get(studio), /Hospital Facilities Desk template/);
  assert.equal((await post(studio + '/template', { template: 'hospital-facilities', revision: 0 })).status, 303);
  const overviewHtml = await get(app);
  assert.match(overviewHtml, /Open repair orders<\/dt><dd>2<\/dd>/);
  assert.match(overviewHtml, /href="\/hospital-facilities\/equipment\?availability-board\.availability=held"[^>]*aria-label="Open repair orders: 2 · Filter in Equipment availability"/);
  assert.match(overviewHtml, /href="\/hospital-facilities\/queue\?repairs\.state=release-review"[^>]*aria-label="Awaiting release review: 1 · Filter in Repair queue"/);
  assert.match(overviewHtml, /data-tone="warning"><dt>Awaiting release review<\/dt>/);
  assert.match(await get(app + '/queue?repairs.state=release-review'), /1 matching request/);
  assert.match(await get(app + '/equipment?availability-board.availability=held'), /2 matching records/);
  assert.match(await get(app + '/queue'), /<select id="field-repairs\.asset" name="asset" required>/);
  assert.match(await get(board), /TC-104[\s\S]*<td>Available<\/td>/);
  assert.match(await get(board), /entity-mobile-cards/);
  assert.doesNotMatch(await get(board + '&availability-board.availability=held'), /<td>Transport chair · TC-104<\/td>/);
  const report = { text: 'TC-104: Loose push handle', asset, unit: 'North Pavilion', priority: 'Routine' };
  assert.equal((await post(app + '/repairs', { ...report, asset: 'not-in-the-register' })).status, 422);
  assert.equal((await post(app + '/repairs', report)).status, 303);
  const dupe = await post(app + '/repairs', { ...report, text: 'Duplicate work order' });
  assert.equal(dupe.status, 409);
  assert.match(dupe.html, /already has an active work item/);
  assert.match(await get(app), /Open repair orders<\/dt><dd>3<\/dd>/);
  const held = await get(board + '&availability-board.availability=held');
  assert.match(held, /<td>On hold<\/td>/);
  assert.match(held, /<dt>Availability<\/dt><dd>On hold<\/dd>/);
  assert.match(await get(board + '&availability-board.record=' + asset), /<dt>Availability<\/dt><dd>On hold<\/dd>/);
  assert.match(await get(board + '&availability-board.availability=ready'), /No records match/);
  const history = await get(app + '/history');
  const item = history.match(/href="(\/hospital-facilities\/work-order\/[0-9a-f-]{36})">TC-104: Loose push handle/)[1];
  const action = app + '/repairs/' + item.split('/').at(-1);
  const details = await get(item);
  assert.match(details, /Status: Reported/);
  assert.match(details, /<dt>Equipment<\/dt><dd>Transport chair · TC-104<\/dd>/);
  assert.equal((await post(action, { current: 'reported', next: 'released', approved: 'yes' })).status, 409);
  const decide = async fields => post(action, workflowFields(await get(app + '/queue'), action, fields));
  for (const [current, next] of [['reported', 'triaged'], ['triaged', 'in-repair'], ['in-repair', 'release-review']]) {
    assert.equal((await decide({ current, next })).status, 303);
    assert.match(await get(board), /<td>On hold<\/td>/);
  }
  assert.equal((await decide({ current: 'release-review', next: 'released' })).status, 422);
  assert.match(await get(board), /<td>On hold<\/td>/);
  assert.equal((await decide({ current: 'release-review', next: 'released', approved: 'yes' })).status, 303);
  assert.match(await get(board + '&availability-board.availability=ready'), /<td>Available<\/td>/);
  assert.match(await get(item), /Status: Returned to service/);
  const overviewAfter = await get(app);
  assert.match(overviewAfter, /Open repair orders<\/dt><dd>2<\/dd>/);
  assert.match(overviewAfter, /Returns recorded<\/dt><dd>2<\/dd>/);
  assert.match(overviewAfter, /href="\/hospital-facilities\/queue\?repairs\.state=released"[^>]*aria-label="Returns recorded: 2 · Filter in Repair queue"/);
  assert.match(overviewAfter, /data-tone="success"><dt>Returns recorded<\/dt>/);
  assert.equal((await post(app + '/repairs', { ...report, text: 'TC-104: A new fault on a later shift' })).status, 303);

  const exported = await get(studio + '/export');
  assert.equal(JSON.parse(exported).id, 'hospital-facilities');
  assert.doesNotMatch(exported, /Loose push handle|TC-108/);
});

test('availability must point to an exclusive workflow on the same registered entity', async () => {
  const registry = createBuiltinRegistry();
  const draft = (await loadStarter('hospital-facilities')).definition;
  const source = draft.pages.find(page => page.id === 'queue').blocks.find(block => block.type === 'workflow');
  const board = draft.pages.find(page => page.id === 'equipment').blocks.find(block => block.type === 'entity-list');
  board.availability.source = 'wrong';
  assert.throws(() => validate(draft, registry), /availability requires a workflow/);
  board.availability.source = source.id;
  source.referenceFields[0].target = 'unknown';
  assert.throws(() => validate(draft, registry), /same entity|declared entity/);
});

test('metric drill-down targets must reference a regular non-record page', async () => {
  const registry = createBuiltinRegistry();
  const draft = (await loadStarter('hospital-facilities')).definition;
  draft.pages[0].blocks[0].metrics[0].page = 'work-order';
  assert.throws(() => validate(draft, registry), /metric link requires a regular app page/);
  draft.pages[0].blocks[0].metrics[0].page = 'missing-page';
  assert.throws(() => validate(draft, registry), /metric link requires a regular app page/);
});

test('Facilities keeps an orphaned work order visible and refuses release until its equipment record exists', async t => {
  const { definition, fixtures } = await loadStarter('hospital-facilities');
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-equipment-reference-'));
  const storage = createFileStorage(directory);
  const getDefinitions = () => ({ apps: new Map([[definition.id, definition]]) });
  const server = createAppServer({ getDefinitions, storage });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  for (const { scope, collection, rows } of fixtures) storage.save(scope, definition.id, collection, rows);
  const equipment = storage.read('entity', definition.id, 'equipment');
  const workOrders = storage.read('workflow', definition.id, 'repairs');
  const item = workOrders.find(row => row.state === 'release-review');
  const withoutItem = equipment.filter(row => row.id !== item.values.asset);
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const path = app + '/repairs/' + item.id;
  const decision = workflowFields(await get(app + '/queue'), path, {
    current: 'release-review', next: 'released', approved: 'yes'
  });
  const submit = () => fetch(origin + path, { method: 'POST', headers: { origin },
    body: new URLSearchParams(decision), redirect: 'manual' });
  // Simulate an incomplete restore while retaining the workflow's original link and revision.
  storage.save('entity', definition.id, 'equipment', withoutItem);
  for (const view of ['/queue', '/history', '/work-order/' + item.id]) {
    const html = await get(app + view);
    assert.match(html, /LC-042: Worn caster/);
    assert.match(html, /Unavailable record/);
  }
  const refused = await submit();
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /The linked equipment is unavailable/);
  assert.deepEqual(storage.read('workflow', definition.id, 'repairs'), workOrders);

  storage.save('entity', definition.id, 'equipment', equipment);
  const accepted = await submit();
  assert.equal(accepted.status, 303);
  await accepted.text();
  const history = await get(app + '/work-order/' + item.id);
  assert.match(history, /Status: Returned to service/);
  assert.match(history, /Linen cart · LC-042/);
});
