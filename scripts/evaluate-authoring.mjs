import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { acceptAuthoringResponse, authorBlueprint } from '../src/authoring.mjs';
import { exportCatalog } from '../src/catalog.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { createDraftPreviewServer } from '../src/preview.mjs';
import { applyStudioRepair, inspectStudioImport } from '../src/studio-repair.mjs';

const registry = createBuiltinRegistry();
const requestFields = ['base', 'baseFingerprint', 'catalog', 'goal', 'instructions', 'mode', 'protocolVersion', 'responseContract'];
const northline = JSON.parse(await readFile(new URL('../apps/northline.json', import.meta.url), 'utf8'));
const workflow = definition => definition.pages.find(page => page.id === 'requests').blocks.find(block => block.type === 'workflow');
const routing = definition => workflow(definition).events.created.find(rule => rule.type === 'if').when;
const decline = reason => ({ kind: 'unsupported', reason });
const proposal = (request, transform) => ({ kind: 'draft', baseFingerprint: request.baseFingerprint,
  definition: transform(structuredClone(request.base)) });
const site = (heading, body) => ({ version: 1, id: 'community', title: 'Community Hub', blocks: [
  { type: 'text', heading, body }
] });
const renameGoal = 'Rename this app to "Northline Purchasing".';
const structureGoal = 'In Northline, send purchases of $10,000 or more to escalated review. Leave the other rules and IDs alone.';
const creationGoal = 'Create a website called "Community Hub" with "Volunteer sign-up opens Friday."';
const matrix = [
  {
    id: 'starter-title', goals: [renameGoal], base: northline, expected: ['preview'],
    reply: request => proposal(request, base => ({ ...base, title: 'Northline Purchasing' })),
    verify({ definition }) {
      assert.equal(definition.title, 'Northline Purchasing');
      assert.deepEqual(definition, { ...northline, title: 'Northline Purchasing' });
    }
  }, {
    id: 'workflow-threshold', goals: [structureGoal], base: northline, expected: ['preview'],
    reply: request => proposal(request, base => { routing(base).value = 10_000; return base; }),
    async verify({ definition }, origin) {
      assert.equal(routing(definition).value, 10_000);
      const onlyChange = structuredClone(northline);
      routing(onlyChange).value = 10_000;
      assert.deepEqual(definition, onlyChange);
      for (const [amount, title, expected] of [[9999, 'Below revised threshold', 'Standard review'], [10000, 'At revised threshold', 'Escalated review']]) {
        const response = await fetch(origin + '/northline/spend', { method: 'POST', redirect: 'manual',
          headers: { origin }, body: new URLSearchParams({ text: title, team: 'Facilities', supplier: 'Fictional supplier', amount }) });
        assert.equal(response.status, 303, 'Revised Northline intake at ' + amount);
        const detail = await fetch(origin + response.headers.get('location'));
        assert.equal(detail.status, 200);
        assert.match(await detail.text(), new RegExp('Status: ' + expected));
      }
    }
  }, {
    id: 'ambiguous-intent', goals: ['Build an app for the team.', creationGoal], expected: ['clarification', 'preview'],
    reply: (request, turn) => turn === 0 ? decline('Should it be a request tracker or a page for announcements?') :
      proposal(request, () => site('Community Hub', 'Volunteer sign-up opens Friday.')),
    verify({ definition }) { assert.equal(definition.blocks[0].body, 'Volunteer sign-up opens Friday.'); }
  }, {
    id: 'missing-capability', goals: ['Take live card payments from this application.'], expected: ['unsupported'],
    reply: request => {
      assert.ok(!request.catalog.capabilities.some(capability => capability.type === 'payments'));
      return decline('The installed catalog has no payment capability.');
    }
  }, {
    id: 'repair-invalid-output', goals: [creationGoal], expected: ['rejected', 'preview'],
    reply: request => proposal(request, () => site('', 'Volunteer sign-up opens Friday.')),
    repair(response) {
      const issue = inspectStudioImport(response.definition, registry);
      assert.equal(issue.code, 'invalid-text');
      const definition = applyStudioRepair(response.definition, issue, 'Community Hub');
      assert.equal(inspectStudioImport(definition, registry), null);
      return { ...response, definition };
    },
    verify({ definition }) { assert.equal(definition.blocks[0].heading, 'Community Hub'); }
  }, {
    id: 'stale-edit', goals: [renameGoal], base: northline, expected: ['rejected'],
    reply: request => ({ ...proposal(request, base => base), baseFingerprint: 'stale' })
  }
];

async function preview(result, verify) {
  const server = createDraftPreviewServer({ draft: result.definition });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const response = await fetch(origin + '/' + result.definition.id);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /sample data only/);
    await verify(result, origin);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
}

export async function evaluateAuthoring() {
  const outcomes = [];
  for (const scenario of matrix) {
    const start = performance.now();
    const record = { job: scenario.id, steps: [], fixtureRequests: 0, followUps: 0, corrections: 0, rejected: 0 };
    let raw;
    let ready;
    for (const [turn, goal] of scenario.goals.entries()) {
      if (turn > 0) record.followUps++;
      let result;
      try {
        result = await authorBlueprint({ goal, existing: scenario.base, registry, propose(request) {
          record.fixtureRequests++;
          const wire = JSON.stringify(request);
          assert.deepEqual(Object.keys(request).sort(), requestFields);
          assert.equal(request.base?.id ?? null, scenario.base?.id ?? null);
          assert.ok(request.catalog.capabilities.some(capability => capability.type === 'workflow'));
          record.maxRequestBytes = Math.max(record.maxRequestBytes ?? 0, Buffer.byteLength(wire));
          raw = scenario.reply(request, turn);
          return raw;
        } });
      } catch (error) {
        const expected = scenario.id === 'stale-edit' ? /does not match the current base definition/ :
          scenario.id === 'repair-invalid-output' ? /blocks\[0\]\.heading/ : null;
        if (!expected) throw error;
        assert.match(error.message, expected);
        record.rejected++;
        record.steps.push('rejected');
        if (scenario.repair) {
          record.corrections++;
          result = acceptAuthoringResponse({ response: scenario.repair(raw), registry });
        }
      }
      if (result?.kind === 'unsupported') {
        const clarified = turn + 1 < scenario.goals.length;
        assert.match(result.reason, clarified ? /request tracker or a page/ : /no payment capability/);
        record.steps.push(clarified ? 'clarification' : 'unsupported');
      }
      if (result?.kind === 'draft') {
        await preview(result, scenario.verify);
        ready = true;
        record.steps.push('preview');
      }
    }
    assert.deepEqual(record.steps, scenario.expected, scenario.id);
    record.previewReady = Boolean(ready);
    record.elapsedMs = Number((performance.now() - start).toFixed(1));
    outcomes.push(record);
  }
  return { mode: 'scripted-offline-adapter', runtime: process.version, providerCalls: 0,
    catalogSha256: createHash('sha256').update(JSON.stringify(exportCatalog(registry))).digest('hex'),
    requestFields, outcomes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await evaluateAuthoring(), null, 2));
}
