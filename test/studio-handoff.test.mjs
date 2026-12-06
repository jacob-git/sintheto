import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio', handoff = studio + '/handoff';
const unwrap = html => JSON.parse(html.match(/<code id="handoff-request">([\s\S]*?)<\/code>/)[1]
  .replace(/&(?:quot|#39|lt|gt|amp);/g, code => ({ '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' })[code]));
const token = html => html.match(/name="token" value="([^"]+)"/)[1];

test('Studio can exchange and approve a portable authoring request without calling a provider', async t => {
  let providerCalls = 0;
  const server = createStudioServer({ propose: () => { providerCalls++; throw new Error('Unexpected provider call'); } });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(origin + path);
  const post = (path, entries, otherOrigin = origin) => {
    const body = path.endsWith('/response') ? new FormData() : new URLSearchParams();
    for (const [key, value] of Object.entries(entries)) body.set(key, value);
    return fetch(origin + path, { method: 'POST', headers: { origin: otherOrigin }, body, redirect: 'manual' });
  };
  const page = async () => (await get(handoff)).text();
  const payload = async (revision, mode, goal) => {
    assert.equal((await post(handoff, { revision, mode, goal })).status, 303);
    const html = await page();
    return { html, request: unwrap(html), key: token(html) };
  };
  const send = (revision, key, response) => post(handoff + '/response', { revision, token: key, response: JSON.stringify(response) });
  const accept = (revision, key) => post(handoff + '/accept', { revision, token: key });
  const current = async () => (await get(studio + '/export')).json();
  assert.match(await (await get(studio)).text(), /Use your own AI chat/);
  assert.equal((await post(handoff, { revision: '0', mode: 'create', goal: 'No outside form' }, 'https://example.test')).status, 403);
  const [goal, title] = ['Create a <club> announcement.', 'Club'];
  const creation = await payload('0', 'create', goal);
  assert.match(creation.html, /Sintheto sends nothing/);
  assert.match(creation.html, /&lt;club&gt;/);
  assert.equal(creation.request.goal, goal);
  assert.equal(creation.request.base, null);
  assert.equal(creation.request.mode, 'create');
  assert.ok(creation.request.catalog.capabilities.some(cap => cap.type === 'text'));
  assert.ok(creation.request.responseContract.draft);
  assert.equal((await get('/__sintheto/get-started/copy.js')).status, 200);
  const blueprint = { version: 1, id: 'club', title,
    blocks: [{ type: 'text', heading: 'Welcome', body: 'Starts Saturday.' }] };
  const validated = await send('0', creation.key, { kind: 'draft', baseFingerprint: null, definition: blueprint });
  assert.equal(validated.status, 200);
  const review = await validated.text();
  assert.match(review, /The editor has not changed/);
  assert.equal((await get(studio + '/export')).status, 404);
  assert.equal((await accept('0', creation.key)).status, 409);
  assert.equal((await accept('0', token(review))).status, 303);
  assert.deepEqual(await current(), blueprint);
  assert.match(await (await get('/club')).text(), /Starts Saturday/);

  const edit = await payload('1', 'edit', 'Change the start day to Sunday.');
  assert.deepEqual(edit.request.base, blueprint);
  const changed = structuredClone(blueprint);
  changed.blocks[0].body = 'Starts Sunday.';
  const wrongFingerprint = await send('1', edit.key, { kind: 'draft', baseFingerprint: 'old', definition: changed });
  assert.equal(wrongFingerprint.status, 422);
  assert.match(await wrongFingerprint.text(), /does not match the current base definition/);
  const blocked = await send('1', token(await page()), { kind: 'unsupported', reason: 'Missing <calendar> capability.' });
  assert.equal(blocked.status, 422);
  assert.match(await blocked.text(), /Missing &lt;calendar&gt; capability\.[\s\S]*Clarify the goal/);
  const unsupported = structuredClone(changed);
  unsupported.blocks = [{ type: 'payments' }];
  const invalid = await send('1', token(await page()), { kind: 'draft', baseFingerprint: edit.request.baseFingerprint, definition: unsupported });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /unsupported block type/);
  const valid = await send('1', token(await page()), { kind: 'draft', baseFingerprint: edit.request.baseFingerprint, definition: changed });
  assert.equal(valid.status, 200);
  const validPage = await valid.text();
  assert.match(validPage, /Starts Saturday\.<\/code> → <code>Starts Sunday\./);
  assert.deepEqual(await current(), blueprint);
  assert.equal((await accept('1', token(validPage))).status, 303);
  assert.deepEqual(await current(), changed);

  const waiting = await payload('2', 'edit', 'Update the site title.');
  assert.equal((await post(studio + '/edit', { revision: '2', title: 'Updated in another tab' })).status, 303);
  const stale = await send('2', waiting.key, { kind: 'draft', baseFingerprint: waiting.request.baseFingerprint, definition: changed });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /Prepare a new request/);
  assert.equal((await current()).title, 'Updated in another tab');
  assert.equal(providerCalls, 0);
});
