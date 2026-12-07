import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

async function start(directory, dataDirectory, flags = []) {
  const child = spawn(process.execPath, ['src/cli.mjs', 'serve', directory, '--port', '0', '--data-dir', dataDirectory, ...flags], {
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const shutdown = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  };
  const { promise, resolve, reject } = Promise.withResolvers();
  const timer = setTimeout(() => reject(new Error('CLI did not start')), 5000);
  let output = '';
  child.stdout.on('data', chunk => {
    output += chunk;
    const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url) resolve(url);
  });
  child.once('error', reject);
  child.once('exit', code => reject(new Error('CLI exited before listening: ' + code)));
  try { return { url: await promise, stop: shutdown }; }
  catch (error) { await shutdown(); throw error; }
  finally { clearTimeout(timer); }
}
const get = async (base, path) => {
  const response = await fetch(base + path);
  return { status: response.status, html: await response.text() };
};
const post = async (base, path, values, origin = base) => {
  const response = await fetch(base + path, {
    method: 'POST', body: new URLSearchParams(values), redirect: 'manual', headers: { origin }
  });
  await response.text();
  return { status: response.status, location: response.headers.get('location') };
};
const requestId = (html, app, workflow) => {
  const match = html.match(new RegExp('action="/' + app + '/' + workflow + '/([0-9a-f-]{36})"'));
  assert.ok(match, 'rendered workflow form includes the new record');
  return match[1];
};

test('one live CLI hosts two samples, then loads a third with no restart or code changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  await cp('apps', apps, { recursive: true });
  await rm(join(apps, 'volunteers.json'));
  await rm(join(apps, 'review.json'));
  await rm(join(apps, 'inventory.json'));
  await rm(join(apps, 'directory.json'));
  await rm(join(apps, 'expenses.json'));
  await rm(join(apps, 'onboarding.json'));
  await rm(join(apps, 'northline.json'));
  await rm(join(apps, 'hospital-facilities.json'));
  running = await start(apps, data);

  let approvedPath;
  await t.test('renders both sample definitions', async () => {
    const index = await get(running.url, '/');
    assert.equal(index.status, 200);
    assert.match(index.html, /href="\/website"/);
    assert.match(index.html, /href="\/requests"/);
    assert.match((await get(running.url, '/website')).html, /The blueprint is the app/);
  });
  await t.test('submits a request and applies only legal transitions', async () => {
    const submitted = await post(running.url, '/requests/equipment', { text: 'Projector <portable>' });
    assert.deepEqual(submitted, { status: 303, location: '/requests' });
    const { html } = await get(running.url, '/requests');
    assert.match(html, /Projector &lt;portable&gt;/);
    const id = requestId(html, 'requests', 'equipment');
    approvedPath = '/requests/equipment/' + id;
    const allowed = await post(running.url, approvedPath, workflowFields(html, approvedPath, { current: 'submitted', next: 'approved' }));
    assert.equal(allowed.status, 303);
    assert.match((await get(running.url, '/requests')).html, /Projector &lt;portable&gt;<\/strong><span class="record-state">Approved/);
    const forbidden = await post(running.url, approvedPath, { current: 'approved', next: 'declined' });
    assert.equal(forbidden.status, 409);
  });
  await t.test('loads a third JSON definition that reuses the workflow block', async () => {
    await writeFile(join(apps, 'volunteers.json'), await readFile('apps/volunteers.json', 'utf8'));
    assert.match((await get(running.url, '/')).html, /href="\/volunteers"/);
    assert.match((await get(running.url, '/volunteers')).html, /No records yet/);
    const result = await post(running.url, '/volunteers/signups', { text: 'Saturday helper' });
    assert.equal(result.status, 303);
    const queued = (await get(running.url, '/volunteers')).html;
    assert.match(queued, /Saturday helper<\/strong><span class="record-state">Waitlisted/);
    const path = '/volunteers/signups/' + requestId(queued, 'volunteers', 'signups');
    assert.equal((await post(running.url, path, workflowFields(queued, path, { current: 'waitlisted', next: 'confirmed' }))).status, 303);
    assert.equal((await post(running.url, path, workflowFields((await get(running.url, '/volunteers')).html, path, { current: 'confirmed', next: 'checked-in' }))).status, 303);
    assert.match((await get(running.url, '/volunteers')).html, /Saturday helper<\/strong><span class="record-state">Checked in/);
    assert.doesNotMatch((await get(running.url, '/requests')).html, /Saturday helper/);
  });
  await t.test('skips invalid definitions without taking down the other apps', async () => {
    await writeFile(join(apps, 'invalid.json'), JSON.stringify({
      version: 1, id: 'invalid', title: 'Invalid', blocks: [{ type: 'nonexistent' }]
    }));
    await writeFile(join(apps, 'malformed.json'), '{');
    await writeFile(join(apps, 'ignored.yaml'), 'version: 1');
    const index = await get(running.url, '/');
    assert.match(index.html, /malformed\.json:/);
    assert.doesNotMatch(index.html, /ignored\.yaml/);
    assert.match((await get(running.url, '/')).html, /unsupported block type/);
    assert.equal((await get(running.url, '/invalid')).status, 404);
    assert.equal((await get(running.url, '/website')).status, 200);
  });
  await t.test('loads the saved status on restart', async () => {
    await running.stop();
    running = await start(apps, data);
    assert.match((await get(running.url, '/requests')).html, /Projector &lt;portable&gt;<\/strong><span class="record-state">Approved/);
  });
});

