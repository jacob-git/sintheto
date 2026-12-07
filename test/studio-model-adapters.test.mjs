import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { createOllamaModelConnection, createOpenAIModelConnection, createStudioServer } from '../src/index.mjs';

const model = 'fixture-model';
const token = 'fixture-host-only-secret';
const providerFailure = { message: 'Model provider request did not complete successfully.' };
const request = { goal: 'Build a fictional app', base: null, responseContract: {}, catalog: {} };
const proposal = { kind: 'draft', baseFingerprint: null, definition: {
  version: 1, id: 'fixture-provider-app', title: 'Fixture Provider App',
  blocks: [{ type: 'text', heading: 'Reviewed', body: 'This app works without the model.' }]
} };

async function listen(t, server) {
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return 'http://127.0.0.1:' + server.address().port;
}
const json = (res, value) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
const ollama = value => ({ message: { role: 'assistant', content: JSON.stringify(value) }, done: true, done_reason: 'stop' });
const openai = value => ({ status: 'completed', output: [
  { type: 'reasoning' },
  { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(value) }] }
] });

test('OpenAI adapter uses pinned HTTPS, bodyless model lookup and a bounded JSON-only Responses request', async t => {
  const calls = [];
  let respond = () => Response.json(openai(proposal));
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options });
    if (options.method === 'GET') return Response.json({ object: 'model', id: model });
    return respond();
  });
  const approved = [model];
  const connection = createOpenAIModelConnection({ apiKey: token, models: approved });
  approved[0] = 'unapproved';
  assert.equal(await connection.test({ model }), true);
  assert.deepEqual({ ...calls[0], signal: undefined }, {
    url: 'https://api.openai.com/v1/models/' + model, headers: { accept: 'application/json', authorization: 'Bearer ' + token },
    method: 'GET', body: undefined, redirect: 'error', signal: undefined
  });
  await assert.rejects(connection.propose(request, { model: 'unapproved' }), /not configured/);
  assert.equal(calls.length, 1);
  assert.deepEqual(await connection.propose(request, { model }), proposal);
  const { url, method, body, redirect } = calls[1];
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(method, 'POST');
  assert.equal(redirect, 'error');
  const sent = JSON.parse(body);
  assert.deepEqual(JSON.parse(sent.input), request);
  assert.equal(sent.model, model);
  assert.equal(sent.store, false);
  assert.equal(sent.stream, false);
  assert.equal(sent.max_output_tokens, 8192);
  assert.deepEqual(sent.text, { format: { type: 'json_object' } });
  assert.equal(sent.tools, undefined);
  assert.equal(JSON.stringify(connection).includes(token), false);
  for (const failure of [
    () => Response.json({ status: 'incomplete', output: openai(proposal).output }),
    () => Response.json({ status: 'completed', output: [...openai(proposal).output, { type: 'function_call' }] }),
    () => Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant',
      status: 'completed', content: [{ type: 'refusal', refusal: token }] }] }),
    () => Response.json({ error: token }, { status: 401 }),
    () => Promise.reject(new Error(token))
  ]) {
    respond = failure;
    await assert.rejects(connection.propose(request, { model }), providerFailure);
  }
  const before = calls.length;
  await assert.rejects(connection.propose({ goal: 'x'.repeat(512 * 1024) }, { model }), providerFailure);
  assert.equal(calls.length, before);
  assert.throws(() => createOpenAIModelConnection({ apiKey: 'bad\nkey', models: [model] }), /host configuration/);
});

