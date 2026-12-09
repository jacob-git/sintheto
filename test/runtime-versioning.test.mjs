import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  checkRuntimeUpgrade,
  compareSemver,
  createBuiltinRegistry,
  evaluateReleasePin,
  isSemverCompatible,
  parseSemver,
  startTenantProcess
} from '../src/index.mjs';
import { exportCatalog } from '../src/catalog.mjs';
import { fingerprint } from '../src/fingerprint.mjs';
import { approveRelease, stageRelease } from '../src/releases.mjs';
import { fileURLToPath } from 'node:url';

const cli = (...args) => spawnSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });

test('semver parser, ordering, and compatibility handle prereleases, 0.x lines, 1.x lines, and downgrades', () => {
  assert.deepEqual(parseSemver('1.2.3-canary.4'), {
    major: 1, minor: 2, patch: 3, prerelease: ['canary', '4'], raw: '1.2.3-canary.4'
  });
  assert.equal(parseSemver('not-a-version'), null);

  assert.ok(compareSemver('1.0.0', '1.0.0-canary.1') > 0);
  assert.ok(compareSemver('1.0.0-canary.10', '1.0.0-canary.2') > 0);
  assert.ok(compareSemver('2.0.0', '1.9.9') > 0);

  // 0.0.x patch compatibility vs minor/downgrade breaks.
  assert.equal(isSemverCompatible('0.0.1', '0.0.2'), true);
  assert.equal(isSemverCompatible('0.0.1', '0.0.2-canary.1'), true);
  assert.equal(isSemverCompatible('0.0.2', '0.0.2-canary.1'), false);
  assert.equal(isSemverCompatible('0.0.2', '0.0.1'), false);
  assert.equal(isSemverCompatible('0.0.1', '0.1.0'), false);

  // 1.x minor compatibility vs 2.0.0 major break.
  assert.equal(isSemverCompatible('1.0.0', '1.4.2'), true);
  assert.equal(isSemverCompatible('1.2.0', '1.1.0'), false);
  assert.equal(isSemverCompatible('1.0.0', '2.0.0'), false);
});

test('evaluateReleasePin supports SemVer upgrades while failing strict-pin, downgrades, missing caps, and pack drift', () => {
  const basePin = {
    version: '1.0.0',
    catalog: 'a'.repeat(64),
    capabilities: [
      { type: 'text', provider: 'sintheto', version: '1.0.0' },
      { type: 'workflow', provider: 'sintheto', version: '1.0.0' }
    ]
  };
  const minorUpgradePin = {
    version: '1.2.0',
    catalog: 'b'.repeat(64),
    capabilities: [
      { type: 'text', provider: 'sintheto', version: '1.2.0' },
      { type: 'workflow', provider: 'sintheto', version: '1.2.0' },
      { type: 'entity-form', provider: 'sintheto', version: '1.2.0' }
    ]
  };

  assert.equal(evaluateReleasePin(basePin, basePin).exactMatch, true);
  const upgraded = evaluateReleasePin(basePin, minorUpgradePin);
  assert.equal(upgraded.compatible, true);
  assert.equal(upgraded.exactMatch, false);
  assert.equal(upgraded.mode, 'semver');

  const strict = evaluateReleasePin(basePin, minorUpgradePin, { strictPin: true });
  assert.equal(strict.compatible, false);
  assert.equal(strict.issues[0].code, 'strict-pin-mismatch');

  const majorBreak = evaluateReleasePin(basePin, {
    ...minorUpgradePin,
    version: '2.0.0'
  });
  assert.equal(majorBreak.compatible, false);
  assert.equal(majorBreak.issues[0].code, 'runtime-incompatible');

  const packDrift = evaluateReleasePin(basePin, {
    ...minorUpgradePin,
    capabilities: [...minorUpgradePin.capabilities, { type: 'connector-table', provider: 'mock-catalog', version: '1.0.0' }]
  });
  assert.equal(packDrift.compatible, false);
  assert.equal(packDrift.issues[0].code, 'pack-configuration-drift');
});

