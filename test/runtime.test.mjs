import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

async function start(directory, dataDirectory) {
  const child = spawn(process.execPath, ['src/cli.mjs', 'serve', directory, '--port', '0', '--data-dir', dataDirectory], {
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
    const allowed = await post(running.url, approvedPath, { current: 'submitted', next: 'approved' });
    assert.equal(allowed.status, 303);
    assert.match((await get(running.url, '/requests')).html, /Projector &lt;portable&gt;<\/strong> <span>· Approved/);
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
    assert.match(queued, /Saturday helper<\/strong> <span>· Waitlisted/);
    const path = '/volunteers/signups/' + requestId(queued, 'volunteers', 'signups');
    assert.equal((await post(running.url, path, { current: 'waitlisted', next: 'confirmed' })).status, 303);
    assert.equal((await post(running.url, path, { current: 'confirmed', next: 'checked-in' })).status, 303);
    assert.match((await get(running.url, '/volunteers')).html, /Saturday helper<\/strong> <span>· Checked in/);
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
    assert.match((await get(running.url, '/requests')).html, /Projector &lt;portable&gt;<\/strong> <span>· Approved/);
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
  await post(url, '/review/items/' + id, { current: 'received', next: 'reviewed' });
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
});
