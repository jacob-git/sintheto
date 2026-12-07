import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProductionAudit, traceReleaseAndActions } from '../src/audit.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { fingerprint } from '../src/fingerprint.mjs';
import { approveRelease, stageRelease } from '../src/releases.mjs';

test('production audit verifies SHA-256 hash chain, HMAC signature, tamper detection, and retention archival', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-audit-'));
  let clock = Date.parse('2026-01-01T00:00:00Z');
  try {
    const audit = createProductionAudit({
      directory: dir,
      retentionDays: 30,
      signingSecret: 'prod-audit-hmac-key',
      now: () => clock
    });

    audit.record({
      eventType: 'release.approved',
      actor: 'alice',
      releaseId: 'r'.repeat(64),
      checksPassed: ['validate', 'check-release'],
      capabilities: ['text', 'workflow'],
      rawSecret: 'must-not-appear-in-log'
    });
    clock += 10 * 86_400_000;
    audit.record({
      eventType: 'workflow.decide',
      actor: 'bob',
      appId: 'northline',
      releaseId: 'r'.repeat(64),
      definitionHash: 'd'.repeat(64),
      action: 'approve',
      recordId: 'req-42',
      correlationId: 'corr-1'
    });
    clock += 45 * 86_400_000;
    audit.record({
      eventType: 'workflow.decide',
      actor: 'carol',
      appId: 'northline',
      releaseId: 'r'.repeat(64),
      definitionHash: 'd'.repeat(64),
      action: 'complete',
      recordId: 'req-43',
      correlationId: 'corr-2'
    });

    assert.equal(audit.verifyChain().ok, true);
    assert.equal(audit.verifyChain().count, 3);
    const logBody = readFileSync(join(dir, 'production.audit.jsonl'), 'utf8');
    assert.ok(!logBody.includes('must-not-appear-in-log'));

    // Prune entries older than 30 days relative to current clock (entry 1 & 2 expired, entry 3 active).
    const pruned = audit.pruneExpired();
    assert.equal(pruned.archivedCount, 2);
    assert.equal(pruned.remainingCount, 1);
    assert.ok(pruned.archivePath);
    assert.equal(audit.verifyChain().ok, true);
    assert.equal(audit.verifyChain().count, 1);

    // Tamper with remaining line -> verifyChain detects tampering cleanly.
    const lines = readFileSync(join(dir, 'production.audit.jsonl'), 'utf8').trim().split('\n');
    const tampered = JSON.parse(lines[0]);
    tampered.actor = 'mallory';
    writeFileSync(join(dir, 'production.audit.jsonl'), JSON.stringify(tampered) + '\n');
    const check = audit.verifyChain();
    assert.equal(check.ok, false);
    assert.match(check.reason, /tamper/i);

    // Appending corrupt line also caught cleanly.
    appendFileSync(join(dir, 'production.audit.jsonl'), '{broken-json\n');
    assert.equal(audit.verifyChain().ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('traceReleaseAndActions joins staged+approved release ledger with runtime action history', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-trace-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const draftsDir = join(dir, 'drafts');
  const releaseDir = join(dir, 'releases');
  const auditDir = join(dir, 'audit');
  const registry = createBuiltinRegistry();
  const appDef = {
    version: 1,
    id: 'northline-lite',
    title: 'Northline Lite',
    pages: [
      { id: 'home', title: 'Home', blocks: [{ type: 'text', heading: 'Spend', body: 'Track requests' }] }
    ]
  };
  await import('node:fs/promises').then(fs => fs.mkdir(draftsDir, { recursive: true }));
  writeFileSync(join(draftsDir, 'northline.json'), JSON.stringify(appDef));

  const staged = await stageRelease({
    drafts: draftsDir,
    directory: releaseDir,
    registry,
    resolveOperator: () => ({ uid: 1001, username: 'release-prep' })
  });
  const approvedId = await approveRelease({
    reviewId: staged.id,
    directory: releaseDir,
    registry,
    resolveOperator: () => ({ uid: 1002, username: 'release-approver' })
  });

  const audit = createProductionAudit({ directory: auditDir, signingSecret: 'trace-secret' });
  const defHash = fingerprint(appDef);
  audit.record({
    eventType: 'release.approved',
    actor: 'release-approver',
    appId: 'northline-lite',
    releaseId: approvedId,
    definitionHash: defHash,
    checksPassed: ['validate', 'runtimePin'],
    capabilities: ['text']
  });
  audit.record({
    eventType: 'workflow.decide',
    actor: 'finance-reviewer',
    appId: 'northline-lite',
    releaseId: approvedId,
    definitionHash: defHash,
    action: 'approve',
    recordId: 'rec-900',
    correlationId: 'req-trace-1'
  });

  const traced = traceReleaseAndActions({
    releaseDirectory: releaseDir,
    auditDirectory: auditDir,
    releaseId: approvedId,
    signingSecret: 'trace-secret'
  });

  assert.equal(traced.chainVerified, true);
  assert.equal(traced.active, true);
  assert.equal(traced.apps[0].appId, 'northline-lite');
  assert.equal(traced.apps[0].definitionHash, defHash);
  assert.equal(traced.operations.length, 2);
  assert.equal(traced.operations[1].review.preparedBy.username, 'release-prep');
  assert.equal(traced.operations[1].review.approver.username, 'release-approver');
  assert.equal(traced.auditEntries.length, 2);
  assert.equal(traced.auditEntries[1].recordId, 'rec-900');
});
