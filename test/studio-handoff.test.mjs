import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAppServer } from '../src/server.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { loadSampleBlueprints } from '../src/sample-blueprints.mjs';
import { mountShowcaseStudio, createStudioServer } from '../src/studio.mjs';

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

test('Northline remix starts from the shared starter, checks migrations, and reviews one exact change', async t => {
  const directory = fileURLToPath(new URL('../apps/', import.meta.url));
  const server = createAppServer({ directory, storage: createMemoryStorage(), mountStudio: listener => mountShowcaseStudio(listener),
    sharedBlueprints: await loadSampleBlueprints(directory) });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(origin + path);
  const post = (path, values, raw) => {
    const body = raw === undefined ? new URLSearchParams(values) : new FormData();
    if (raw !== undefined) {
      for (const [key, value] of Object.entries(values)) body.set(key, value);
      body.set('response', JSON.stringify(raw));
    }
    return fetch(origin + path, { method: 'POST', headers: { origin }, body, redirect: 'manual' });
  };
  const source = handoff + '?starter=purchase-approvals';
  for (const path of ['/__sintheto/blueprints/northline', studio + '/blueprints/purchase-approvals']) {
    const html = await (await get(path)).text();
    assert.ok(html.includes('href="' + source + '">Remix with AI'));
  }
  assert.match(await (await get(studio)).text(), /Remix Purchase approvals with AI/);
  assert.match(await (await get(source)).text(), /Starting with <strong>Northline Spend Desk<\/strong>/);
  assert.equal((await get(handoff + '?starter=../test')).status, 404);
  assert.equal((await get(studio + '/export')).status, 404);

  const prepared = await post(handoff, { revision: '0', mode: 'starter', starter: 'purchase-approvals',
    goal: 'Change the escalation threshold from $5,000 to $10,000.' });
  assert.equal(prepared.status, 303);
  const payload = await (await get(handoff)).text();
  const request = unwrap(payload);
  const definition = structuredClone(request.base);
  const workflow = app => app.pages.find(page => page.id === 'requests').blocks.find(block => block.type === 'workflow');
  const branch = app => workflow(app).events.created.find(rule => rule.type === 'if').when;
  assert.equal(branch(request.base).value, 5000);
  assert.doesNotMatch(JSON.stringify(request), /createdBy|fixtures|studio-drafts/);
  branch(definition).value = 10000;
  const respond = (html, candidate) => post(handoff + '/response', { revision: '0', token: token(html) },
    { kind: 'draft', baseFingerprint: request.baseFingerprint, definition: candidate });
  const unsafeEdit = structuredClone(definition);
  workflow(unsafeEdit).numberFields.push({ id: 'supplier', label: 'Supplier number' });
  workflow(unsafeEdit).textFields = workflow(unsafeEdit).textFields.filter(field => field.id !== 'supplier');
  const refused = await respond(payload, unsafeEdit);
  assert.equal(refused.status, 422);
  const correction = await refused.text();
  assert.match(correction, /remove or rebind workflow field supplier without migration/);
  assert.match(correction, /Why this needs a migration[\s\S]*spend.supplier<\/code>: <strong>Text<\/strong> → <strong>Number/);
  assert.doesNotMatch(correction, /Apply to Studio draft/);

  const response = await respond(correction, definition);
  assert.equal(response.status, 200);
  const review = await response.text();
  assert.match(review, /Exact blueprint diff[\s\S]*events \/ created \/ #3 \/ when \/ value[\s\S]*<code>5000<\/code>[\s\S]*<code>10000<\/code>/);
  assert.equal((await get(studio + '/export')).status, 404);
  assert.match(review, /9,999[\s\S]*Standard review<\/td><td>Not run[\s\S]*10,000[\s\S]*Escalated review<\/td><td>Not run/);
  const ran = await post(handoff + '/test', { revision: '0', token: token(review) });
  assert.equal(ran.status, 200);
  const results = await ran.text();
  assert.match(results, /9,999[\s\S]*Standard review<\/td><td>Standard review<\/td><td>Pass/);
  assert.match(results, /10,000[\s\S]*Escalated review<\/td><td>Escalated review<\/td><td>Pass/);
  assert.match(results, /Why each result happened[\s\S]*pages\[2\]\.blocks\[1\]\.events\.created\[2\]\.when<\/code>: amount = <strong>10000<\/strong>; rule is at least <strong>10000<\/strong> — matched/);
  assert.match(results, /events\.created\[2\]\.then\[0\]\.state<\/code>: Set state to <strong>escalated-review/);
  assert.equal((await get(studio + '/export')).status, 404);

  assert.equal((await post(handoff + '/accept', { revision: '0', token: token(review) })).status, 303);
  const exported = await (await get(studio + '/export')).json();
  assert.deepEqual(exported, definition);
  assert.equal(branch(await (await get('/__sintheto/blueprints/northline/download')).json()).value, 5000);
  assert.equal((await get(studio + '/apps/northline/intake')).status, 200);
  assert.doesNotMatch(await (await get(studio + '/apps/northline/register')).text(), /Fictional rule rehearsal/);
});
