import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';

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
  assert.match(page, /Start with a template/);
  assert.match(page, /<strong>Make every purchase traceable\.<\/strong><ul><li>Spend overview<\/li><li>Request a purchase<\/li><li>Review queue<\/li><\/ul>/);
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
  const queue = await get('/service-desk/queue');
  const action = [...queue.matchAll(/action="(\/service-desk\/tickets\/[0-9a-f-]{36})"/g)].at(-1)[1];
  assert.equal((await post(action, { current: 'new', next: 'resolved' })).status, 409);
  assert.equal((await post(action, { current: 'new', next: 'assigned' })).status, 303);
  assert.equal((await post(action, { current: 'assigned', next: 'in-progress' })).status, 303);
  assert.equal((await post(action, { current: 'in-progress', next: 'resolved' })).status, 303);
  assert.match(await get('/service-desk'), /Resolved<\/dt><dd>2/);
  assert.match(await get('/service-desk/register'), /Replace desk monitor/);

  assert.equal((await use('asset-register', 2)).status, 303);
  const assets = await get('/asset-register?equipment.filter-available=false');
  assert.match(assets, /Portable inspection camera/);
  assert.doesNotMatch(assets, /Thermal label printer/);
  const detail = assets.match(/href="(\/asset-register\?[^"]+selection%3Aasset[^"]+)"/)[1].replaceAll('&amp;', '&');
  assert.match(await get(detail), /Awaiting cable replacement/);
  assert.match(await get('/asset-register/register'), /North Distribution Hub/);
  const name = 'Travel scanner';
  assert.equal((await post('/asset-register/register-asset', { name, tag: 'KIT-92', owner: 'Operations', site: 'unknown' })).status, 422);
  assert.equal((await post('/asset-register/register-asset', { name, tag: 'KIT-92', owner: 'Operations', site: '30000000-0000-4000-8000-000000000001' })).status, 303);
  assert.match(await get('/asset-register?equipment.q=KIT-92'), /Travel scanner/);
  const exportText = await get(studio + '/export');
  assert.equal(JSON.parse(exportText).id, 'asset-register');
  assert.doesNotMatch(exportText, /Thermal label printer|Travel scanner/);

  assert.equal((await use('resource-hub', 3)).status, 303);
  assert.match(await get('/resource-hub'), /class="app-body editorial-app"/);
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