test('checkRuntimeUpgrade and CLI check-upgrade verify older compatible releases cleanly and block strict or major mismatches', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-upgrade-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const drafts = join(root, 'drafts');
  const releases = join(root, 'releases');
  const data = join(root, 'records');
  await mkdir(drafts);
  await mkdir(data);

  const blueprint = {
    version: 1,
    id: 'upgrade-desk',
    title: 'Upgrade Desk',
    blocks: [
      { type: 'workflow', id: 'requests', heading: 'Requests', fieldLabel: 'Request', initial: 'open',
        states: [{ id: 'open', label: 'Open', next: ['done'] }, { id: 'done', label: 'Done' }] }
    ]
  };
  await writeFile(join(drafts, 'desk.json'), JSON.stringify(blueprint));

  const pub = cli('publish', drafts, '--release-dir', releases);
  assert.equal(pub.status, 0, pub.stderr);

  // Simulate a ledger pinned on an older compatible release for the current version line.
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const currentSemver = parseSemver(pkg.version);
  const olderCompatible = currentSemver.patch > 0
    ? `${currentSemver.major}.${currentSemver.minor}.${currentSemver.patch - 1}`
    : `${currentSemver.major}.${currentSemver.minor}.0-canary.1`;
  const ledgerPath = join(releases, 'releases.json');
  const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
  const oldPin = {
    version: olderCompatible,
    catalog: ledger.releases[0].pin.catalog,
    capabilities: ledger.releases[0].pin.capabilities.map(cap => ({ ...cap, version: olderCompatible }))
  };
  const definitions = ledger.releases[0].definitions;
  const oldId = fingerprint({ definitions, pin: oldPin });
  ledger.active = oldId;
  ledger.releases = [{ id: oldId, pin: oldPin, definitions }];
  await writeFile(ledgerPath, JSON.stringify(ledger));

  const okCheck = cli('check-upgrade', '--release-dir', releases, '--data-dir', data);
  assert.equal(okCheck.status, 0, okCheck.stderr);
  const okReport = JSON.parse(okCheck.stdout);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.exactPinMatch, false);
  assert.equal(okReport.pinnedRuntime, olderCompatible);
  assert.equal(okReport.pinMode, 'semver');

  const strictCheck = cli('check-upgrade', '--release-dir', releases, '--strict-pin');
  assert.equal(strictCheck.status, 1);
  const strictReport = JSON.parse(strictCheck.stdout);
  assert.equal(strictReport.ok, false);
  assert.equal(strictReport.pinIssues[0].code, 'strict-pin-mismatch');

  // Serving an older patch release fails under --strict-pin, succeeds under default SemVer mode.
  const strictServe = cli('serve', '--release-dir', releases, '--data-dir', data, '--strict-pin');
  assert.equal(strictServe.status, 1);
  assert.match(strictServe.stderr, /strict pin mode/i);

  const registry = createBuiltinRegistry();
  const report = await checkRuntimeUpgrade({ directory: releases, registry });
  assert.equal(report.ok, true);
  assert.equal(report.currentRuntime, pkg.version);

  // Confirm major version incompatibility fails checkRuntimeUpgrade cleanly.
  const futurePin = {
    version: '2.0.0',
    catalog: ledger.releases[0].pin.catalog,
    capabilities: ledger.releases[0].pin.capabilities.map(cap => ({ ...cap, version: '2.0.0' }))
  };
  const futureId = fingerprint({ definitions, pin: futurePin });
  ledger.active = futureId;
  ledger.releases = [{ id: futureId, pin: futurePin, definitions }];
  await writeFile(ledgerPath, JSON.stringify(ledger));

  const majorFail = await checkRuntimeUpgrade({ directory: releases, registry });
  assert.equal(majorFail.ok, false);
  assert.equal(majorFail.pinIssues[0].code, 'runtime-incompatible');

  // Verify stage/approve still keep working seamlessly with default SemVer options.
  const reviewReleases = join(root, 'review-releases');
  const staged = await stageRelease({
    drafts,
    directory: reviewReleases,
    registry,
    resolveOperator: () => ({ uid: 100, username: 'prep' })
  });
  await approveRelease({
    reviewId: staged.id,
    directory: reviewReleases,
    registry,
    resolveOperator: () => ({ uid: 101, username: 'approver' })
  });
  const catalog = exportCatalog(registry);
  assert.ok(catalog.runtimeVersion);
});

test('startTenantProcess supports explicit runtimeWorker and runtimeChannel for side-by-side upgrades', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-multi-ver-'));
  const hostModule = join(root, 'host.mjs');
  const workerPath = fileURLToPath(new URL('../src/tenant-process-worker.mjs', import.meta.url));
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  t.after(() => rm(root, { recursive: true, force: true }));

  await writeFile(hostModule, `
    export default () => ({
      authenticate(req, tenantId) {
        return req.headers.cookie === 'tenant=' + tenantId
          ? { tenantId, actor: { id: 'u1', roles: ['member'] } }
          : null;
      }
    });
  `);

  assert.throws(() => startTenantProcess({
    root, tenantId: 'bad', hostModule, runtimeChannel: 'bad channel with spaces'
  }), /runtimeChannel/);

  const symlinkWorker = join(root, 'worker-link.mjs');
  await symlink(workerPath, symlinkWorker);
  assert.throws(() => startTenantProcess({
    root, tenantId: 'bad', hostModule, runtimeWorker: symlinkWorker
  }), /symbolic link/);

  const canary = startTenantProcess({
    root,
    tenantId: 'canary-tenant',
    hostModule,
    runtimeWorker: workerPath,
    runtimeChannel: 'canary'
  });
  t.after(() => canary.stop());

  const info = await canary.ready;
  assert.equal(canary.runtimeChannel, 'canary');
  assert.equal(info.runtimeChannel, 'canary');
  assert.equal(info.runtimeVersion, pkg.version);
});
