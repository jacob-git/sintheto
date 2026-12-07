import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';

const root = '/__sintheto/studio';
const model = root + '/model';
const sendRoute = root + '/model-draft';
const candidate = { kind: 'draft', baseFingerprint: null, definition: {
  version: 1, id: 'fixture-candidate', title: 'Fixture candidate',
  blocks: [{ type: 'text', heading: 'Ready', body: 'Fictional provider result.' }]
} };
const decode = value => value.replace(/&(amp|lt|gt|quot|#39);/g, (_, tag) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[tag]);
const value = (html, field) => html.match(new RegExp('name="' + field + '" value="([^"]+)"'))?.[1];

async function host(t, callbacks) {
  const server = createStudioServer({ modelConnection: { label: 'Fixture provider', models: ['fast-model', 'careful-model'], ...callbacks } });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(origin + path);
  const body = async path => (await get(path)).text();
  const post = (path, fields, source = origin) => fetch(origin + path, { method: 'POST', redirect: 'manual',
    body: new URLSearchParams(fields), headers: { origin: source } });
  const settings = async (command, fields = {}) => post(model, { command, connectionVersion: value(await body(model), 'connectionVersion'), ...fields });
  const prepare = async goal => {
    const settingsHtml = await body(model);
    const result = await settings('prepare', { draftVersion: value(settingsHtml, 'draftVersion'), goal });
    assert.equal(result.status, 303);
    return body(model);
  };
  return { get, body, post, settings, prepare };
}

test('managed Studio models use host allowlists, an exact one-time review and a separate probe without draft context', async t => {
  const calls = [];
  const h = await host(t, {
    test({ model, signal, ...rest }) {
      assert.equal(signal.aborted, false);
      assert.deepEqual(rest, {});
      calls.push(['test', model]);
      if (model === 'careful-model') throw new Error('Synthetic credential failure that must remain private');
      return true;
    },
    propose(request, { model, signal }) {
      assert.equal(signal.aborted, false);
      calls.push(['propose', model, request]);
      return candidate;
    }
  });
  assert.match(await h.body(root), /href="\/__sintheto\/studio\/model">Connect model/);
  assert.match(await h.body(model), /Not connected/);
  assert.equal((await h.post(sendRoute, { confirm: 'yes', modelReview: 'invented' })).status, 409);
  assert.equal((await h.settings('connect', { model: 'not-approved' })).status, 422);
  const selection = await h.settings('connect', { model: 'careful-model' });
  assert.equal(selection.status, 303);
  assert.equal(calls.length, 0);
  const failed = await h.settings('test');
  assert.equal(failed.status, 422);
  const failure = await failed.text();
  assert.match(failure, /Check the host credentials/);
  assert.doesNotMatch(failure, /must remain private/);
  assert.equal((await h.settings('connect', { model: 'fast-model' })).status, 303);
  assert.equal((await h.settings('test')).status, 200);
  assert.match(await h.body(model), /Connection test passed/);
  assert.equal((await h.post(root + '/draft', { revision: '0', goal: 'Create a website called "Private fixture" with "Do not share this text."' })).status, 303);
  const review = await h.prepare('Draft a fixture with <literal> & "quoted" copy');
  assert.equal(calls.length, 2);
  const [, raw] = review.match(/<pre id="model-request"[^>]*>([\s\S]+?)<\/pre>/);
  assert.doesNotMatch(raw, /Do not share this text|Private fixture/);
  assert.match(raw, /&lt;literal&gt; &amp;/);
  const exact = JSON.parse(decode(raw));
  assert.equal(exact.base, null);
  assert.equal(exact.mode, 'create');
  const token = value(review, 'modelReview');
  assert.equal((await h.post(sendRoute, { modelReview: token, confirm: 'yes' }, 'http://example.invalid')).status, 403);
  assert.equal((await h.post(sendRoute, { modelReview: token })).status, 422);
  assert.equal(calls.length, 2);
  assert.equal((await h.post(sendRoute, { modelReview: token, confirm: 'yes', goal: 'Unreviewed overwrite', model: 'careful-model' })).status, 303);
  assert.deepEqual(calls[2], ['propose', 'fast-model', exact]);
  assert.equal((await h.post(sendRoute, { modelReview: token, confirm: 'yes' })).status, 409);
  assert.equal((await h.settings('revoke')).status, 303);
  assert.match(await h.body(model), /Not connected/);
  const exported = await h.body(root + '/export');
  assert.doesNotMatch(exported, /Fixture provider|fast-model|modelReview/);
  assert.match(await h.body('/fixture-candidate'), /Fictional provider result/);
});

test('reconnecting or editing invalidates pending approval, and revoking aborts an in-flight response', async t => {
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let signal, calls = 0;
  const h = await host(t, { test: () => true, propose(_request, opts) {
    calls++;
    signal = opts.signal;
    started.resolve();
    return finish.promise;
  } });
  await h.settings('connect', { model: 'fast-model' });
  const old = value(await h.prepare('Original goal'), 'modelReview');
  await h.settings('connect', { model: 'careful-model' });
  assert.equal((await h.post(sendRoute, { confirm: 'yes', modelReview: old })).status, 409);
  const previous = value(await h.prepare('Goal before offline edit'), 'modelReview');
  assert.equal((await h.post(root + '/draft', { revision: '0', goal: 'Create a website called "Keep me" with "Fictional local draft"' })).status, 303);
  assert.equal((await h.post(sendRoute, { confirm: 'yes', modelReview: previous })).status, 409);
  assert.equal(calls, 0);
  const current = value(await h.prepare('Current goal'), 'modelReview');
  const pending = h.post(sendRoute, { confirm: 'yes', modelReview: current });
  await started.promise;
  assert.equal(signal.aborted, false);
  assert.equal((await h.settings('revoke')).status, 303);
  assert.equal(signal.aborted, true);
  finish.resolve(candidate);
  assert.equal((await pending).status, 409);
  assert.equal((await h.get('/fixture-candidate')).status, 404);
  assert.match(await h.body('/keep-me'), /Fictional local draft/);
});
