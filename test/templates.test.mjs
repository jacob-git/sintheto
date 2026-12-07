import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';

const studio = '/__sintheto/studio';

test('Studio changes a flagship blueprint visually, validates references, and undoes a structural edit', async t => {
  const draftDirectory = await mkdtemp(join(tmpdir(), 'sintheto-structure-'));
  t.after(() => rm(draftDirectory, { recursive: true, force: true }));
  const server = createStudioServer({ draftDirectory });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const structure = studio + '/structure';
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const version = async path => (await get(path)).match(/name="revision" value="([^"]+)"/)[1];
  const post = (path, fields) => fetch(origin + path, { method: 'POST', headers: { origin },
    body: new URLSearchParams(fields), redirect: 'manual' });
  const edit = async (section, fields, expected = 303, revision) => {
    const path = structure + '?section=' + section;
    const response = await post(path, [['revision', revision ?? await version(path)], ...fields]);
    assert.equal(response.status, expected);
    return response.text();
  };
  const exported = async () => validate(JSON.parse(await get(studio + '/export')), createBuiltinRegistry());
  const choose = async template => assert.equal((await post(studio + '/template', {
    revision: await version(studio), template
  })).status, 303);

  await choose('purchase-approvals');
  assert.equal((await post(studio + '/save-copy', { name: 'Northline edits', revision: await version(studio) })).status, 303);
  assert.match(await get(studio), /href="\/__sintheto\/studio\/structure">Edit structure/);
  assert.match(await get(structure + '?section=workflow'), /Estimated cost \(USD\) is at least 5,000/);
  const original = await exported();
  const before = await version(structure + '?section=workflow');
  const changeRule = [['command', 'edit-rule'], ['block', 'requests.1'], ['rule', 'created.2'], ['operator', 'gte'], ['threshold', '10000']];
  await edit('workflow', changeRule);
  assert.match(await get('/__sintheto/preview'), /5000[\s\S]*10000/);
  assert.match(await edit('workflow', changeRule, 409, before), /changed in another tab/);
  const workflow = (await exported()).pages.find(page => page.id === 'requests').blocks[1];
  assert.equal(workflow.events.created[2].when.value, 10000);
  const saved = JSON.parse(await readFile(join(draftDirectory, 'studio-drafts.json'), 'utf8')).drafts[0];
  assert.equal(saved.revision, 2);
  assert.equal(saved.definition.pages[2].blocks[1].events.created[2].when.value, 10000);
  const purchase = title => post('/northline/spend', { text: title, team: 'Technology', supplier: 'Example', amount: '5000' });
  const statusOf = async response => {
    assert.equal(response.status, 303);
    return get(response.headers.get('location').split('#')[0]);
  };
  assert.match(await statusOf(await purchase('Changed rule sample')), /Status: Standard review/);
  await edit('workflow', [['command', 'undo']]);
  assert.deepEqual(await exported(), original);
  assert.match(await statusOf(await purchase('Original rule sample')), /Status: Escalated review/);

  await edit('pages', [['command', 'add-page'], ['title', 'Purchase policy'], ['body', 'Keep a record of the department.']]);
  await edit('pages', [['command', 'edit-link'], ['block', 'home.0'], ['link', '0'], ['destination', 'purchase-policy'], ['label', 'Read purchase policy']]);
  assert.match(await get('/northline'), /href="\/northline\/purchase-policy">Read purchase policy/);
  assert.match(await get('/northline/purchase-policy'), /Keep a record of the department/);
  const invalid = await edit('workflow', [['command', 'edit-state'], ['block', 'requests.1'], ['state', 'standard-review'],
    ['label', 'Standard review'], ['next', 'approved']], 422);
  assert.match(invalid, /each action must name a declared transition/);
  assert.match(invalid, /pages\[2\]\.blocks\[1\]\.decisionActions\[1\]/);
  const repairAnchor = invalid.match(/href="#([^"]+)">Return to the control/)[1];
  assert.match(invalid, new RegExp('<details open>[\\s\\S]*<form id="' + repairAnchor + '"'));
  assert.match(invalid, new RegExp('<form id="' + repairAnchor + '"[^>]*>[\\s\\S]*?name="state" value="standard-review"'));
  assert.deepEqual((await exported()).pages[2].blocks[1].states, workflow.states);
  await edit('workflow', [['command', 'edit-action'], ['block', 'requests.1'], ['actionId', 'approve-standard'],
    ['label', 'Approve standard spend'], ['reason', 'Add your reason']]);
  assert.match(await get('/northline/requests'), /Approve standard spend/);
  await edit('forms', [['command', 'add-field'], ['block', 'requests.1'], ['type', 'text'], ['label', 'Cost center']]);
  assert.match(await get('/northline/intake'), /Cost center/);
  await edit('data', [['command', 'edit-view'], ['block', 'register.1'], ['heading', 'Costs and approvals'], ['column', 'team'], ['column', 'cost-center']]);
  assert.match(await get('/northline/register'), /<th scope="col">Cost center<\/th>/);

  await choose('hospital-facilities');
  await edit('data', [['command', 'add-field'], ['entity', 'equipment'], ['type', 'reference'], ['label', 'Replacement unit'], ['target', 'equipment']]);
  const relationship = (await exported()).entities[0].fields.at(-1);
  assert.deepEqual(relationship, { id: 'replacement-unit', label: 'Replacement unit', type: 'reference', target: 'equipment' });
  assert.match(await get('/hospital-facilities/inventory'), /Replacement unit/);
});

