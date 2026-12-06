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
    [JSON.stringify({ version: 1, id: 'hidden', title: 'Hidden', blocks: [{ type: 'connector-table' }] }), /does not have the “connector-table” capability/],
    ['x'.repeat(129 * 1024), /up to 128 KiB/]
  ]) {
    const form = new FormData();
    form.set('revision', '0');
    form.set('blueprint', new File([data], 'sample.json'));
    const res = await fetch(base + studio + '/import', { method: 'POST', headers: { origin: base }, body: form });
    assert.equal(res.status, 422);
    const html = await res.text();
    assert.match(html, message);
    if (/not valid JSON|up to 128 KiB/.test(html)) assert.match(html, /href="#studio-import">Choose another file/);
    else assert.match(html, /type<\/code>|Replace with text/);
    assert.match(await (await fetch(base + studio)).text(), /No draft yet/);
  }
});

test('Studio repairs a title, a disabled component, and broken links before activating an import', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const repair = studio + '/repair';
  const post = (route, body, origin = base) => fetch(base + route, {
    method: 'POST', headers: { origin }, body, redirect: 'manual'
  });
  assert.equal((await post(studio + '/template', new URLSearchParams({ revision: '0', template: 'resource-hub' }))).status, 303);
  const currentTitle = async () => (await (await fetch(base + studio + '/export')).json()).title;
  const originalTitle = await currentTitle();
  const candidate = { version: 1, id: 'repair-demo', entities: [
    { id: 'assets', label: 'Assets', fields: [{ id: 'name', label: 'Name', type: 'text' }] },
    { id: 'sites', label: 'Sites', fields: [{ id: 'asset', label: 'Asset', type: 'reference', target: 'missing' }] }
  ], pages: [
    { id: 'home', title: 'Overview', blocks: [{ type: 'operations-overview', eyebrow: 'Work', heading: 'Overview',
      body: 'Check the list', entitySource: 'assets', links: [{ page: 'missing', label: 'Help' }], metrics: [{ label: 'Assets' }] }] },
    { id: 'help', title: 'Help', blocks: [{ type: 'layout', mode: 'stack', blocks: [{ type: 'connector-table' }] }] }
  ] };
  const upload = (definition, revision = '1') => {
    const data = new FormData();
    data.set('revision', revision);
    data.set('blueprint', new File([JSON.stringify(definition)], 'repair-demo.json'));
    return post(studio + '/import', data);
  };
  const tokenOf = html => html.match(/name="token" value="([^"]+)"/)?.[1];
  const screen = async () => (await fetch(base + repair)).text();
  const fix = (token, value, operation = 'fix') =>
    post(repair, new URLSearchParams({ token, operation, ...(value === undefined ? {} : { value }) }));
  const invalid = await upload(candidate);
  assert.equal(invalid.status, 422);
  let page = await invalid.text();
  assert.match(page, /app\.title/);
  assert.match(page, /<label for="repair-value">Title/);
  let token = tokenOf(page);
  assert.equal((await post(repair, new URLSearchParams({ token, operation: 'fix', value: 'Foreign' }), 'http://example.test')).status, 403);
  assert.equal((await fix(token, undefined, 'open')).status, 422);
  assert.equal((await fix(token, ' ')).status, 422);
  assert.equal((await fix(token, 'Repaired equipment desk')).status, 303);
  assert.equal((await fix(token, 'Stale tab')).status, 409);
  page = await screen();
  assert.match(page, /entities\[1\]\.fields\[0\]\.target/);
  assert.match(page, /<label for="repair-value">Related record type/);
  assert.equal((await fix(tokenOf(page), 'assets')).status, 303);
  page = await screen();
  assert.match(page, /pages\[1\]\.blocks\[0\]\.blocks\[0\]\.type/);
  assert.match(page, /Replace with text/);
  assert.equal((await fix(tokenOf(page))).status, 303);
  page = await screen();
  assert.match(page, /pages\[0\]\.blocks\[0\]\.links\[0\]\.page/);
  assert.match(page, /<option value="help">Help<\/option>/);
  assert.equal((await fix(tokenOf(page), 'missing')).status, 422);
  assert.equal((await fix(tokenOf(page), 'help')).status, 303);
  assert.equal(await currentTitle(), originalTitle);
  assert.equal((await fetch(base + '/repair-demo')).status, 404);
  page = await screen();
  assert.match(page, /Blueprint passed validation/);
  assert.match(page, /Review the repair diff[\s\S]*entities \/ #2 \/ fields \/ #1 \/ target[\s\S]*<code>missing<\/code> → <code>assets<\/code>/);
  assert.match(page, /links \/ #1 \/ page[\s\S]*<code>missing<\/code> → <code>help<\/code>/);
  assert.equal((await fix(tokenOf(page), undefined, 'open')).status, 303);
  assert.equal(await currentTitle(), 'Repaired equipment desk');
  assert.match(await (await fetch(base + '/repair-demo')).text(), /href="\/repair-demo\/help">Help/);
  assert.match(await (await fetch(base + '/repair-demo/help')).text(), /Component unavailable/);
  assert.equal((await fetch(base + repair)).status, 409);

  const unsupported = await upload({ ...candidate, title: 'Future blueprint', version: 2 }, '2');
  assert.equal(unsupported.status, 422);
  const versionIssue = await unsupported.text();
  assert.match(versionIssue, /Studio imports version 1 blueprints/);
  assert.match(versionIssue, /app\.version/);
  assert.doesNotMatch(versionIssue, /name="token"/);
  assert.equal(await currentTitle(), 'Repaired equipment desk');
});

