import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { loadStarterBlueprint } from '../src/starter-templates.mjs';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const app = '/asset-register';
const kitId = '31000000-0000-4000-8000-000000000001';
const northSite = '30000000-0000-4000-8000-000000000001';
const receivingOwner = '32000000-0000-4000-8000-000000000001';
const maintenanceOwner = '32000000-0000-4000-8000-000000000002';

test('asset register starter connects assets, sites, owners, and maintenance readiness lifecycle', async t => {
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
  const post = async (path, values) => {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(values), redirect: 'manual'
    });
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  };

  assert.equal((await post(studio + '/template', { template: 'asset-register', revision: '0' })).status, 303);
  const home = await get(app);
  assert.match(home, /Open maintenance<\/dt><dd>1<\/dd>/);
  assert.match(home, /In repair<\/dt><dd>1<\/dd>/);
  assert.match(home, /Ready check<\/dt><dd>0<\/dd>/);
  assert.match(home, /Returned to service<\/dt><dd>1<\/dd>/);
  assert.match(home, /Portable inspection camera[\s\S]*?In maintenance/);
  assert.match(home, /RFID scanner kit[\s\S]*?Ready for use/);

  const filtered = await get(app + '?equipment.filter-site=' + northSite + '&equipment.filter-owner=' + receivingOwner);
  assert.match(filtered, /1 matching record/);
  assert.match(filtered, /RFID scanner kit/);
  assert.doesNotMatch(filtered, /Portable inspection camera|Thermal label printer/);
  const kitHref = filtered.match(/href="(\/asset-register\?[^"]+selection%3Aasset[^"]+)"/)[1].replaceAll('&amp;', '&');
  const kitDetailBefore = await get(kitHref);
  assert.match(kitDetailBefore.split('<div class="browse-detail-panel">')[1], /<dt>Asset owner<\/dt><dd>Receiving<\/dd>[\s\S]*<dt>Readiness<\/dt><dd>Ready for use<\/dd>/);

  const issue = 'Scanner battery latch cracked';
  const created = await post(app + '/maintenance', {
    text: issue, asset: kitId, 'issue-type': 'Hardware fault', urgency: 'Urgent'
  });
  assert.equal(created.status, 303);
  assert.equal(created.location, '/asset-register/maintenance');
  const duplicate = await post(app + '/maintenance', {
    text: 'Second open report', asset: kitId, 'issue-type': 'Hardware fault', urgency: 'Routine'
  });
  assert.equal(duplicate.status, 409);

  const overviewDuring = await get(app);
  assert.match(overviewDuring, /Open maintenance<\/dt><dd>2<\/dd>/);
  assert.match(await get(app + '?equipment.q=KIT-086'), /RFID scanner kit[\s\S]*?<td>In maintenance<\/td>/);
  assert.match((await get(kitHref)).split('<div class="browse-detail-panel">')[1], /<dt>Readiness<\/dt><dd>In maintenance<\/dd>/);

  const queue = app + '/maintenance';
  const queueHtml = await get(queue);
  const createdHref = queueHtml.match(/href="(\/asset-register\/work-order\/[0-9a-f-]{36})">Scanner battery latch cracked/)[1];
  const workOrderPath = app + '/maintenance/' + createdHref.split('/').at(-1);
  const act = async fields => post(workOrderPath, workflowFields(await get(queue), workOrderPath, fields));
  assert.equal((await act({ _sintheto_assignee: maintenanceOwner })).status, 303);
  assert.equal((await act({ current: 'flagged', decision: 'start-repair' })).status, 303);
  assert.equal((await act({
    current: 'in-repair', decision: 'finish-repair', decisionReason: 'Replaced battery latch and tested charging cradle.'
  })).status, 303);
  assert.match(await get(app), /Ready check<\/dt><dd>1<\/dd>/);
  assert.equal((await act({
    current: 'verification', decision: 'return-to-service', decisionReason: 'Passed scan check.'
  })).status, 422);
  assert.equal((await act({
    current: 'verification', decision: 'return-to-service', approved: 'yes', decisionReason: 'Passed scan check.'
  })).status, 303);

  const overviewAfter = await get(app);
  assert.match(overviewAfter, /Open maintenance<\/dt><dd>1<\/dd>/);
  assert.match(overviewAfter, /Returned to service<\/dt><dd>2<\/dd>/);
  assert.match(await get(app + '?equipment.q=KIT-086'), /RFID scanner kit[\s\S]*?<td>Ready for use<\/td>/);
  assert.match((await get(kitHref)).split('<div class="browse-detail-panel">')[1], /<dt>Readiness<\/dt><dd>Ready for use<\/dd>/);

  const log = await get(app + '/history');
  assert.match(log, /Scanner battery latch cracked[\s\S]*Returned to service[\s\S]*Field Maintenance/);
  const detailUrl = log.match(/href="(\/asset-register\/work-order\/[0-9a-f-]{36})">Scanner battery latch cracked/)[1];
  const workOrderDetail = await get(detailUrl);
  assert.match(workOrderDetail, /Status: Returned to service/);
  assert.match(workOrderDetail, /Passed scan check\./);
  assert.match(workOrderDetail, /Replaced battery latch and tested charging cradle\./);
  assert.match(workOrderDetail, /Unassigned → Field Maintenance/);
});

test('browse-detail and entity-detail reject availability without matching exclusiveActive workflow', async () => {
  const registry = createBuiltinRegistry();
  const base = await loadStarterBlueprint('asset-register');
  const workflow = base.pages.find(page => page.id === 'maintenance').blocks.find(block => block.type === 'workflow');
  const browse = base.pages.find(page => page.id === 'home').blocks.find(block => block.type === 'browse-detail');
  validate(base, registry);

  const missingWorkflow = structuredClone(base);
  missingWorkflow.pages.find(page => page.id === 'home').blocks.find(block => block.type === 'browse-detail').list.availability.source = 'missing';
  assert.throws(() => validate(missingWorkflow, registry), /availability requires a workflow with exclusiveActive for the same entity/);

  const wrongEntity = structuredClone(base);
  const wrongWorkflow = wrongEntity.pages.find(page => page.id === 'maintenance').blocks[1];
  delete wrongWorkflow.assignment;
  wrongWorkflow.referenceFields.find(field => field.id === 'assignee').required = true;
  wrongWorkflow.exclusiveActive.field = 'assignee';
  assert.throws(() => validate(wrongEntity, registry), /availability requires a workflow with exclusiveActive for the same entity/);

  const standaloneDetail = {
    version: 1, id: 'detail-check', title: 'Detail check',
    entities: base.entities,
    pages: [
      {
        id: 'home', title: 'Home', selections: [{ id: 'asset', entity: 'assets' }],
        blocks: [{ type: 'entity-detail', heading: 'Detail', selection: 'asset', availability: browse.list.availability }]
      },
      { id: 'queue', title: 'Queue', blocks: [{ ...workflow, detailPage: undefined }] }
    ]
  };
  delete standaloneDetail.pages[1].blocks[0].detailPage;
  validate(standaloneDetail, registry);
  standaloneDetail.pages[0].blocks[0].availability.source = 'missing';
  assert.throws(() => validate(standaloneDetail, registry), /availability requires a workflow with exclusiveActive for the same entity/);
});
