import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const preview = '/__sintheto/preview';
const cliPath = new URL('../src/cli.mjs', import.meta.url);

test('Studio CLI launches the no-JSON browser flow: create, edit, preview, export and reimport', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-studio-'));
  const child = spawn(process.execPath, [cliPath.pathname, 'studio', '--port', '0'],
    { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit'); child.kill(); await exit;
    }
    assert.deepEqual(await readdir(root), []);
    await rm(root, { recursive: true, force: true });
  });
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Studio did not start')), 5000);
    let text = '';
    child.stdout.on('data', chunk => {
      text += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(text);
      if (found) { clearTimeout(timer); resolve(found[0]); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Studio exited: ' + code)); });
  });
  const get = async path => await (await fetch(base + path)).text();
  const post = (path, body, origin = base) => fetch(base + path, { method: 'POST', body, headers: { origin }, redirect: 'manual' });
  const form = (action, input, origin) => post(studio + action, new URLSearchParams(input), origin);
  const home = await get(studio);
  assert.match(home, /Sintheto Studio/);
  assert.match(home, /No draft yet/);
  assert.match(home, /type="file" accept="\.json,application\/json"/);
  assert.equal((await fetch(base + preview)).status, 404);
  const create = await form('/draft', { revision: '0', goal: 'Create an approval tracker called “Equipment Requests” for “Equipment needed”' });
  assert.equal(create.status, 303);
  assert.equal(create.headers.get('location'), studio);
  const draft = await get(studio);
  assert.match(draft, /<h2>Equipment Requests<\/h2>/);
  assert.match(draft, /Open preview/);
  assert.doesNotMatch(draft, /"blocks"/);
  const edit = await form('/edit', { revision: '1', title: 'Gear Desk', fieldLabel: 'Which gear?' });
  assert.equal(edit.status, 303);
  const stale = await form('/edit', { revision: '1', title: 'Stale title' });
  assert.equal(stale.status, 409);
  const rejected = await form('/draft', { revision: '2', goal: 'Send an email after checkout' });
  assert.equal(rejected.status, 422);
  assert.match(await rejected.text(), /offline author supports/);
  const foreign = await form('/edit', { revision: '2', title: 'Foreign' }, 'http://example.test');
  assert.equal(foreign.status, 403);

  const review = await get(preview + '?device=phone');
  assert.match(review, /Back to Studio/);
  assert.match(review, /Phone app preview/);
  assert.match(review, /<details><summary>Blueprint changes/);
  assert.match(review, /<pre>Gear Desk<\/pre>/);
  assert.match(await get('/equipment-requests'), /Which gear\?/);
  const sample = await post('/equipment-requests/requests', new URLSearchParams({ text: 'Sample for preview' }));
  assert.equal(sample.status, 303);
  assert.match(await get('/equipment-requests'), /Sample for preview/);

  const download = await fetch(base + studio + '/export');
  assert.match(download.headers.get('content-disposition'), /attachment; filename="equipment-requests.json"/);
  const exported = await download.text();
  assert.equal(JSON.parse(exported).title, 'Gear Desk');
  assert.doesNotMatch(exported, /Sample for preview/);

  const newDraft = await form('/draft', { revision: '2', goal: 'Create a website called "Club" with "Practice is Saturday."' });
  assert.equal(newDraft.status, 303);
  const editPage = await form('/edit', { revision: '3', title: 'Club', copy: 'Practice is Sunday.' });
  assert.equal(editPage.status, 303);
  assert.match(await get('/club'), /Practice is Sunday/);

  const upload = new FormData();
  upload.set('revision', '4');
  upload.set('blueprint', new File([exported], 'equipment-requests.json', { type: 'application/json' }));
  const imported = await post(studio + '/import', upload);
  assert.equal(imported.status, 303);
  assert.match(await get(studio), /<h2>Gear Desk<\/h2>/);
  assert.doesNotMatch(await get('/equipment-requests'), /Sample for preview/);
});

test('Studio rejects imported source, disabled capabilities, and oversized files', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const [data, message] of [
    ['export default <div />', /not valid JSON/],
    [JSON.stringify({ version: 1, id: 'hidden', title: 'Hidden', blocks: [{ type: 'connector-table' }] }), /unsupported block type/],
    ['x'.repeat(129 * 1024), /up to 128 KiB/]
  ]) {
    const form = new FormData();
    form.set('revision', '0');
    form.set('blueprint', new File([data], 'sample.json'));
    const res = await fetch(base + studio + '/import', { method: 'POST', headers: { origin: base }, body: form });
    assert.equal(res.status, 422);
    const html = await res.text();
    assert.match(html, message);
    assert.match(html, /No draft yet/);
  }
});