async function modelStudio(t, options) {
  const server = createStudioServer(options);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    get: path => fetch(base + path),
    send: (action, goal, revision = '0', origin = base) => fetch(base + studio + action, {
      method: 'POST', redirect: 'manual', headers: { origin },
      body: new URLSearchParams({ revision, goal })
    })
  };
}

test('only an explicit Studio model action sends a goal and the catalog to a configured host', async t => {
  const noProvider = await modelStudio(t);
  assert.doesNotMatch(await (await noProvider.get(studio)).text(), /Create with configured model/);
  assert.equal((await noProvider.send('/model-draft', 'Route incoming requests')).status, 404);

  const calls = [];
  const host = await modelStudio(t, { propose(request, { signal }) {
    calls.push(request);
    assert.equal(signal.aborted, false);
    if (request.goal === 'Charge a credit card') return { kind: 'unsupported', reason: 'Payments are not installed.' };
    if (request.goal === 'Invalid response') {
      return { kind: 'draft', baseFingerprint: null, definition: { version: 1, id: 'broken', title: 'Broken', blocks: [{ type: 'not-installed' }] } };
    }
    return { kind: 'draft', baseFingerprint: null, definition: {
      version: 1, id: 'community-board', title: 'Community Board',
      blocks: [{ type: 'text', heading: 'Community Board', body: 'Repair workshop this Sunday.' }]
    } };
  } });
  const home = await (await host.get(studio)).text();
  assert.match(home, /Create with configured model/);
  assert.match(home, /sends this prompt and the runtime capabilities/);
  assert.equal((await host.send('/model-draft', 'Foreign call', '0', 'http://example.com')).status, 403);
  assert.equal((await host.send('/draft', 'Create a website called "Club" with "Saturday"')).status, 303);
  assert.equal(calls.length, 0);
  assert.equal((await host.send('/model-draft', 'Draft a community events board')).status, 409);
  assert.equal(calls.length, 0);
  const missing = await host.send('/model-draft', 'Charge a credit card', '1');
  assert.equal(missing.status, 422);
  assert.match(await missing.text(), /Payments are not installed/);
  const invalid = await host.send('/model-draft', 'Invalid response', '1');
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /unsupported block type/);
  assert.equal((await host.get('/community-board')).status, 404);
  assert.match(await (await host.get('/club')).text(), /Saturday/);
  assert.equal((await host.send('/model-draft', 'Draft a community events board', '1')).status, 303);
  assert.match(await (await host.get('/community-board')).text(), /Repair workshop this Sunday/);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map(request => request.goal), ['Charge a credit card', 'Invalid response', 'Draft a community events board']);
  assert.ok(calls.every(request => request.mode === 'create' && request.base === null && request.catalog.capabilities.some(x => x.type === 'text')));
});

test('Studio aborts slow model calls and does not show provider failure details', async t => {
  let modelSignal;
  const host = await modelStudio(t, { modelTimeoutMs: 25, propose(request, { signal }) {
    modelSignal = signal;
    if (request.goal === 'Failure') throw new Error('provider diagnostic containing a secret');
    return new Promise(() => {});
  } });
  const timeout = await host.send('/model-draft', 'Too slow');
  assert.equal(timeout.status, 422);
  assert.equal(modelSignal.aborted, true);
  assert.match(await timeout.text(), /did not respond successfully/);
  const failure = await host.send('/model-draft', 'Failure');
  assert.equal(failure.status, 422);
  const html = await failure.text();
  assert.doesNotMatch(html, /containing a secret/);
  assert.match(html, /No draft yet/);
  assert.equal((await host.send('/draft', 'Create a website called "Club" with "Saturday"')).status, 303);
});

test('an offline draft can supersede a model in progress without being overwritten', async t => {
  const started = Promise.withResolvers();
  const result = Promise.withResolvers();
  const host = await modelStudio(t, { propose() { started.resolve(); return result.promise; } });
  const model = host.send('/model-draft', 'Slow draft');
  await started.promise;
  assert.equal((await host.send('/model-draft', 'Another draft')).status, 409);
  assert.equal((await host.send('/draft', 'Create a website called "Club" with "Saturday"')).status, 303);
  result.resolve({ kind: 'draft', baseFingerprint: null, definition: {
    version: 1, id: 'late', title: 'Late draft', blocks: [{ type: 'text', heading: 'Late', body: 'Too late' }]
  } });
  assert.equal((await model).status, 409);
  assert.match(await (await host.get('/club')).text(), /Saturday/);
  assert.equal((await host.get('/late')).status, 404);
});
