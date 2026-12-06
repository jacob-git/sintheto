import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAuthoring } from '../scripts/evaluate-authoring.mjs';

test('scripted authoring evaluation measures outcomes without a live provider', async () => {
  const report = await evaluateAuthoring();
  assert.equal(report.mode, 'scripted-offline-adapter');
  assert.equal(report.providerCalls, 0);
  assert.match(report.catalogSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(report.outcomes.map(result => [result.job, result.previewReady, result.followUps, result.corrections, result.rejected]), [
    ['starter-title', true, 0, 0, 0],
    ['workflow-threshold', true, 0, 0, 0],
    ['ambiguous-intent', true, 1, 0, 0],
    ['missing-capability', false, 0, 0, 0],
    ['repair-invalid-output', true, 0, 1, 1],
    ['stale-edit', false, 0, 0, 1]
  ]);
  assert.ok(report.outcomes.every(result => result.elapsedMs >= 0 && result.maxRequestBytes > 0));
});
