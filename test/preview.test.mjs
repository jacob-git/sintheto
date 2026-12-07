import { workflowFields } from '../scripts/workflow-form-fixture.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { compareBlueprints, createDraftPreviewServer, createPreviewWorkspace } from '../src/preview.mjs';

async function listen(server) {
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  return 'http://127.0.0.1:' + server.address().port;
}
const stop = server => new Promise(resolve => server.close(resolve));
function post(origin, route, values, from = origin) {
  return fetch(origin + route, { method: 'POST', body: new URLSearchParams(values),
    headers: { origin: from }, redirect: 'manual' });
}
const appPage = origin => fetch(origin + '/onboarding');

test('preview CLI compares the draft, simulates workflow receipts, and does not touch the live app', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-preview-'));
  const original = JSON.parse(await readFile('apps/onboarding.json', 'utf8'));
  const draft = structuredClone(original);
  draft.title = 'Device Review <draft>';
  draft.blocks[1].durable.timers[0].delayMs = 100;
  const directory = join(root, 'live'), dataDirectory = join(root, 'data');
  const draftPath = join(root, 'draft.json'), basePath = join(directory, 'onboarding.json');
  await mkdir(directory);
  await writeFile(basePath, JSON.stringify(original));
  await writeFile(draftPath, JSON.stringify(draft));
  const live = createAppServer({ directory, dataDirectory });
  const liveUrl = await listen(live);
  const before = await post(liveUrl, '/onboarding/provision', { text: 'Live test device' });
  assert.equal(before.status, 303);
  await before.text();
  const originalFiles = await readdir(dataDirectory);
  const originalRecords = await readFile(join(dataDirectory, 'onboarding.provision.json'), 'utf8');

  const child = spawn(process.execPath, ['src/cli.mjs', 'preview', draftPath, '--base', basePath, '--port', '0'], {
    cwd: process.cwd(), stdio: ['ignore', 'pipe', 'inherit']
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await stop(live);
    await rm(root, { recursive: true, force: true });
  });
  const reviewUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview did not start')), 5000);
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      const match = /http:\/\/127\.0\.0\.1:\d+\/__sintheto\/preview/.exec(output);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('preview exited: ' + code)); });
  });
  const previewUrl = new URL(reviewUrl).origin;
  const desktop = await fetch(reviewUrl);
  assert.match(desktop.headers.get('content-security-policy'), /frame-src 'self'/);
  const review = await desktop.text();
  assert.match(review, /class="desktop" title="Desktop app preview"/);
  assert.match(review, /sandbox="allow-forms allow-same-origin" src="\/onboarding"/);
  assert.match(review, /Changed: title/);
  assert.match(review, /Before<\/strong><pre>Device Onboarding/);
  assert.match(review, /After<\/strong><pre>Device Review &lt;draft&gt;/);
  assert.match(await (await fetch(reviewUrl + '?device=phone')).text(), /class="phone" title="Phone app preview"/);

  const iframe = await appPage(previewUrl);
  assert.match(iframe.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  const seeded = await iframe.text();
  assert.match(seeded, /Sample request \(preview only\)/);
  assert.doesNotMatch(seeded, /Live test device/);
  const submit = await post(previewUrl, '/onboarding/provision', { text: 'Preview test device' });
  assert.equal(submit.status, 303);
  await submit.text();
  const withNew = await (await appPage(previewUrl)).text();
  const links = [...withNew.matchAll(/action="\/onboarding\/provision\/([0-9a-f-]{36})"/g)];
  assert.equal(links.length, 2);
  const action = '/onboarding/provision/' + links.at(-1)[1];
  const fields = workflowFields(withNew, action, { current: 'approval', next: 'hold', approved: 'yes' });
  const otherOrigin = await post(previewUrl, action, fields, liveUrl);
  assert.equal(otherOrigin.status, 403);
  await otherOrigin.text();
  const approved = await post(previewUrl, action, fields);
  assert.equal(approved.status, 303);
  await approved.text();
  let after = '';
  for (let i = 0; i < 30; i++) {
    after = await (await appPage(previewUrl)).text();
    if (after.includes('Receipt written')) break;
    await wait(75);
  }
  assert.match(after, /Preview test device<\/strong><span class="record-state">Ready/);
  assert.match(after, /Receipt written/);
  assert.equal(await readFile(join(dataDirectory, 'onboarding.provision.json'), 'utf8'), originalRecords);
  assert.deepEqual(await readdir(dataDirectory), originalFiles);
  const livePage = await appPage(liveUrl);
  assert.match(livePage.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.doesNotMatch(await livePage.text(), /Preview test device/);
  assert.equal((await fetch(liveUrl + '/__sintheto/preview')).status, 404);
  assert.deepEqual((await readdir(root)).sort(), ['data', 'draft.json', 'live']);

  const fresh = createDraftPreviewServer({ draft, base: original });
  const freshUrl = await listen(fresh);
  try { assert.doesNotMatch(await (await appPage(freshUrl)).text(), /Preview test device|Receipt written/); }
  finally { await stop(fresh); }
});