test('a definition composes nested layouts and navigates from a list to a live detail route', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-pages-'));
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  const apps = join(root, 'apps');
  await cp('apps', apps, { recursive: true });
  running = await start(apps, join(root, 'data'));
  const { url } = running;
  const index = await get(url, '/review');
  assert.match(index.html, /layout-regions/);
  assert.match(index.html, /href="\/review\/queue"/);
  assert.doesNotMatch(index.html, /href="\/review\/record"/);
  assert.deepEqual(await post(url, '/review/items', { text: 'Portable screen' }),
    { status: 303, location: '/review/queue' });
  const queue = await get(url, '/review/queue');
  assert.match(queue.html, /layout-stack/);
  const id = requestId(queue.html, 'review', 'items');
  const path = '/review/record/' + id;
  assert.match((await get(url, '/review')).html, new RegExp('href="' + path + '">Portable screen'));
  const detail = await get(url, path);
  assert.equal(detail.status, 200);
  assert.match(detail.html, /layout-section/);
  assert.match(detail.html, /Portable screen/);
  assert.match(detail.html, /Status: received/);
  const action = '/review/items/' + id;
  await post(url, action, workflowFields(queue.html, action, { current: 'received', next: 'reviewed' }));
  assert.match((await get(url, path)).html, /Status: reviewed/);
  assert.equal((await get(url, '/review/record/not-there')).status, 404);
  assert.equal((await get(url, '/review/missing')).status, 404);
});

test('typed entity forms apply defaults and resolve references to existing records', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-entities-'));
  const apps = join(root, 'apps');
  const data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  await cp('apps', apps, { recursive: true });
  running = await start(apps, data);
  const { url } = running;
  const invalid = await post(url, '/inventory/add-equipment', { name: 'Camera', quantity: 'not a number' });
  assert.equal(invalid.status, 422);
  assert.deepEqual(await post(url, '/inventory/add-equipment', { name: 'Camera' }),
    { status: 303, location: '/inventory' });
  const equipment = JSON.parse(await readFile(join(data, 'entities', 'inventory.equipment.json'), 'utf8'));
  assert.equal(equipment.length, 1);
  assert.deepEqual(equipment[0].values, { name: 'Camera', quantity: 1, available: true });
  const item = equipment[0].id;
  let page = await get(url, '/inventory/requests');
  assert.match(page.html, new RegExp('<option value="' + item + '">Camera</option>'));
  assert.equal((await post(url, '/inventory/add-request', { requester: 'Volunteer', item: 'missing' })).status, 422);
  assert.deepEqual(await post(url, '/inventory/add-request', { requester: 'Volunteer', item }),
    { status: 303, location: '/inventory/requests' });
  const requests = JSON.parse(await readFile(join(data, 'entities', 'inventory.requests.json'), 'utf8'));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].values, { requester: 'Volunteer', item });
  page = await get(url, '/inventory/requests');
  assert.match(page.html, /Volunteer · Camera/);
  const browse = await get(url, '/inventory/browse');
  assert.match(browse.html, /class="browse-detail-pattern"/);
  assert.match(browse.html, /aria-label="View record Camera"/);
  const selected = await get(url, '/inventory/browse?selection%3Aequipment-item=' + item);
  assert.match(selected.html.split('<div class="browse-detail-panel">')[1], /<dt>Equipment name<\/dt><dd>Camera<\/dd>[\s\S]*<dd>Yes<\/dd>/);
});

