import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { assessReleaseData } from '../src/release-data.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { loadStarter } from '../src/starter-templates.mjs';
import { createStudioServer } from '../src/studio.mjs';

const app = '/asset-register';
const studio = '/__sintheto/studio';
const printer = '31000000-0000-4000-8000-000000000003';
const bench = '31000000-0000-4000-8000-000000000004';
const selected = id => app + '?selection%3Aasset=' + id;
const registry = createBuiltinRegistry();

test('Asset Register tracks report, repair, verification, and return to dispatch from one blueprint', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function get(path) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    return response.text();
  }
  async function post(path, fields) {
    const response = await fetch(origin + path, { method: 'POST', headers: { origin },
      body: new URLSearchParams(fields), redirect: 'manual' });
    return { status: response.status, html: await response.text(), location: response.headers.get('location') };
  }

  assert.equal((await post(studio + '/template', { template: 'asset-register', revision: 0 })).status, 303);
  const board = await get(app + '?equipment.q=PRN-119');
  assert.match(board, /<td>Thermal label printer<\/td><td>PRN-119<\/td><td>North Distribution Hub<\/td><td>Available<\/td>/);
  assert.match(board, /entity-mobile-cards/);
  assert.match(board, /entity-controls-compact/);
  assert.match(await get(selected(printer)), /<dt>Responsible team<\/dt><dd>Dispatch<\/dd>/);
  assert.match(board, /--sin-accent:#3d6029/);
  assert.match(await get(selected(bench)), /<dt>Dispatch status<\/dt><dd>Dispatch disabled<\/dd>/);
  assert.match(await get(app + '/report'), /<option value="[^"]+">PRN-119<\/option>/);
  const report = { text: 'Printer feed jams', asset: printer, priority: 'Urgent' };
  assert.equal((await post(app + '/repairs', { ...report, asset: 'unknown' })).status, 422);
  const open = await post(app + '/repairs', report);
  assert.equal(open.status, 303);
  assert.match(open.location, /^\/asset-register\/work-order\/[a-f0-9-]{36}#main-content$/);
  const track = open.location.split('#')[0];
  const duplicate = await post(app + '/repairs', { ...report, text: 'Second open request' });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.html, /already has an active work item/);
  assert.match(await get(app + '?equipment.q=PRN-119&equipment.availability=held'), /<td>On repair hold<\/td>/);
  assert.match(await get(selected(printer)), /<dt>Dispatch status<\/dt><dd>On repair hold<\/dd>/);
  assert.match(await get(track), /Status: Reported/);
  assert.match(await get(app + '/history'), /Printer feed jams/);
  const actionFor = detail => app + '/repairs/' + detail.match(/\/work-order\/([a-f0-9-]+)/)[1];
  const decide = async (detail, current, decision, decisionReason) => {
    const action = actionFor(detail);
    return post(action, workflowFields(await get(app + '/repairs'), action,
      { current, decision, ...(decisionReason ? { decisionReason } : {}) }));
  };
  assert.equal((await decide(track, 'reported', 'release-equipment', 'Tried to skip stages')).status, 409);
  assert.equal((await decide(track, 'reported', 'start-repair')).status, 303);
  assert.equal((await decide(track, 'in-repair', 'request-verification', 'Cleaned feed rollers.')).status, 303);
  assert.match(await get(track), /Status: Awaiting verification/);
  assert.equal((await decide(track, 'verification', 'release-equipment')).status, 422);
  assert.match(await get(selected(printer)), /<dt>Dispatch status<\/dt><dd>On repair hold<\/dd>/);
  assert.equal((await decide(track, 'verification', 'return-to-repair', 'The label roll still slips.')).status, 303);
  assert.equal((await decide(track, 'in-repair', 'request-verification', 'Replaced the worn roller.')).status, 303);
  assert.equal((await decide(track, 'verification', 'release-equipment', 'Ran a 20-label test without a jam.')).status, 303);
  const checked = await get(track);
  assert.match(checked, /Status: Returned to service/);
  assert.match(checked, /Ran a 20-label test without a jam\./);
  assert.match(checked, /The label roll still slips\./);
  assert.match(await get(selected(printer)), /<dt>Dispatch status<\/dt><dd>Available<\/dd>/);
  assert.match(await get(app + '?equipment.q=PRN-119&equipment.availability=ready'), /<td>Available<\/td>/);

  // Repair completion must not override a separate restriction on dispatch.
  const benchOrder = await post(app + '/repairs', { ...report, asset: bench, text: 'Bench scanner trigger sticks' });
  assert.equal(benchOrder.status, 303);
  const benchTrack = benchOrder.location.split('#')[0];
  assert.equal((await decide(benchTrack, 'reported', 'start-repair')).status, 303);
  assert.equal((await decide(benchTrack, 'in-repair', 'request-verification', 'Replaced trigger.')).status, 303);
  assert.equal((await decide(benchTrack, 'verification', 'release-equipment', 'Trigger tested.')).status, 303);
  assert.match(await get(selected(bench)), /<dt>Dispatch status<\/dt><dd>Dispatch disabled<\/dd>/);
  assert.match(await get(app + '?equipment.availability=disabled'), /<td>Bench barcode scanner<\/td>/);
});

test('the Asset Register fixtures pass managed preflight and availability validates the shared policy', async () => {
  const { definition, fixtures } = await loadStarter('asset-register');
  const valid = validate(definition, registry);
  const storage = createMemoryStorage();
  for (const { scope, collection, rows } of fixtures) storage.save(scope, valid.id, collection, rows);
  assert.equal(assessReleaseData({ after: new Map([[valid.id, valid]]), registry, storage }).issues, 0);
  const config = definition.pages.find(page => page.id === 'home').blocks[1].availability;
  config.enabledField = 'owner';
  assert.throws(() => validate(definition, registry), /must be a declared boolean field/);
  config.enabledField = 'available';
  delete config.disabled;
  assert.throws(() => validate(definition, registry), /pair enabledField with a disabled label/);
});
