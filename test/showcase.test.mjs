import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const cliPath = new URL('../src/cli.mjs', import.meta.url).pathname;
test('one showcase serves the Northline and Facilities flagship workflows with independent fixtures', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-showcase-'));
  const child = spawn(process.execPath, [cliPath, 'showcase', '--port', '0'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit'); child.kill(); await done;
    }
    try { assert.deepEqual(await readdir(root), []); }
    finally { await rm(root, { recursive: true, force: true }); }
  });
  const origin = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error('Showcase did not start')), 5000);
    child.stdout.on('data', chunk => {
      output += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (found) { clearTimeout(timeout); resolve(found[0]); }
    });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', code => { clearTimeout(timeout); reject(new Error('Showcase exited: ' + code)); });
  });
  const get = async route => {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = async (route, values) => {
    const response = await fetch(origin + route, { method: 'POST', body: new URLSearchParams(values),
      headers: { origin }, redirect: 'manual' });
    await response.text();
    return response.status;
  };
  const home = await get('/');
  assert.match(home, /Explore flagship demos/);
  assert.match(home, /href="\/hospital-facilities">Open Facilities Desk/);
  assert.match(home, /href="\/northline">Open Northline/);
  const directory = home.match(/<ul class="app-grid">([\s\S]*?)<\/ul>/)?.[1];
  assert.match(directory, /href="\/directory"/);
  assert.match(directory, /href="\/northline"/);
  assert.match(directory, /href="\/hospital-facilities"/);
  const overview = await get('/northline');
  assert.match(overview, /class="app-body workspace-app"/);
  assert.match(overview, /Requests in register<\/dt><dd>6<\/dd>/);
  assert.match(overview, /Awaiting a decision<\/dt><dd>3<\/dd>/);
  assert.match(overview, /Approved spend<\/dt><dd>\$3,615\.00<\/dd>/);
  const register = await get('/northline/register');
  assert.match(register, /workflow-register-table/);
  assert.match(register, /workflow-register-cards/);
  assert.match(register, /Vehicle safety inspection kits/);
  assert.equal(await post('/northline/spend', { text: 'Invalid', team: 'Not an option', supplier: 'Synthetic', amount: '1' }), 422);
  const supplier = 'Example Supplier <test>';
  assert.equal(await post('/northline/spend', { text: 'Storage crates', team: 'Facilities', supplier, amount: '4999' }), 303);
  assert.equal(await post('/northline/spend', { text: 'Inventory scanners', team: 'Technology', supplier, amount: '5000' }), 303);
  const queue = await get('/northline/requests');
  assert.match(queue, /<strong>Storage crates<\/strong><span class="record-state">Standard review/);
  assert.match(queue, /<strong>Inventory scanners<\/strong><span class="record-state">Escalated review/);
  const details = await get('/northline/register');
  const link = details.match(/href="(\/northline\/purchase\/[0-9a-f-]{36})">Inventory scanners/)[1];
  const id = link.split('/').at(-1);
  assert.match(await get(link), /Example Supplier &lt;test&gt;/);
  assert.equal(await post('/northline/spend/' + id, { current: 'escalated-review', next: 'approved' }), 422);
  assert.equal(await post('/northline/spend/' + id, { current: 'escalated-review', next: 'approved', approved: 'yes' }), 303);
  assert.match(await get(link), /Status: Approved/);
  assert.match(await get('/northline'), /Approved spend<\/dt><dd>\$8,615\.00<\/dd>/);

  const hospital = '/hospital-facilities';
  const board = hospital + '/equipment?availability-board.search=LC-042';
  assert.match(await get(hospital), /Awaiting release review<\/dt><dd>1<\/dd>/);
  const onHold = await get(board);
  assert.match(onHold, /Linen cart · LC-042/);
  assert.match(onHold, /<td>On hold<\/td>/);
  assert.match(onHold, /entity-mobile-cards/);
  const workOrder = hospital + '/repairs/51000000-0000-4000-8000-000000000002';
  assert.equal(await post(workOrder, { current: 'release-review', next: 'released' }), 422);
  assert.equal(await post(workOrder, { current: 'release-review', next: 'released', approved: 'yes' }), 303);
  assert.match(await get(board), /<td>Available<\/td>/);
  assert.match(await get(hospital), /Awaiting release review<\/dt><dd>0<\/dd>/);
  assert.match(await get(hospital + '/history'), /LC-042: Worn caster/);
  assert.match(await get('/northline'), /Approved spend<\/dt><dd>\$8,615\.00<\/dd>/);
});