test('the JSON directory searches, filters, sorts, paginates, looks up, and updates typed records', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-directory-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  await cp('apps', apps, { recursive: true });
  const readonlyPath = join(apps, 'directory-readonly.json');
  const readonly = JSON.parse(await readFile(join(apps, 'directory.json'), 'utf8'));
  readonly.id = 'directory-readonly';
  const readonlyList = readonly.pages[0].blocks.find(block => block.type === 'entity-list');
  readonlyList.editable = false;
  delete readonlyList.lifecycle;
  await writeFile(readonlyPath, JSON.stringify(readonly));
  running = await start(apps, data);
  const { url } = running;
  for (const [name, area, priority, active] of [
    ['Ada Lane', 'North', '12', 'true'], ['Ben Day', 'South', '4', 'true'], ['Clara Lee', 'North', '19', 'false'],
    ['Drew Park', 'North', '2', 'true'], ['Ezra Hall', 'South', '8', 'true'], ['Finn Bell', 'North', '11', 'true'],
    ['Gia Stone', 'East', '6', 'false'], ['Hana Monroe', 'North', '10', 'true']
  ]) {
    assert.equal((await post(url, '/directory/create-entry', { name, area, priority, active })).status, 303);
  }
  const initial = (await get(url, '/directory')).html;
  assert.match(initial, /8 matching records/);
  assert.match(initial, /Page 1 of 3/);
  assert.match(initial, /Ada Lane/);
  assert.match(initial, /<td>Yes<\/td>/);
  assert.match(initial, /<td>No<\/td>/);
  assert.doesNotMatch(initial, /Hana Monroe/);
  const p2 = (await get(url, '/directory?entries.page=2')).html;
  assert.match(p2, /Page 2 of 3/);
  assert.match(p2, /Drew Park/);
  assert.doesNotMatch(p2, /Ada Lane/);
  const p3 = (await get(url, '/directory?entries.page=999')).html;
  assert.match(p3, /Page 3 of 3/);
  assert.match(p3, /Hana Monroe/);
  const queried = (await get(url, '/directory?entries.q=NORTH&entries.filter-active=true&entries.sort=priority&entries.order=desc')).html;
  assert.match(queried, /4 matching records/);
  assert.ok(queried.indexOf('Ada Lane') < queried.indexOf('Finn Bell'));
  assert.ok(queried.indexOf('Finn Bell') < queried.indexOf('Hana Monroe'));
  assert.doesNotMatch(queried, /Clara Lee/);
  assert.equal((await get(url, '/directory?entries.sort=not-an-allowed-field')).status, 200);

  const records = JSON.parse(await readFile(join(data, 'entities', 'directory.members.json'), 'utf8'));
  const ida = records.find(row => row.values.name === 'Ada Lane').id;
  const detail = (await get(url, '/directory?entries.record=' + ida)).html;
  assert.match(detail, /Record details/);
  assert.match(detail, /value="Ada Lane"/);
  assert.match(detail, /value="true" selected/);
  const tokenFrom = html => html.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/)?.[1];
  const revision = tokenFrom(detail);
  assert.ok(revision);
  const openAgain = async () => (await get(url, '/directory?entries.record=' + ida)).html;
  const secondTab = tokenFrom(await openAgain());
  assert.equal(secondTab, revision);
  const path = '/directory/entries/' + ida;
  assert.equal((await post(url, path, { _sintheto_revision: revision, name: 'Ada Updated', area: 'West', priority: 'wrong' })).status, 422);
  assert.match((await get(url, '/directory?entries.record=' + ida)).html, /value="Ada Lane"/);
  const changed = await post(url, path, { _sintheto_revision: revision, name: 'Ada Updated', area: 'West', priority: '3', active: 'false' });
  assert.deepEqual(changed, { status: 303, location: '/directory' });
  const fresh = (await get(url, '/directory?entries.record=' + ida)).html;
  assert.match(fresh, /value="Ada Updated"/);
  assert.match(fresh, /value="West"/);
  assert.match(fresh, /value="false" selected/);
  assert.match((await get(url, '/directory?entries.q=updated')).html, /1 matching record/);
  const stale = await fetch(url + path + '?entries.q=updated', {
    method: 'POST', headers: { origin: url }, body: new URLSearchParams({
      _sintheto_revision: secondTab, name: 'Ada <Tab two>', area: 'North', priority: '4', active: 'true'
    })
  });
  assert.equal(stale.status, 409);
  const recovery = await stale.text();
  assert.match(recovery, /role="alert"[^>]+autofocus>This editor is out of date/);
  assert.match(recovery, /<dt>Current<\/dt><dd>Ada Updated<\/dd><dt>Not saved<\/dt><dd>Ada &lt;Tab two&gt;<\/dd>/);
  assert.match(recovery, /value="West"/);
  assert.equal(tokenFrom(recovery), tokenFrom(fresh));
  assert.notEqual(tokenFrom(recovery), revision);
  assert.equal((await post(url, path, { name: 'Missing revision' })).status, 409);
  assert.equal((await post(url, path, { _sintheto_revision: tokenFrom(recovery), name: 'Ada Lane',
    area: 'North', priority: '12', active: 'true' })).status, 303);
  assert.notEqual(tokenFrom(await openAgain()), revision);
  assert.equal((await post(url, path, { _sintheto_revision: revision, name: 'Replayed form',
    area: 'North', priority: '12', active: 'true' })).status, 409);
  assert.match(await openAgain(), /value="Ada Lane"/);
  assert.equal((await post(url, '/directory/entries/not-found', { name: 'No', area: 'No' })).status, 404);
  const createdReadonly = await post(url, '/directory-readonly/create-entry', { name: 'Read only', area: 'East' });
  assert.equal(createdReadonly.status, 303);
  const [ro] = JSON.parse(await readFile(join(data, 'entities', 'directory-readonly.members.json'), 'utf8'));
  assert.equal((await post(url, '/directory-readonly/entries/' + ro.id, { name: 'No', area: 'No' })).status, 404);
  assert.doesNotMatch((await get(url, '/directory-readonly?entries.record=' + ro.id)).html, /Save record/);
});

