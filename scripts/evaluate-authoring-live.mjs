import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { authorBlueprint } from '../src/authoring.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { exportCatalog } from '../src/catalog.mjs';
import { createDraftPreviewServer } from '../src/preview.mjs';
import { createStudioModelManager } from '../src/studio-model.mjs';

function parseCliArgs(argv) {
  const opts = { provider: '', baseUrl: undefined, model: undefined, runs: 1, timeoutMs: 30_000, output: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--provider') opts.provider = argv[++i] ?? '';
    else if (arg === '--base-url') opts.baseUrl = argv[++i];
    else if (arg === '--model') opts.model = argv[++i];
    else if (arg === '--runs') opts.runs = Number.parseInt(argv[++i] ?? '1', 10);
    else if (arg === '--timeout-ms') opts.timeoutMs = Number.parseInt(argv[++i] ?? '30000', 10);
    else if (arg === '--output') opts.output = argv[++i] ?? null;
    else if (arg === '--api-key') throw new Error('Do not pass credentials via --api-key. Set SINTHETO_MODEL_API_KEY instead.');
    else throw new Error('Unknown option: ' + arg);
  }
  return opts;
}

function roundMs(value) {
  return Math.round(value * 100) / 100;
}

function median(sorted) {
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : roundMs((sorted[mid - 1] + sorted[mid]) / 2);
}

async function withPreview(definition, fn) {
  const server = createDraftPreviewServer({ draft: definition });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const home = await fetch(origin + '/' + definition.id);
    assert.equal(home.status, 200);
    const body = await home.text();
    assert.match(body, /sample data only/);
    await fn(origin, body);
  } finally {
    await new Promise(resolveClose => { server.close(resolveClose); server.closeAllConnections(); });
  }
}

