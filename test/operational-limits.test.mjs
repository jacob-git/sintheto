import assert from 'node:assert/strict';
import test from 'node:test';
import { runLimitsBenchmark } from '../scripts/benchmark-limits.mjs';

test('operational limits benchmark meets documented response, worker, CSV, backup, and storage targets', async () => {
  const report = await runLimitsBenchmark();

  assert.equal(report.httpPaginated1kRows.requests, 30);
  assert.ok(report.httpPaginated1kRows.p95Ms < 150, 'Paginated p95 latency exceeded limit: ' + report.httpPaginated1kRows.p95Ms);

  assert.equal(report.workerScan500Timers.completed, true);
  assert.ok(report.workerScan500Timers.elapsedMs < 750, 'Worker scan exceeded limit: ' + report.workerScan500Timers.elapsedMs);

  assert.ok(report.csv500Rows.previewMs < 500, 'CSV preview exceeded limit: ' + report.csv500Rows.previewMs);
  assert.ok(report.csv500Rows.commitMs < 500, 'CSV commit exceeded limit: ' + report.csv500Rows.commitMs);

  const totalSnapshotMs = report.snapshotOperationsMs.backupMs +
    report.snapshotOperationsMs.migrateMs +
    report.snapshotOperationsMs.restoreMs;
  assert.ok(totalSnapshotMs < 1500, 'Snapshot backup/migrate/restore exceeded limit: ' + totalSnapshotMs);

  assert.ok(report.storageFootprint.bytesPerWorkflowRow > 0 && report.storageFootprint.bytesPerWorkflowRow < 2048);
  assert.ok(report.storageFootprint.bytesPerEntityRow > 0 && report.storageFootprint.bytesPerEntityRow < 2048);
});