test('the directory grid and separate detail capability share typed page selection', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-selection-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  await cp('apps', apps, { recursive: true });
  const invalid = JSON.parse(await readFile(join(apps, 'directory.json')));
  invalid.id = 'missing-selection';
  invalid.pages.find(page => page.id === 'focus').selections[0].id = 'different-binding';
  await writeFile(join(apps, 'invalid-binding.json'), JSON.stringify(invalid));
  running = await start(apps, data);
  const { url } = running;
  for (const name of ['Alex North', 'Blair North']) {
    assert.equal((await post(url, '/directory/create-entry', { name, area: 'North' })).status, 303);
  }
  assert.match((await get(url, '/')).html, /list must bind a selection for the same entity/);
  const route = '/directory/focus?focus-list.q=North';
  const unselected = (await get(url, route)).html;
  assert.match(unselected, /Select a record to see its details/);
  assert.doesNotMatch(unselected, /<tr data-selected>/);
  const linkFor = (html, label) => {
    const link = html.match(new RegExp('href="([^"]+)"[^>]*aria-label="View record ' + label + '"'));
    assert.ok(link, label + ' has a selection link');
    return link[1].replaceAll('&amp;', '&');
  };
  const chosenAlex = linkFor(unselected, 'Alex North');
  assert.match(chosenAlex, /focus-list\.q=North/);
  assert.match(chosenAlex, /selection%3Amember=/);
  const alex = (await get(url, chosenAlex)).html;
  assert.match(alex, /<tr data-selected><td>Alex North/);
  assert.match(alex, /<dt>Name<\/dt><dd>Alex North<\/dd>/);
  const blair = (await get(url, linkFor(alex, 'Blair North'))).html;
  assert.match(blair, /<tr data-selected><td>Blair North/);
  assert.match(blair, /<dt>Name<\/dt><dd>Blair North<\/dd>/);
  const detailPanel = blair.split('<div class="browse-detail-panel">')[1];
  assert.doesNotMatch(detailPanel, /<dt>Name<\/dt><dd>Alex North<\/dd>/);
  assert.match(blair, /class="browse-detail-pattern" data-selection-active="true"/);
  assert.match(unselected, /class="browse-detail-pattern" data-selection-active="false"/);
  const buttons = [...unselected.matchAll(/href="([^"]+)" aria-label="View record Alex North"/g)].map(match => match[1]);
  assert.equal(buttons.length, 2, 'wide table and narrow cards each offer the same action');
  assert.equal(buttons[0], buttons[1]);
  assert.match(unselected, /@media\(max-width:650px\)/);
  assert.match(unselected, /entity-adaptive-table/);
  assert.match(unselected, /entity-mobile-cards/);
  const cleared = blair.match(/href="([^"]+)">Back to results/)[1].replaceAll('&amp;', '&');
  assert.equal(cleared, route);
  assert.match((await get(url, cleared)).html, /Select a record to see its details/);
});

test('workflow events validate, branch by thresholds, and leave rejected transitions unchanged', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-rules-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  await cp('apps', apps, { recursive: true });
  const sample = JSON.parse(await readFile(join(apps, 'expenses.json')));
  const guarded = structuredClone(sample);
  guarded.id = 'guarded-expenses';
  guarded.blocks[0].events.transitioned = [
    { type: 'require', when: { op: 'lt', field: 'amount', value: 500 }, message: 'Approval requires additional review.' }
  ];
  const bad = structuredClone(sample);
  bad.id = 'invalid-expense';
  bad.blocks[0].events.created[0].when.field = 'unknown';
  await writeFile(join(apps, 'guarded.json'), JSON.stringify(guarded));
  await writeFile(join(apps, 'invalid-expense.json'), JSON.stringify(bad));
  running = await start(apps, data);
  const { url } = running;
  assert.match((await get(url, '/')).html, /condition requires a declared number field/);
  assert.match((await get(url, '/expenses')).html, /name="amount" required type="number"/);
  assert.equal((await post(url, '/expenses/approvals', { text: 'Invalid', amount: '-1' })).status, 422);
  assert.equal((await post(url, '/expenses/approvals', { text: 'Missing' })).status, 422);
  assert.equal((await post(url, '/expenses/approvals', { text: 'Desk lamp', amount: '45' })).status, 303);
  assert.equal((await post(url, '/expenses/approvals', { text: 'Projector', amount: '500' })).status, 303);
  const rows = JSON.parse(await readFile(join(data, 'expenses.approvals.json'), 'utf8'));
  assert.deepEqual(rows.map(row => [row.text, row.state, row.values.amount]), [
    ['Desk lamp', 'submitted', 45], ['Projector', 'manager-review', 500]
  ]);
  assert.match((await get(url, '/expenses')).html, /Projector<\/strong><span class="record-state">Manager review required/);
  await post(url, '/guarded-expenses/approvals', { text: 'Protected', amount: '600' });
  const guardedPath = join(data, 'guarded-expenses.approvals.json');
  const [protectedRow] = JSON.parse(await readFile(guardedPath, 'utf8'));
  const action = '/guarded-expenses/approvals/' + protectedRow.id;
  const rejected = await post(url, action, workflowFields((await get(url, '/guarded-expenses')).html, action,
    { current: 'manager-review', next: 'approved' }));
  assert.equal(rejected.status, 422);
  assert.equal(JSON.parse(await readFile(guardedPath, 'utf8'))[0].state, 'manager-review');
});