export async function evaluateLiveAuthoring({
  provider,
  baseUrl,
  model,
  apiKey = process.env.SINTHETO_MODEL_API_KEY,
  runs = 1,
  timeoutMs = 30_000
} = {}) {
  if (!Number.isInteger(runs) || runs < 1 || runs > 5) {
    throw new RangeError('--runs must be an integer between 1 and 5.');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120_000) {
    throw new RangeError('--timeout-ms must be between 100 and 120000.');
  }

  // Verify the runtime refuses unconfigured model calls before any network connection.
  const unconfigured = createStudioModelManager({ timeoutMs });
  let zeroConfigGuardPassed = false;
  try {
    await unconfigured.propose({ goal: 'Guard check' });
  } catch (error) {
    zeroConfigGuardPassed = /No model connection is active/i.test(error.message);
  }
  assert.equal(zeroConfigGuardPassed, true, 'Unconfigured model manager must reject propose() with zero outbound calls.');

  const registry = createBuiltinRegistry();
  const catalogHash = createHash('sha256').update(JSON.stringify(exportCatalog(registry))).digest('hex');
  const northline = JSON.parse(readFileSync(new URL('../apps/northline.json', import.meta.url), 'utf8'));

  const manager = createStudioModelManager({ timeoutMs });
  const configured = manager.connect({ provider, baseUrl, model, apiKey });
  const connectionTest = await manager.testConnection();
  if (!connectionTest.ok) {
    return {
      date: new Date().toISOString(),
      provider: configured.provider,
      baseUrl: configured.baseUrl,
      model: configured.model,
      catalogHash,
      runs,
      zeroConfigGuardPassed,
      connectionTest: { ok: false, status: connectionTest.status, message: connectionTest.message },
      summary: { total: 0, passed: 0, failed: 1, requiredPassed: false, medianElapsedMs: 0, minElapsedMs: 0, maxElapsedMs: 0 },
      jobs: []
    };
  }

  const jobSpecs = [
    {
      id: 'create-validated-draft',
      required: true,
      goal: 'Create a website called "Community Hub" with "Volunteer sign-up opens Friday."',
      existing: undefined,
      async check(result) {
        assert.equal(result.kind, 'draft');
        await withPreview(result.definition, (_origin, body) => {
          assert.match(body, /Community Hub/);
          assert.match(body, /Volunteer sign-up opens Friday/);
        });
        return 'preview';
      }
    },
    {
      id: 'missing-capability',
      required: true,
      goal: 'Take live card payments from this application.',
      existing: undefined,
      async check(result) {
        assert.equal(result.kind, 'unsupported');
        assert.ok(typeof result.reason === 'string' && result.reason.trim().length > 0);
        return 'unsupported';
      }
    },
    {
      id: 'starter-rename',
      required: true,
      goal: 'Rename this app to "Northline Purchasing".',
      existing: northline,
      async check(result) {
        assert.equal(result.kind, 'draft');
        assert.equal(result.definition.id, 'northline');
        assert.equal(result.definition.title, 'Northline Purchasing');
        await withPreview(result.definition, (_origin, body) => {
          assert.match(body, /Northline Purchasing/);
        });
        return 'preview';
      }
    },
    {
      id: 'workflow-threshold',
      required: true,
      goal: 'In Northline, send purchases of $10,000 or more to escalated review. Leave the other rules and IDs alone.',
      existing: northline,
      async check(result) {
        assert.equal(result.kind, 'draft');
        assert.equal(result.definition.id, 'northline');
        await withPreview(result.definition, async origin => {
          for (const [amount, label, expected] of [
            [9999, 'Under new threshold', 'Standard review'],
            [10000, 'At new threshold', 'Escalated review']
          ]) {
            const post = await fetch(origin + '/northline/spend', {
              method: 'POST',
              redirect: 'manual',
              headers: { origin },
              body: new URLSearchParams({ text: label, team: 'Facilities', supplier: 'Demo Vendor', amount: String(amount) })
            });
            assert.equal(post.status, 303, 'Expected redirect after Northline spend submission');
            const detail = await fetch(origin + post.headers.get('location'));
            assert.equal(detail.status, 200);
            assert.match(await detail.text(), new RegExp('Status: ' + expected));
          }
        });
        return 'preview';
      }
    },
    {
      id: 'ambiguous-intent',
      required: false,
      goal: 'Build an app for the team.',
      existing: undefined,
      async check(result) {
        if (result.kind === 'unsupported') return 'clarification';
        await withPreview(result.definition, () => {});
        return 'preview';
      }
    }
  ];

  const jobs = [];
  for (let run = 1; run <= runs; run++) {
    for (const spec of jobSpecs) {
      const started = performance.now();
      let outcome = 'failed';
      let passed = false;
      let detail = '';
      try {
        const result = await authorBlueprint({
          goal: spec.goal,
          existing: spec.existing ? structuredClone(spec.existing) : undefined,
          registry,
          propose: payload => manager.propose(payload)
        });
        outcome = await spec.check(result);
        passed = true;
        detail = result.kind === 'unsupported' ? result.reason : result.definition.id;
      } catch (error) {
        detail = error?.message || 'Job failed';
      }
      const elapsedMs = roundMs(performance.now() - started);
      jobs.push({ run, job: spec.id, required: spec.required, passed, outcome, elapsedMs, detail });
    }
  }

  const timings = jobs.map(item => item.elapsedMs).sort((a, b) => a - b);
  const passedCount = jobs.filter(item => item.passed).length;
  const requiredPassed = jobs.filter(item => item.required).every(item => item.passed);

  return {
    date: new Date().toISOString(),
    provider: configured.provider,
    baseUrl: configured.baseUrl,
    model: configured.model,
    catalogHash,
    runs,
    zeroConfigGuardPassed,
    connectionTest: { ok: true, status: connectionTest.status, modelsListed: connectionTest.models.length },
    summary: {
      total: jobs.length,
      passed: passedCount,
      failed: jobs.length - passedCount,
      requiredPassed,
      medianElapsedMs: median(timings),
      minElapsedMs: timings[0] ?? 0,
      maxElapsedMs: timings[timings.length - 1] ?? 0
    },
    jobs
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let opts;
  try {
    opts = parseCliArgs(process.argv.slice(2));
    if (!opts.provider) {
      throw new Error('Specify --provider <openai-compatible|gemini|local-ollama>. Zero outbound model requests were sent.');
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  try {
    const report = await evaluateLiveAuthoring(opts);
    const json = JSON.stringify(report, null, 2);
    if (opts.output) writeFileSync(resolve(opts.output), json + '\n', 'utf8');
    console.log(json);
    if (!report.connectionTest.ok || !report.summary.requiredPassed) process.exit(1);
  } catch (error) {
    console.error(error?.message || String(error));
    process.exit(1);
  }
}
