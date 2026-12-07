import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/studio.mjs';
import { createStudioModelManager } from '../src/studio-model.mjs';

const studio = '/__sintheto/studio';
const modelRoute = studio + '/model';

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function startMockProvider(t, handler) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const body = req.method === 'POST' ? await readJsonBody(req) : null;
    calls.push({ method: req.method, url: req.url, headers: req.headers, body });
    const reply = await handler(req, body);
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply.body));
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.listening ? server.close(resolve) : resolve()));
  await ready;
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    calls,
    close: () => new Promise(resolve => server.listening ? server.close(resolve) : resolve())
  };
}

test('Studio Connect Model tests, handles expired keys, previews exact context, isolates secrets, and runs independently', async t => {
  const draftDir = await mkdtemp(join(tmpdir(), 'sintheto-model-drafts-'));
  t.after(() => rm(draftDir, { recursive: true, force: true }));

  const hostedSecret = 'sk-hosted-secret-9988';
  const expiredSecret = 'sk-expired-0000';
  let acceptExpired = false;
  const openAi = await startMockProvider(t, (req, body) => {
    if (req.headers.authorization === 'Bearer ' + expiredSecret && !acceptExpired) {
      return { status: 401, body: { error: { message: 'Invalid API key' } } };
    }
    if (req.headers.authorization !== 'Bearer ' + hostedSecret) {
      return { status: 401, body: { error: { message: 'Unauthorized' } } };
    }
    if (req.method === 'GET' && req.url === '/v1/models') {
      return { body: { data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4.1' }] } };
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const request = JSON.parse(body.messages[1].content);
      return {
        body: {
          choices: [{
            message: {
              content: JSON.stringify({
                kind: 'draft',
                baseFingerprint: request.baseFingerprint,
                definition: {
                  version: 1,
                  id: 'travel-approvals',
                  title: 'Travel Requests',
                  blocks: [{
                    type: 'workflow',
                    id: 'trips',
                    heading: 'Travel queue',
                    fieldLabel: 'Trip summary',
                    initial: 'submitted',
                    states: [
                      { id: 'submitted', label: 'Submitted', next: ['approved', 'declined'] },
                      { id: 'approved', label: 'Approved' },
                      { id: 'declined', label: 'Declined' }
                    ]
                  }]
                }
              })
            }
          }]
        }
      };
    }
    return { status: 404, body: {} };
  });

  const ollama = await startMockProvider(t, (req, body) => {
    if (req.method === 'GET' && req.url === '/api/tags') {
      return { body: { models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:14b' }] } };
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      const request = JSON.parse(body.messages[1].content);
      return {
        body: {
          message: {
            content: '```json\n' + JSON.stringify({
              kind: 'draft',
              baseFingerprint: request.baseFingerprint,
              definition: {
                version: 1,
                id: 'local-desk',
                title: 'Local Supply Desk',
                blocks: [{
                  type: 'workflow',
                  id: 'supplies',
                  heading: 'Supply queue',
                  fieldLabel: 'Item requested',
                  initial: 'open',
                  states: [
                    { id: 'open', label: 'Open', next: ['ordered'] },
                    { id: 'ordered', label: 'Ordered' }
                  ]
                }]
              }
            }) + '\n```'
          }
        }
      };
    }
    return { status: 404, body: {} };
  });

  const server = createStudioServer({ draftDirectory: draftDir, modelTimeoutMs: 5000 });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;

  const get = async path => {
    const res = await fetch(origin + path);
    return { status: res.status, html: await res.text() };
  };
  const post = async (path, fields) => {
    const res = await fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(fields), redirect: 'manual'
    });
    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  };
  const currentRevision = html => html.match(/name="revision" value="([^"]+)"/)[1];

  const home = await get(studio);
  assert.equal(home.status, 200);
  assert.match(home.html, new RegExp('href="' + modelRoute + '">Connect model<'));

  // Connect with rejected credential first and verify error classification + zero key leakage.
  let modelPage = await get(modelRoute);
  assert.equal(modelPage.status, 200);
  assert.match(modelPage.html, /Not connected/);
  const saveBad = await post(modelRoute + '/connect', {
    revision: currentRevision(modelPage.html),
    provider: 'openai-compatible',
    baseUrl: openAi.url + '/v1',
    model: 'gpt-4o-mini',
    apiKey: expiredSecret
  });
  assert.equal(saveBad.status, 303);
  modelPage = await get(modelRoute);
  assert.doesNotMatch(modelPage.html, new RegExp(expiredSecret));
  assert.match(modelPage.html, /••••0000/);

  const testBad = await post(modelRoute + '/test', { revision: currentRevision(modelPage.html) });
  assert.equal(testBad.status, 502);
  assert.match(testBad.html, /Credential expired or rejected[\s\S]*HTTP 401/);

  // Reconnect with a valid credential, verify models, prepare without sending, then approve.
  assert.equal((await post(modelRoute + '/connect', {
    revision: currentRevision(modelPage.html),
    provider: 'openai-compatible',
    baseUrl: openAi.url + '/v1',
    model: 'gpt-4.1',
    apiKey: hostedSecret
  })).status, 303);
  modelPage = await get(modelRoute);
  assert.doesNotMatch(modelPage.html, new RegExp(hostedSecret));
  assert.match(modelPage.html, /••••9988/);

  assert.equal((await post(modelRoute + '/test', { revision: currentRevision(modelPage.html) })).status, 303);
  modelPage = await get(modelRoute);
  assert.match(modelPage.html, /Connected and verified/);
  assert.match(modelPage.html, /gpt-4o-mini/);
  assert.match(modelPage.html, /gpt-4\.1/);

  const countBeforePrepare = openAi.calls.length;
  const prepared = await post(modelRoute + '/prepare', {
    revision: currentRevision(modelPage.html),
    goal: 'Create a travel approval tracker',
    mode: 'create'
  });
  assert.equal(prepared.status, 303);
  assert.equal(openAi.calls.length, countBeforePrepare);

  modelPage = await get(modelRoute);
  assert.match(modelPage.html, /Review before sending[\s\S]*Hosted OpenAI-compatible API[\s\S]*<code>gpt-4\.1<\/code>/);
  assert.match(modelPage.html, /&quot;goal&quot;: &quot;Create a travel approval tracker&quot;/);
  assert.match(modelPage.html, /&quot;capabilities&quot;/);
  assert.doesNotMatch(modelPage.html, new RegExp(hostedSecret));
  const token = modelPage.html.match(/action="\/__sintheto\/studio\/model\/send"[\s\S]*?name="token" value="([^"]+)"/)[1];

  // Missing or mismatched token must fail closed without calling provider.
  const badToken = await post(modelRoute + '/send', { revision: currentRevision(modelPage.html), token: 'wrong-token' });
  assert.equal(badToken.status, 409);
  assert.equal(openAi.calls.length, countBeforePrepare);

  const sent = await post(modelRoute + '/send', { revision: currentRevision(modelPage.html), token });
  assert.deepEqual({ status: sent.status, location: sent.location }, { status: 303, location: studio });
  assert.equal(openAi.calls.at(-1).body.model, 'gpt-4.1');

  const afterHosted = await get(studio);
  assert.match(afterHosted.html, /<h2>Travel Requests<\/h2>/);
  assert.equal((await post(studio + '/save-copy', { revision: currentRevision(afterHosted.html), name: 'Travel Copy' })).status, 303);
  const exportedHosted = await get(studio + '/export');
  assert.doesNotMatch(exportedHosted.html, new RegExp(hostedSecret + '|' + openAi.url));

  // Switch to local Ollama endpoint (no key), test, build draft, revoke, stop server, and verify app works.
  modelPage = await get(modelRoute);
  assert.equal((await post(modelRoute + '/connect', {
    revision: currentRevision(modelPage.html),
    provider: 'local-ollama',
    baseUrl: ollama.url,
    model: 'llama3.2:latest'
  })).status, 303);
  modelPage = await get(modelRoute);
  assert.match(modelPage.html, /None \(local\)/);
  assert.equal((await post(modelRoute + '/test', { revision: currentRevision(modelPage.html) })).status, 303);
  modelPage = await get(modelRoute);
  assert.match(modelPage.html, /qwen2\.5:14b/);

  assert.equal((await post(modelRoute + '/prepare', {
    revision: currentRevision(modelPage.html),
    goal: 'Create a local supply desk',
    mode: 'create'
  })).status, 303);
  modelPage = await get(modelRoute);
  const localToken = modelPage.html.match(/action="\/__sintheto\/studio\/model\/send"[\s\S]*?name="token" value="([^"]+)"/)[1];
  assert.equal((await post(modelRoute + '/send', { revision: currentRevision(modelPage.html), token: localToken })).status, 303);

  // Revoke model connection AND shut down local model server: generated app stays completely usable.
  modelPage = await get(modelRoute);
  assert.equal((await post(modelRoute + '/revoke', { revision: currentRevision(modelPage.html) })).status, 303);
  await ollama.close();
  modelPage = await get(modelRoute);
  assert.match(modelPage.html, /Revoked/);

  const liveSupply = await post('/local-desk/supplies', { text: 'Bench calipers' });
  assert.equal(liveSupply.status, 303);
  assert.match((await get('/local-desk')).html, /Bench calipers/);

  const savedFiles = await readdir(draftDir);
  for (const file of savedFiles) {
    const raw = await readFile(join(draftDir, file), 'utf8');
    assert.doesNotMatch(raw, new RegExp(hostedSecret + '|' + expiredSecret));
  }
});