test('host themes restyle the same JSON app and capability without changing saved state or actions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-theme-'));
  const data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  running = await start('apps', data);
  const submitted = await post(running.url, '/requests/equipment', { text: 'Same app, same record' });
  assert.equal(submitted.status, 303);
  const light = (await get(running.url, '/requests')).html;
  assert.match(light, /style="color-scheme:light;--sin-canvas:#f8f7fb/);
  const id = requestId(light, 'requests', 'equipment');
  await running.stop();
  running = await start('apps', data, ['--theme-file', 'examples/midnight-theme.json']);
  const dark = (await get(running.url, '/requests')).html;
  assert.match(dark, /style="color-scheme:dark;--sin-canvas:#101525/);
  assert.match((await get(running.url, '/northline')).html, /style="color-scheme:dark;--sin-canvas:#101525/);
  assert.match(dark, /class="theme-component" style="--sin-surface:#202941;--sin-accent-surface:#284657;--sin-accent-text:#f4fcff;--sin-radius:20px"/);
  assert.equal(requestId(dark, 'requests', 'equipment'), id);
  const action = '/requests/equipment/' + id;
  assert.equal((await post(running.url, action, workflowFields(dark, action, { current: 'submitted', next: 'approved' }))).status, 303);
  assert.match((await get(running.url, '/requests')).html, /Same app, same record<\/strong><span class="record-state">Approved/);
  assert.equal((await post(running.url, action, { current: 'approved', next: 'declined' })).status, 409);
});

test('theme configuration accepts typed tokens and fails closed on unknown data', async () => {
  const { createTheme, tokenCss } = await import('../src/theme.mjs');
  const { appMonogram, navIcon } = await import('../src/ui-design.mjs');
  const { createBuiltinRegistry } = await import('../src/capabilities/builtins.mjs');
  const registry = createBuiltinRegistry();
  assert.equal(appMonogram('Northline Spend Desk'), 'NS');
  assert.equal(appMonogram('Expenses'), 'E');
  assert.equal(appMonogram(''), 'A');
  assert.match(navIcon({ id: 'home' }), /^<svg class="app-nav-icon"[^>]+aria-hidden="true">/);
  assert.match(navIcon({ id: 'requests', blocks: [{ type: 'workflow' }] }), /<svg class="app-nav-icon"/);
  assert.equal(createTheme('midnight').scheme, 'dark');
  assert.equal(createTheme({ typography: 'humanist', density: 'compact' }).typography, 'humanist');
  assert.equal(createTheme({ typography: 'editorial' }).typography, 'editorial');
  assert.equal(tokenCss(createTheme({ tokens: { radius: 0 } }).tokens).endsWith('--sin-radius:0px'), true);
  for (const input of [
    'unknown', { base: null }, { tokens: null }, { style: 'red' }, { tokens: { radius: '4px' } },
    { typography: 'custom' }, { density: null }, { components: { workflow: { navigationSurface: '#222222' } } },
    { tokens: { text: '#222222; background:red' } }, { components: { missing: {} } },
    { components: { workflow: { canvas: '#222222' } } }, JSON.parse('{"tokens":{"__proto__":"#000000"}}')
  ]) assert.throws(() => createTheme(input, registry), /Theme|theme/);
});

test('one volunteer workflow renders in Spanish and English and shares records and actions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-locales-'));
  const running = await start('apps', root, ['--theme', 'midnight']);
  t.after(async () => { await running.stop(); await rm(root, { recursive: true, force: true }); });
  const route = running.url + '/volunteers';
  const spanish = () => fetch(route, { headers: { 'accept-language': 'en;q=0.5, es-MX;q=0.9' } });
  const page = await spanish();
  assert.equal(page.headers.get('content-language'), 'es');
  assert.equal(page.headers.get('vary'), 'Accept-Language');
  const html = await page.text();
  assert.match(html, /<html lang="es"/);
  assert.match(html, /<title>Inscripciones de voluntariado<\/title>/);
  assert.match(html, /<a class="skip-link" href="#main-content">Ir al contenido<\/a>/);
  assert.match(html, /<main><header class="app-page-heading"><h1 id="main-content" tabindex="-1">Inscripciones de voluntariado<\/h1>/);
  assert.match(html, /<label for="field-signups">Nombre y tarea<\/label> <input id="field-signups"/);
  assert.match(html, /<button type="submit">Enviar<\/button>/);
  assert.match(html, /Aún no hay inscripciones/);
  assert.equal((await post(running.url, '/volunteers/signups', { text: 'Evening setup' })).status, 303);
  const roster = await (await spanish()).text();
  assert.match(roster, /Evening setup<\/strong><span class="record-state">En lista de espera/);
  assert.match(roster, /name="next" value="confirmed">Confirmada/);
  const id = requestId(roster, 'volunteers', 'signups');
  assert.equal((await post(running.url, '/volunteers/signups/' + id, workflowFields(roster, '/volunteers/signups/' + id, { current: 'waitlisted', next: 'confirmed' }))).status, 303);
  const english = await fetch(route, { headers: { 'accept-language': 'es;q=0, fr' } });
  assert.equal(english.headers.get('content-language'), 'en');
  assert.match(await english.text(), /Evening setup<\/strong><span class="record-state">Confirmed/);
});