test('draft preview rejects live storage flags and capabilities outside its built-in set', async () => {
  const invalid = spawnSync(process.execPath, ['src/cli.mjs', 'preview', 'apps/website.json', '--data-dir', './.sintheto'], { encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  const outside = { version: 1, id: 'test', title: 'Test', blocks: [{ type: 'connector-table' }] };
  assert.throws(() => createDraftPreviewServer({ draft: outside }), /unsupported block type/);
  const diff = compareBlueprints({ added: 'old', removed: true }, { added: 'new', other: [1] });
  assert.deepEqual(diff.entries.map(change => change.kind), ['Changed', 'Removed', 'Added']);
});

test('generated preview requests use the runtime submission rules and explain rejected samples', async t => {
  const draft = JSON.parse(await readFile('apps/northline.json', 'utf8'));
  const rejected = structuredClone(draft.pages.find(page => page.id === 'requests').blocks.find(block => block.type === 'workflow'));
  rejected.id = 'larger';
  rejected.heading = 'Large requests only';
  delete rejected.intakePage; delete rejected.detailPage;
  rejected.events.created.unshift({
    type: 'require', when: { op: 'gte', field: 'amount', value: 5000 },
    message: 'Use a larger <example> amount.'
  });
  draft.pages.push({ id: 'larger-queue', title: 'Large queue', blocks: [rejected] });
  const server = createDraftPreviewServer({ draft });
  const origin = await listen(server);
  t.after(() => stop(server));

  const get = async route => (await fetch(origin + route)).text();
  const queue = await get('/northline/requests');
  assert.match(queue, /Sample request \(preview only\)<\/a><\/strong><span class="record-state">Standard review/);
  assert.doesNotMatch(queue, /New request<\/span>/);
  const register = await get('/northline/register');
  const sample = register.match(/href="(\/northline\/purchase\/[a-f0-9-]+)">Sample request/)[1];
  assert.match(await get(sample), /Decision history[\s\S]*Submitted[\s\S]*Standard review/);
  assert.doesNotMatch(await get('/northline/larger-queue'), /Sample request \(preview only\)/);
  assert.match(await get('/__sintheto/preview'), /Sample rows not added \(1\)[\s\S]*Use a larger &lt;example&gt; amount/);
  const result = await post(origin, '/northline/larger', { text: 'Manual sample', team: 'Facilities', supplier: 'Example', amount: '5000' });
  assert.equal(result.status, 303);
  assert.match(await get('/northline/larger-queue'), /Manual sample<\/strong><span class="record-state">Escalated review/);
});

test('preview samples require a valid related record and preserve explicit fixture collections', async t => {
  const draft = JSON.parse(await readFile('apps/hospital-facilities.json', 'utf8'));
  const workspace = createPreviewWorkspace();
  workspace.replace(draft);
  const server = workspace.runtime();
  const origin = await listen(server);
  t.after(() => stop(server));
  const get = async route => (await fetch(origin + route)).text();
  const queue = '/hospital-facilities/queue';
  assert.doesNotMatch(await get(queue), /Sample request \(preview only\)/);
  assert.match(await get('/__sintheto/preview'), /Sample rows not added \(1\)[\s\S]*Equipment is required/);

  const fixtures = [{ scope: 'entity', collection: 'equipment',
    rows: [{ id: 'fixture-chair', values: { name: 'Fictional chair', tag: 'QA-23', unit: 'West', location: 'Store' } }] }];
  workspace.replace(draft, undefined, fixtures);
  assert.match(await get(queue), /Sample request \(preview only\)<\/strong><span class="record-state">Reported/);
  const board = await get('/hospital-facilities/equipment');
  assert.match(board, /QA-23[\s\S]*On hold/);
  assert.doesNotMatch(await get('/__sintheto/preview'), /Sample rows not added/);

  workspace.replace(draft, undefined, [...fixtures, { scope: 'workflow', collection: 'repairs', rows: [] }]);
  assert.doesNotMatch(await get(queue), /Sample request \(preview only\)/);
  assert.match(await get('/hospital-facilities/equipment'), /QA-23[\s\S]*Available/);
});

test('opt-in connector rehearsal renders both outcomes without enabling live operations', async t => {
  const draft = JSON.parse(await readFile('examples/mock-catalog/apps/equipment.json', 'utf8'));
  const block = draft.blocks[0];
  block.heading = 'Equipment <fixture>';
  draft.blocks = [{ type: 'layout', mode: 'stack', blocks: [block] }];

  assert.throws(() => createDraftPreviewServer({ draft }), /unsupported block type/);
  const workspace = createPreviewWorkspace({ rehearseIntegrations: true });
  workspace.replace(draft);
  const operation = workspace.registry.getConnector('demo-catalog').operations.list;
  assert.throws(() => operation.run({ catalog: 'equipment' }), /disabled in preview/);
  const server = workspace.runtime();
  const origin = await listen(server);
  t.after(() => stop(server));
  const html = await (await fetch(origin + '/__sintheto/preview?device=phone')).text();
  assert.match(html, /class="phone"/);
  assert.match(html, /Available · fictional rows[\s\S]*Projector[\s\S]*Unavailable · simulated failure[\s\S]*Catalog data is unavailable/);
  assert.match(html, /Equipment &lt;fixture&gt;/);
  const frame = await (await fetch(origin + '/equipment-catalog')).text();
  assert.match(frame, /<td>Projector<\/td>/);
  assert.doesNotMatch(frame, /Catalog data is unavailable/);
  for (const patch of [{ connector: 'real-catalog' }, { operation: 'real-operation' }, { input: { catalog: 'https://example.invalid' } }]) {
    const invalid = { ...draft, blocks: [{ ...block, ...patch }] };
    assert.throws(() => workspace.replace(invalid), /not installed|invalid field catalog/);
  }
  assert.deepEqual(workspace.current(), draft);
  assert.equal(spawnSync(process.execPath, ['src/cli.mjs', 'catalog', '--rehearse-integrations']).status, 1);
});

test('preview CLI applies starter themes only for shipped starter files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-preview-theme-'));
  const customPath = join(root, 'resource-hub.json');
  await writeFile(customPath, await readFile('examples/templates/resource-hub.json', 'utf8'));
  const launch = async file => {
    const child = spawn(process.execPath, ['src/cli.mjs', 'preview', file, '--port', '0'], {
      cwd: process.cwd(), stdio: ['ignore', 'pipe', 'inherit']
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }
    });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('preview did not start')), 5000);
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('preview exited: ' + code)); });
    });
  };
  t.after(() => rm(root, { recursive: true, force: true }));

  const starterUrl = await launch('examples/templates/resource-hub.json');
  assert.match(await (await fetch(starterUrl + '/__sintheto/preview')).text(), /--sin-accent:#5234bc/);
  assert.match(await (await fetch(starterUrl + '/resource-hub')).text(), /data-typography="editorial"[^>]+--sin-accent:#7a5311/);

  const customUrl = await launch(customPath);
  assert.match(await (await fetch(customUrl + '/resource-hub')).text(), /data-typography="system"[^>]+--sin-accent:#5234bc/);
});
