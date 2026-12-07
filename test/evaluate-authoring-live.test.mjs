import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { evaluateLiveAuthoring } from '../scripts/evaluate-authoring-live.mjs';

test('live authoring CLI fails closed without --provider before sending any network request', () => {
  const res = spawnSync(process.execPath, ['scripts/evaluate-authoring-live.mjs'], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Specify --provider/);
  assert.match(res.stderr, /Zero outbound model requests were sent/);
});

test('evaluateLiveAuthoring verifies zero-config guard, model connection, all 5 authoring jobs, and secret redaction', async t => {
  const apiKey = 'sk-live-eval-secret-9999';
  let hits = 0;

  const mockProvider = createServer(async (req, res) => {
    hits++;
    assert.equal(req.headers.authorization, 'Bearer ' + apiKey);
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const reqPayload = JSON.parse(body.messages[1].content);
      const goal = reqPayload.goal;

      let reply;
      if (goal.includes('Community Hub')) {
        reply = {
          kind: 'draft',
          baseFingerprint: null,
          definition: {
            version: 1,
            id: 'community',
            title: 'Community Hub',
            blocks: [{ type: 'text', heading: 'Community Hub', body: 'Volunteer sign-up opens Friday.' }]
          }
        };
      } else if (goal.includes('card payments')) {
        reply = { kind: 'unsupported', reason: 'Payment capabilities are not installed on this runtime.' };
      } else if (goal.includes('Northline Purchasing')) {
        const next = structuredClone(reqPayload.base);
        next.title = 'Northline Purchasing';
        reply = { kind: 'draft', baseFingerprint: reqPayload.baseFingerprint, definition: next };
      } else if (goal.includes('$10,000')) {
        const next = structuredClone(reqPayload.base);
        const spend = next.pages.find(p => p.id === 'requests').blocks.find(b => b.type === 'workflow');
        spend.events.created.find(r => r.type === 'if').when.value = 10_000;
        reply = { kind: 'draft', baseFingerprint: reqPayload.baseFingerprint, definition: next };
      } else {
        reply = { kind: 'unsupported', reason: 'Should this app be an announcements page or a tracked queue?' };
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const ready = once(mockProvider, 'listening');
  mockProvider.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => mockProvider.close(resolve)));
  await ready;
  const baseUrl = 'http://127.0.0.1:' + mockProvider.address().port + '/v1';

  const report = await evaluateLiveAuthoring({
    provider: 'openai-compatible',
    baseUrl,
    model: 'gpt-4o-mini',
    apiKey,
    runs: 1
  });

  assert.equal(report.zeroConfigGuardPassed, true);
  assert.equal(report.connectionTest.ok, true);
  assert.equal(report.summary.requiredPassed, true);
  assert.equal(report.summary.passed, 5);
  assert.equal(report.summary.failed, 0);
  assert.equal(hits, 6); // 1 models check + 5 job calls
  assert.ok(!JSON.stringify(report).includes(apiKey));
});