test('translation dictionaries are validated and number display follows the negotiated locale', async () => {
  const { validateTranslations, localize, runtimeMessages } = await import('../src/localization.mjs');
  const translations = JSON.parse('{"es":{"Submit":"Enviar","entity.matchingRecords":"{count} registros coincidentes","validation.fieldRequired":"{field} es obligatorio.","validation.uniqueConflict":"Combinación repetida: {fields}.","__proto__":"literal"}}');
  validateTranslations(translations);
  const spanish = localize({ translations }, 'es-MX');
  assert.equal(spanish.t('Submit'), 'Enviar');
  assert.equal(spanish.msg('workflow.submit'), 'Enviar');
  assert.equal(spanish.msg('entity.matchingRecords', { count: spanish.number(12) }), '12 registros coincidentes');
  assert.equal(spanish.error({ messageId: 'validation.fieldRequired', messageParams: { field: 'Título' }, message: 'Título is required.' }), 'Título es obligatorio.');
  assert.equal(spanish.error({ messageId: 'validation.uniqueConflict', messageParams: { fields: ['Código', 'Fecha'] }, message: 'Dup' }), 'Combinación repetida: Código y Fecha.');
  assert.equal(spanish.t('Missing string'), 'Missing string');
  assert.equal(spanish.t('constructor'), 'constructor');
  assert.equal(spanish.number(12.5), '12,5');
  assert.match(spanish.dateOnly('2026-12-06'), /dic/);
  assert.match(spanish.date(0), /1970.*UTC/);
  assert.ok(Object.keys(runtimeMessages).length > 50);
  for (const invalid of [null, { en: {} }, { 'not a locale': {} }, { es: { Submit: [] } }, { es: {}, ES: {} }]) {
    assert.throws(() => validateTranslations(invalid), /translation/);
  }
});

