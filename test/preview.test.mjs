import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { compareBlueprints, createDraftPreviewServer } from '../src/preview.mjs';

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
  const fields = { current: 'approval', next: 'hold', approved: 'yes' };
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