test('Ollama adapter refuses untrusted origins, redirects and oversized or invalid responses; deadline and revoke abort a stalled read', { timeout: 5000 }, async t => {
  let mode = 'valid';
  let redirects = 0;
  let observed, socketClosed;
  const target = await listen(t, createServer((_req, res) => { redirects++; json(res, ollama(proposal)); }));
  const origin = await listen(t, createServer((req, res) => {
    if (mode === 'redirect') { res.writeHead(307, { location: target }); res.end(); return; }
    if (mode === 'compressed') {
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
      res.end(gzipSync(JSON.stringify({ value: 'x'.repeat(550_000) }))); return;
    }
    if (mode === 'declared' || mode === 'chunked') {
      res.writeHead(200, { 'content-type': 'application/json', ...(mode === 'declared' ? { 'content-length': 530_000 } : {}) });
      res.end(' '.repeat(530_000)); return;
    }
    if (mode === 'late') {
      res.on('close', socketClosed.resolve);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{');
      observed.resolve();
      return;
    }
    if (mode === 'invalid-json' || mode === 'invalid-utf8' || mode === 'wrong-type') {
      res.writeHead(200, { 'content-type': mode === 'wrong-type' ? 'text/html' : 'application/json' });
      res.end(mode === 'invalid-utf8' ? Buffer.from([0xff]) : 'invalid: ' + token);
      return;
    }
    if (mode === 'truncated') { json(res, { ...ollama(proposal), done_reason: 'length' }); return; }
    if (mode === 'big-content') { json(res, ollama({ reason: 'x'.repeat(140_000) })); return; }
    json(res, { models: [{ name: 'other' }] });
  }));
  const connection = createOllamaModelConnection({ origin, models: [model] });
  for (const bad of ['https://example.test', 'http://localhost:11434', 'http://127.0.0.1:101/path',
    'http://127.0.0.1:101/?a=b', 'http://user@127.0.0.1:100', 'http://127.0.0.1:65536']) {
    assert.throws(() => createOllamaModelConnection({ origin: bad, models: [model] }), /loopback/);
  }
  assert.throws(() => createOllamaModelConnection({ origin, models: ['../path'] }), /distinct model IDs/);
  assert.equal(await connection.test({ model }), false);
  for (const failureMode of ['redirect', 'compressed', 'declared', 'chunked', 'invalid-json', 'invalid-utf8',
    'wrong-type', 'truncated', 'big-content']) {
    mode = failureMode;
    await assert.rejects(connection.propose(request, { model }), providerFailure, failureMode);
  }
  assert.equal(redirects, 0);
  mode = 'late';
  observed = Promise.withResolvers();
  socketClosed = Promise.withResolvers();
  const abort = new AbortController();
  const pending = assert.rejects(connection.propose(request, { model, signal: abort.signal }), providerFailure);
  await observed.promise;
  abort.abort(new Error(token));
  await pending;
  await socketClosed.promise;
  observed = Promise.withResolvers();
  socketClosed = Promise.withResolvers();
  const limited = createOllamaModelConnection({ origin, models: [model], timeoutMs: 250 });
  await assert.rejects(limited.propose(request, { model }), providerFailure);
  await socketClosed.promise;
});

test('Studio with built-in loopback adapter probes without context, sends exactly the approved contract and runs after revoke', async t => {
  const calls = [];
  const provider = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push({ path: req.url, method: req.method, raw, authorization: req.headers.authorization });
    if (req.url === '/api/tags') return json(res, { models: [{ name: model, model }] });
    if (req.url === '/api/chat') return json(res, ollama(proposal));
    res.writeHead(404); res.end();
  });
  const origin = await listen(t, provider);
  const app = await listen(t, createStudioServer({ modelConnection: createOllamaModelConnection({ origin, models: [model] }) }));
  const studio = '/__sintheto/studio';
  const settings = studio + '/model';
  const open = async path => (await fetch(app + path)).text();
  const field = (page, name) => page.match(new RegExp('name="' + name + '" value="([^"]+)"'))?.[1];
  const post = (path, fields) => fetch(app + path, { method: 'POST', headers: { origin: app },
    redirect: 'manual', body: new URLSearchParams(fields) });
  const command = async (name, fields = {}) => post(settings, {
    command: name, connectionVersion: field(await open(settings), 'connectionVersion'), ...fields
  });
  assert.equal((await command('connect', { model })).status, 303);
  assert.equal(calls.length, 0);
  assert.equal((await command('test')).status, 200);
  assert.deepEqual(calls, [{ path: '/api/tags', method: 'GET', raw: '', authorization: undefined }]);
  assert.equal((await post(studio + '/draft', {
    revision: '0', goal: 'Create a website called "Private fixture" with "Keep this offline."'
  })).status, 303);
  assert.equal((await command('prepare', { goal: request.goal, draftVersion: field(await open(settings), 'draftVersion') })).status, 303);
  const page = await open(settings);
  const reviewed = page.match(/<pre id="model-request"[^>]*>([\s\S]+?)<\/pre>/)[1]
    .replace(/&(quot|amp|lt|gt|#39);/g, (_, tag) => ({ quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'" })[tag]);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(reviewed, /Private fixture|Keep this offline/);
  assert.equal((await post(studio + '/model-draft', { confirm: 'yes', modelReview: field(page, 'modelReview') })).status, 303);
  assert.equal(calls.length, 2);
  const sent = JSON.parse(calls[1].raw);
  assert.equal(calls[1].authorization, undefined);
  assert.equal(calls[1].path, '/api/chat');
  assert.equal(sent.format, 'json');
  assert.equal(sent.stream, false);
  assert.equal(sent.options.num_predict, 8192);
  assert.equal(sent.tools, undefined);
  assert.deepEqual(JSON.parse(sent.messages[1].content), JSON.parse(reviewed));
  assert.equal((await command('revoke')).status, 303);
  await new Promise(resolve => { provider.close(resolve); provider.closeAllConnections(); });
  assert.match(await open('/fixture-provider-app'), /This app works without the model/);
  assert.doesNotMatch(await open(studio + '/export'), /Ollama|fixture-model/);
});