test('shared entity list, detail, form, and error chrome localize from stable message IDs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-entity-i18n-'));
  const apps = join(root, 'apps'), data = join(root, 'data');
  let running;
  t.after(async () => { await running?.stop(); await rm(root, { recursive: true, force: true }); });
  await mkdir(apps, { recursive: true });
  await writeFile(join(apps, 'assets.json'), JSON.stringify({
    version: 1, id: 'assets', title: 'Asset Log',
    translations: {
      es: {
        'Asset Log': 'Registro de activos',
        'Create entry': 'Crear entrada',
        'Browse entries': 'Explorar entradas',
        'Item name': 'Nombre del artículo',
        'Count': 'Cantidad',
        'Inspection date': 'Fecha de inspección',
        'Active': 'Activo',
        'chrome.allApps': 'Todas las aplicaciones',
        'entity.createRecord': 'Guardar entrada',
        'entity.search': 'Buscar',
        'entity.filterBy': 'Filtrar por {field}',
        'entity.all': 'Todos',
        'entity.yes': 'Sí',
        'entity.no': 'No',
        'entity.matchingRecord': '{count} registro coincidente',
        'entity.details': 'Detalles',
        'entity.view': 'Ver',
        'entity.recordDetails': 'Detalles del registro',
        'entity.saveRecord': 'Guardar cambios',
        'validation.fieldNumber': '{field} debe ser un número.',
        'validation.entityRevisionConflict': 'El editor está desactualizado.'
      }
    },
    entities: [{
      id: 'items', label: 'Items',
      fields: [
        { id: 'name', label: 'Item name', type: 'text', required: true },
        { id: 'qty', label: 'Count', type: 'number', required: true },
        { id: 'checked', label: 'Inspection date', type: 'date', required: true },
        { id: 'active', label: 'Active', type: 'boolean', required: true }
      ]
    }],
    pages: [{
      id: 'home', title: 'Browse entries',
      blocks: [
        { type: 'entity-form', id: 'create', heading: 'Create entry', entity: 'items' },
        { type: 'entity-list', id: 'list', heading: 'Browse entries', entity: 'items', editable: true,
          columns: ['name', 'qty', 'checked', 'active'], search: ['name'], filters: ['active'] }
      ]
    }]
  }));
  running = await start(apps, data);
  const { url } = running;
  assert.equal((await fetch(url + '/assets/create', {
    method: 'POST', headers: { origin: url },
    body: new URLSearchParams({ name: 'Bomba hidráulica', qty: '1250.5', checked: '2026-12-06', active: 'true' }),
    redirect: 'manual'
  })).status, 303);

  const bad = await fetch(url + '/assets/create', {
    method: 'POST', headers: { origin: url, 'accept-language': 'es' },
    body: new URLSearchParams({ name: 'Bad', qty: 'abc', checked: '2026-12-06', active: 'true' })
  });
  assert.equal(bad.status, 422);
  assert.equal(bad.headers.get('content-language'), 'es');
  assert.match(await bad.text(), /Cantidad debe ser un número/);

  const page = await fetch(url + '/assets', { headers: { 'accept-language': 'es' } });
  assert.equal(page.headers.get('content-language'), 'es');
  const html = await page.text();
  assert.match(html, /<html lang="es">/);
  assert.match(html, /Registro de activos/);
  assert.match(html, /1 registro coincidente/);
  assert.match(html, /1250,5|1\.250,5/);
  assert.match(html, /<td>Sí<\/td>/);
  assert.match(html, /dic/);
  assert.match(html, /Filtrar por Activo/);

  const recordId = JSON.parse(await readFile(join(data, 'entities', 'assets.items.json'), 'utf8'))[0].id;
  const stale = await fetch(url + '/assets/list/' + recordId, {
    method: 'POST', headers: { origin: url, 'accept-language': 'es' },
    body: new URLSearchParams({ name: 'Bomba', qty: '1', checked: '2026-12-06', active: 'false', _sintheto_revision: 'stale' })
  });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /El editor está desactualizado/);
});

test('built-in and flagship themes meet text, control and keyboard focus contrast thresholds', async () => {
  const { createTheme, defaultTheme } = await import('../src/theme.mjs');
  const { starterAppIds } = await import('../src/starter-templates.mjs');
  const { default: flagships } = await import('../examples/flagship-themes.json', { with: { type: 'json' } });
  const starters = await starterAppIds();
  for (const id of starters) assert.ok(Object.hasOwn(flagships, id), 'missing starter theme: ' + id);
  const accents = Object.values(flagships).map(spec => spec.tokens.accent.toLowerCase());
  assert.equal(new Set(accents).size, accents.length, 'starter accents must be distinct');
  assert.ok(!accents.includes(defaultTheme.tokens.accent.toLowerCase()), 'starter accents must stay distinct from default violet');
  const luminance = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const customBrand = {
    base: 'light', typography: 'humanist', density: 'comfortable',
    tokens: {
      canvas: '#f4f7f5', surface: '#ffffff', navigationSurface: '#eef4f0',
      text: '#162019', muted: '#435449', border: '#c5d3c9', inputBorder: '#5d7365',
      accent: '#1e5c3a', accentSurface: '#e5f2ea', accentText: '#14442a', focus: '#1e5c3a', radius: 12
    }
  };
  for (const [name, spec] of Object.entries({ light: 'light', midnight: 'midnight', customBrand, ...flagships })) {
    const { tokens } = createTheme(spec);
    const ratio = (a, b) => {
      const colors = [luminance(tokens[a]), luminance(tokens[b])].sort((a,b) => b-a);
      return (colors[0] + 0.05) / (colors[1] + 0.05);
    };
    for (const [text, bg] of [
      ['text', 'canvas'], ['text', 'surface'], ['text', 'accentSurface'],
      ['muted', 'surface'], ['muted', 'canvas'], ['accent', 'surface'], ['accent', 'canvas'],
      ['accentText', 'accentSurface'], ['accentText', 'surface'], ['accentText', 'canvas'],
      ['successText', 'successSurface'], ['warningText', 'warningSurface'], ['dangerText', 'dangerSurface']
    ]) assert.ok(ratio(text, bg) >= 4.5, name + ': ' + text + ' vs ' + bg);
    for (const color of ['focus', 'inputBorder']) {
      for (const bg of ['canvas', 'surface', 'accentSurface']) assert.ok(ratio(color, bg) >= 3, name + ': ' + color + ' vs ' + bg);
    }
    if (tokens.navigationSurface) {
      assert.ok(ratio('text', 'navigationSurface') >= 4.5, name + ': identity text vs navigation');
      assert.ok(ratio('muted', 'navigationSurface') >= 4.5, name + ': link text vs navigation');
      assert.ok(ratio('focus', 'navigationSurface') >= 3, name + ': focus vs navigation');
    }
  }
});

