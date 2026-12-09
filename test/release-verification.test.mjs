import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { computeCanaryVersion, computeNextVersion, resolvePublishPlan } from '../scripts/next-npm-version.mjs';

test('repeatable release verification emits traceable evidence and blocks regressions', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-rel-verify-'));
  const evidencePath = join(dir, 'evidence.json');
  const brokenAppsDir = join(dir, 'broken-apps');
  const brokenEvidencePath = join(dir, 'broken-evidence.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // 1. Clean release verification pass (skipping recursive npm test inside the test runner).
  const okRun = spawnSync(process.execPath, [
    'scripts/verify-release.mjs',
    '--skip-tests',
    '--output', evidencePath
  ], { encoding: 'utf8' });
  assert.equal(okRun.status, 0, okRun.stderr || okRun.stdout);

  const evidence = JSON.parse(readFileSync(evidencePath, 'utf8'));
  assert.equal(evidence.ok, true);
  assert.ok(evidence.commit && evidence.nodeVersion === process.version);
  assert.deepEqual(
    evidence.checks.map(c => c.name),
    ['dependency-audit', 'validate-apps', 'validate-starters', 'catalog-export', 'compat-fixture-restore', 'pack-check']
  );
  assert.ok(evidence.checks.every(c => c.ok === true));

  // 2. Inject a broken blueprint regression -> verification exits nonzero and flags validate-apps failure.
  mkdirSync(brokenAppsDir, { recursive: true });
  writeFileSync(join(brokenAppsDir, 'broken.json'), JSON.stringify({
    version: 1,
    id: 'broken-app',
    title: 'Broken',
    blocks: [{ type: 'nonexistent-block' }]
  }));

  const badRun = spawnSync(process.execPath, [
    'scripts/verify-release.mjs',
    '--skip-tests',
    '--apps-dir', brokenAppsDir,
    '--output', brokenEvidencePath
  ], { encoding: 'utf8' });
  assert.equal(badRun.status, 1);

  const brokenEvidence = JSON.parse(readFileSync(brokenEvidencePath, 'utf8'));
  assert.equal(brokenEvidence.ok, false);
  const validateAppsCheck = brokenEvidence.checks.find(c => c.name === 'validate-apps');
  assert.equal(validateAppsCheck.ok, false);
});

test('explicit browser verification cannot silently pass without configured test tooling', () => {
  const verify = (...flags) => spawnSync(process.execPath, [
    'scripts/verify-release.mjs', '--skip-tests', ...flags
  ], { encoding: 'utf8' });
  const missing = verify('--with-browser');
  assert.equal(missing.status, 1);
  const report = JSON.parse(missing.stdout);
  assert.equal(report.ok, false);
  assert.deepEqual(report.checks.slice(-1).map(({ name, ok }) => ({ name, ok })), [{ name: 'flagship-browser', ok: false }]);
  assert.match(report.checks.at(-1).detail, /--browser-driver.*--browser-output/);
  const unused = verify('--browser-output', tmpdir());
  assert.equal(unused.status, 1);
  assert.match(unused.stderr, /require --with-browser/);
});

test('auto-publish version calculation handles first publish, patch increments, and manual bumps', () => {
  assert.equal(computeNextVersion('0.0.1', null), '0.0.1');
  assert.equal(computeNextVersion('0.0.1', '0.0.1'), '0.0.2');
  assert.equal(computeNextVersion('0.0.1', '0.0.7'), '0.0.8');
  assert.equal(computeNextVersion('0.2.0', '0.0.7'), '0.2.0');
  assert.equal(computeNextVersion('1.0.0', '0.9.4'), '1.0.0');
  assert.throws(() => computeNextVersion('0.0.1-alpha', '0.0.1'), /semantic version/);
});

test('split npm channel planner separates @canary main builds from tagged @latest releases', () => {
  assert.equal(computeCanaryVersion('0.0.1', '0.0.1', null), '0.0.2-canary.1');
  assert.equal(computeCanaryVersion('0.0.1', '0.0.1', '0.0.2-canary.1'), '0.0.2-canary.2');
  assert.equal(computeCanaryVersion('0.0.1', '0.0.1', '0.0.2-canary.1', ['0.0.2-canary.1', '0.0.2-canary.3']), '0.0.2-canary.4');
  assert.equal(computeCanaryVersion('0.1.0', '0.0.1', '0.0.2-canary.3'), '0.1.0-canary.1');

  assert.deepEqual(
    resolvePublishPlan({ channel: 'canary', localVersion: '0.0.1', publishedLatest: '0.0.1', publishedCanary: '0.0.2-canary.4' }),
    { version: '0.0.2-canary.5', distTag: 'canary' }
  );
  assert.deepEqual(
    resolvePublishPlan({ channel: 'latest', tagName: 'v0.1.0', localVersion: '0.0.1', publishedLatest: '0.0.1', publishedCanary: '0.0.2-canary.5' }),
    { version: '0.1.0', distTag: 'latest' }
  );
  assert.throws(
    () => resolvePublishPlan({ channel: 'latest', tagName: 'v0.0.1', localVersion: '0.0.1', publishedLatest: '0.0.1' }),
    /greater than published latest/
  );
});