test('Studio starter apps are selectable, interactive, editable, and export only the blueprint', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, fields) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { origin },
      body: new URLSearchParams(fields), redirect: 'manual' });
    return { status: response.status, html: await response.text() };
  };
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const use = (template, revision) => post(studio + '/template', { template, revision: String(revision) });
  const page = await get(studio);
  assert.match(page, /--sin-accent:#5234bc/);
  assert.match(page, /Start with a template/);
  assert.match(page, /<strong[^>]*>Make every purchase traceable\.<\/strong>\s*<ul>\s*<li[^>]*>Spend overview<\/li>\s*<li[^>]*>Request a purchase<\/li>\s*<li[^>]*>Review queue<\/li>\s*<\/ul>/);
  for (const name of ['Purchase approvals', 'Service desk', 'Asset register', 'Team resource hub']) {
    assert.ok(page.includes('Use ' + name + ' template'));
  }
  assert.equal((await use('../apps/website.json', 0)).status, 422);
  assert.equal((await use('purchase-approvals', 0)).status, 303);
  assert.match(await get('/northline'), /Approved spend<\/dt><dd>\$17,005\.00/);
  assert.equal((await use('service-desk', 0)).status, 409);
  assert.equal((await use('service-desk', 1)).status, 303);
  assert.match(await get('/service-desk'), /New requests<\/dt><dd>1/);
  assert.equal((await post('/service-desk/tickets', {
    text: 'Replace desk monitor', category: 'Hardware', team: 'Operations', priority: 'Routine'
  })).status, 303);
  assert.equal((await post('/service-desk/tickets', {
    text: 'No owner at intake', category: 'Hardware', team: 'Operations', priority: 'Routine', owner: 'nia-helpdesk'
  })).status, 422);
  const queue = await get('/service-desk/queue');
  const detailLink = queue.match(/href="(\/service-desk\/request\/[0-9a-f-]{36})">Replace desk monitor/)[1];
  const action = '/service-desk/tickets/' + detailLink.split('/').at(-1);
  assert.equal((await post(action, { current: 'new', next: 'resolved' })).status, 409);
  const decide = async fields => post(action, workflowFields(await get('/service-desk/queue'), action, fields));
  assert.equal((await decide({ current: 'new', next: 'assigned' })).status, 422);
  assert.equal((await decide({ _sintheto_assignee: 'missing-owner' })).status, 422);
  const stale = workflowFields(queue, action, { _sintheto_assignee: 'sam-workplace' });
  assert.equal((await decide({ _sintheto_assignee: 'nia-helpdesk' })).status, 303);
  assert.equal((await post(action, stale)).status, 409);
  assert.equal((await decide({ current: 'new', next: 'assigned' })).status, 303);
  assert.equal((await decide({ _sintheto_assignee: 'sam-workplace' })).status, 303);
  assert.equal((await decide({ _sintheto_assignee: 'sam-workplace' })).status, 303);
  assert.equal((await decide({ current: 'assigned', next: 'in-progress' })).status, 303);
  assert.equal((await decide({ current: 'in-progress', decision: 'resolve' })).status, 422);
  assert.equal((await decide({ current: 'in-progress', decision: 'resolve', decisionReason: 'Replacement installed and tested.' })).status, 303);
  assert.equal((await decide({ _sintheto_assignee: 'nia-helpdesk' })).status, 409);
  assert.match(await get('/service-desk'), /Resolved<\/dt><dd>2/);
  assert.match(await get('/service-desk/register'), /Replace desk monitor[\s\S]*?<td>Sam Rivera<\/td>/);
  assert.equal((await decide({ current: 'resolved', decision: 'reopen', decisionReason: 'Screen flickers again.' })).status, 303);
  const detailPage = await get(detailLink);
  assert.match(detailPage, /Status: Assigned/);
  assert.match(detailPage, /Screen flickers again\./);
  assert.match(detailPage, /Replacement installed and tested\./);
  assert.match(detailPage, /Nia Brooks → Sam Rivera/);
  assert.equal([...detailPage.matchAll(/Assignee changed/g)].length, 2);

  assert.equal((await use('asset-register', 2)).status, 303);
  const assets = await get('/asset-register?equipment.availability=held');
  assert.match(assets, /data-density="compact"[^>]+--sin-accent:#25603b/);
  assert.match(assets, /Portable inspection camera[\s\S]*<td>In maintenance<\/td>/);
  assert.doesNotMatch(assets, /Thermal label printer/);
  const detail = assets.match(/href="(\/asset-register\?[^"]+selection%3Aasset[^"]+)"/)[1].replaceAll('&amp;', '&');
  const detailHtml = await get(detail);
  assert.match(detailHtml, /Awaiting cable replacement/);
  assert.match(detailHtml, /<dt>Readiness<\/dt><dd>In maintenance<\/dd>/);
  assert.match(await get('/asset-register/register'), /North Distribution Hub[\s\S]*Receiving/);
  const name = 'Travel scanner';
  assert.equal((await post('/asset-register/register-asset', { name, tag: 'KIT-92', owner: '32000000-0000-4000-8000-000000000001', site: 'unknown' })).status, 422);
  assert.equal((await post('/asset-register/register-asset', { name, tag: 'KIT-92', owner: 'unknown', site: '30000000-0000-4000-8000-000000000001' })).status, 422);
  assert.equal((await post('/asset-register/register-asset', { name, tag: 'KIT-92', owner: '32000000-0000-4000-8000-000000000001', site: '30000000-0000-4000-8000-000000000001' })).status, 303);
  assert.match(await get('/asset-register?equipment.q=KIT-92'), /Travel scanner/);
  const exportText = await get(studio + '/export');
  assert.equal(JSON.parse(exportText).id, 'asset-register');
  assert.doesNotMatch(exportText, /Thermal label printer|Travel scanner/);

  assert.equal((await use('resource-hub', 3)).status, 303);
  const resourceHome = await get('/resource-hub');
  assert.match(resourceHome, /class="app-body editorial-app" data-typography="editorial"[^>]+--sin-accent:#7a5311/);
  assert.match(await get('/resource-hub/first-week'), /Days 2–3/);
  assert.match(await get('/resource-hub/agreements'), /Write down decisions/);
  const edited = await post(studio + '/edit', { revision: '4', title: 'Dispatch handbook', design: 'workspace',
    headline: 'Welcome to Dispatch', copy: 'The operating handbook for dispatch teams.' });
  assert.equal(edited.status, 303);
  assert.match(await get('/resource-hub'), /class="app-body workspace-app"/);
  assert.match(await get('/resource-hub'), /Welcome to Dispatch/);
  assert.match(await get('/resource-hub/first-week'), /Days 2–3/);
  assert.equal(JSON.parse(await get(studio + '/export')).presentation, 'workspace');

  assert.equal((await use('asset-register', 5)).status, 303);
  assert.doesNotMatch(await get('/asset-register'), /Travel scanner/);
});

test('Studio opens every starter blueprint and imports the Northline download without fixtures', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const gallery = await (await fetch(origin + studio)).text();
  const links = [...gallery.matchAll(/href="([^"]+\/blueprints\/[^"]+)"/g)].map(([, path]) => path);
  assert.equal(links.length, [...gallery.matchAll(/class="starter"/g)].length);
  for (const link of links) {
    const response = await fetch(origin + link);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(await response.text(), /Read-only blueprint/);
  }
  assert.equal((await fetch(origin + studio + '/blueprints/unknown/download')).status, 404);
  assert.equal((await fetch(origin + studio + '/export')).status, 404);
  const download = await fetch(origin + studio + '/blueprints/purchase-approvals/download');
  assert.equal(download.status, 200);
  const body = await download.text();
  assert.equal(JSON.parse(body).id, 'northline');
  assert.doesNotMatch(body, /Vehicle safety inspection kits/);
  const upload = new FormData();
  upload.append('revision', '0');
  upload.append('blueprint', new Blob([body], { type: 'application/json' }), 'northline.json');
  const imported = await fetch(origin + studio + '/import', {
    method: 'POST', headers: { origin }, body: upload, redirect: 'manual'
  });
  assert.equal(imported.status, 303);
  assert.equal(await (await fetch(origin + studio + '/export')).text(), body);
  const register = await (await fetch(origin + '/northline/register')).text();
  assert.doesNotMatch(register, /Vehicle safety inspection kits/);
});

test('Studio applies the default theme to custom drafted apps while keeping Studio violet', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.match(await (await fetch(origin + studio)).text(), /--sin-accent:#5234bc/);
  const created = await fetch(origin + studio + '/draft', {
    method: 'POST', headers: { origin }, redirect: 'manual',
    body: new URLSearchParams({ revision: '0', goal: 'Create a website called "Harbor Studio" with "Welcome to Harbor Studio."' })
  });
  assert.equal(created.status, 303);
  const drafted = JSON.parse(await (await fetch(origin + studio + '/export')).text());
  const preview = await (await fetch(origin + '/' + drafted.id)).text();
  assert.match(preview, /data-typography="system" data-density="comfortable"[^>]+--sin-accent:#5234bc/);
});