test('flagship workflows preserve readability and behavior under midnight and custom brand themes', async t => {
  const { createAppServer } = await import('../src/server.mjs');
  const { createMemoryStorage } = await import('../src/preview.mjs');
  const { createBuiltinRegistry } = await import('../src/capabilities/builtins.mjs');
  const { loadStarter } = await import('../src/starter-templates.mjs');
  const { validate } = await import('../src/definition.mjs');
  const customBrand = {
    base: 'light', typography: 'humanist', density: 'comfortable',
    tokens: {
      canvas: '#f4f7f5', surface: '#ffffff', navigationSurface: '#eef4f0',
      text: '#162019', muted: '#435449', border: '#c5d3c9', inputBorder: '#5d7365',
      accent: '#1e5c3a', accentSurface: '#e5f2ea', accentText: '#14442a', focus: '#1e5c3a', radius: 12
    }
  };
  for (const [label, theme, styleMarker] of [
    ['midnight', 'midnight', /style="color-scheme:dark;--sin-canvas:#101525;--sin-surface:#192237;/],
    ['customBrand', customBrand, /data-typography="humanist" data-density="comfortable" style="color-scheme:light;--sin-canvas:#f4f7f5;/]
  ]) {
    const registry = createBuiltinRegistry();
    const storage = createMemoryStorage();
    const apps = new Map();
    for (const starterId of ['purchase-approvals', 'hospital-facilities']) {
      const { definition, fixtures } = await loadStarter(starterId);
      const app = validate(definition, registry);
      apps.set(app.id, app);
      for (const { scope, collection, rows } of fixtures) storage.save(scope, app.id, collection, rows);
    }
    const server = createAppServer({ registry, storage, theme, getDefinitions: () => ({ apps, errors: [] }) });
    const ready = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    t.after(() => new Promise(resolve => server.close(resolve)));
    await ready;
    const origin = 'http://127.0.0.1:' + server.address().port;
    const getHtml = async path => {
      const res = await fetch(origin + path);
      assert.equal(res.status, 200, label + ' GET ' + path);
      return res.text();
    };
    const submitForm = async (path, values) => fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(values), redirect: 'manual'
    });

    const northOverview = await getHtml('/northline');
    assert.match(northOverview, styleMarker);
    assert.match(northOverview, /Approved spend<\/dt><dd>\$17,005\.00<\/dd>/);
    const createdPurchase = await submitForm('/northline/spend', {
      text: 'Theme parity scanner', team: 'Technology', supplier: 'Sample Corp', amount: '5000'
    });
    assert.equal(createdPurchase.status, 303);
    const purchasePath = createdPurchase.headers.get('location').split('#')[0];
    const purchaseDetail = await getHtml(purchasePath);
    assert.match(purchaseDetail, styleMarker);
    assert.match(purchaseDetail, /Status: Escalated review/);
    const northQueue = await getHtml('/northline/requests');
    const approveAction = '/northline/spend/' + purchasePath.split('/').at(-1);
    const approved = await submitForm(approveAction, workflowFields(northQueue, approveAction, {
      current: 'escalated-review', decision: 'approve-escalated', approved: 'yes', decisionReason: 'Verified theme flow'
    }));
    assert.equal(approved.status, 303);
    assert.match(await getHtml('/northline'), /Approved spend<\/dt><dd>\$22,005\.00<\/dd>/);

    const facOverview = await getHtml('/hospital-facilities');
    assert.match(facOverview, styleMarker);
    assert.match(facOverview, /Awaiting release review<\/dt><dd>1<\/dd>/);
    const board = await getHtml('/hospital-facilities/equipment?availability-board.q=LC-042');
    assert.match(board, styleMarker);
    assert.match(board, /<td>On hold<\/td>/);
    const releasePath = '/hospital-facilities/repairs/51000000-0000-4000-8000-000000000002';
    const facQueue = await getHtml('/hospital-facilities/queue');
    assert.equal((await submitForm(releasePath, workflowFields(facQueue, releasePath, {
      current: 'release-review', next: 'released', approved: 'yes'
    }))).status, 303);
    assert.match(await getHtml('/hospital-facilities/equipment?availability-board.q=LC-042'), /<td>Available<\/td>/);
  }
});