test('Connect Model sends Gemini API key via header only and enforces endpoint/URL boundaries', async t => {
  const geminiSecret = 'gm-header-only-secret-42';
  const gemini = await startMockProvider(t, (req, body) => {
    assert.equal(req.url.includes(geminiSecret), false);
    if (req.headers['x-goog-api-key'] !== geminiSecret) return { status: 403, body: {} };
    if (req.method === 'GET' && req.url === '/v1beta/models') {
      return { body: { models: [{ name: 'models/gemini-2.5-flash' }] } };
    }
    if (req.method === 'POST' && req.url === '/v1beta/models/gemini-2.5-flash:generateContent') {
      const request = JSON.parse(body.contents[0].parts[0].text);
      return {
        body: {
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  kind: 'draft',
                  baseFingerprint: request.baseFingerprint,
                  definition: {
                    version: 1,
                    id: 'gemini-site',
                    title: 'Gemini Editorial',
                    blocks: [{ type: 'text', heading: 'Overview', body: 'Prepared via Gemini.' }]
                  }
                })
              }]
            }
          }]
        }
      };
    }
    return { status: 404, body: {} };
  });

  const manager = createStudioModelManager({ timeoutMs: 3000 });
  assert.throws(() => manager.connect({ provider: 'openai-compatible', baseUrl: 'http://api.example.com/v1', apiKey: 'abc' }), /https:\/\//);
  assert.throws(() => manager.connect({ provider: 'local-ollama', baseUrl: 'http://192.168.1.50:11434' }), /localhost or 127\.0\.0\.1/);
  assert.throws(() => manager.connect({ provider: 'openai-compatible', baseUrl: 'https://user:pass@api.openai.com/v1', apiKey: 'abc' }), /credentials in the endpoint URL/);

  manager.connect({
    provider: 'gemini',
    baseUrl: gemini.url + '/v1beta',
    model: 'gemini-2.5-flash',
    apiKey: geminiSecret
  });
  const check = await manager.testConnection();
  assert.equal(check.ok, true);
  assert.deepEqual(check.models, ['gemini-2.5-flash']);

  const raw = await manager.propose({ goal: 'Create site', baseFingerprint: null });
  assert.equal(JSON.parse(raw).definition.id, 'gemini-site');

  manager.revoke();
  await assert.rejects(() => manager.propose({ goal: 'After revoke' }), /No model connection is active/);
});
