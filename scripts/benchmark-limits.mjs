import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { loadApps } from '../src/definition.mjs';
import { entityCollection } from '../src/entities.mjs';
import { createEntityOperations } from '../src/entity-operations.mjs';
import { createAppServer } from '../src/server.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { backupStorage, migrateStorage, restoreStorage } from '../src/storage-snapshot.mjs';

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx] * 100) / 100;
}

export async function runLimitsBenchmark() {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-limits-bench-'));
  const appsDir = join(dir, 'apps');
  const dataDir = join(dir, 'data');
  const candidateAppsDir = join(dir, 'candidate-apps');
  const restoredDir = join(dir, 'restored');
  mkdirSync(appsDir, { recursive: true });
  mkdirSync(candidateAppsDir, { recursive: true });

  try {
    // 1. Seed representative app with paginated workflow (1,000 rows) and typed entity (500 CSV rows).
    const workflowApp = {
      version: 1,
      id: 'ops-scale',
      title: 'Ops Scale Check',
      entities: [{
        id: 'vendors',
        label: 'Vendors',
        fields: [
          { id: 'code', label: 'Code', type: 'text', required: true },
          { id: 'name', label: 'Name', type: 'text', required: true },
          { id: 'budget', label: 'Budget', type: 'number', currency: 'USD', required: true }
        ]
      }],
      pages: [{
        id: 'home',
        title: 'Queue',
        blocks: [
          {
            type: 'workflow',
            id: 'queue',
            heading: 'Requests',
            fieldLabel: 'Item',
            pageSize: 25,
            initial: 'queued',
            states: [
              { id: 'queued', label: 'Queued', next: ['done'] },
              { id: 'done', label: 'Done' }
            ],
            durable: {
              timers: [{ state: 'queued', delayMs: 1000, next: 'done' }]
            }
          }
        ]
      }]
    };
    const migratedApp = structuredClone(workflowApp);
    migratedApp.pages[0].blocks[0].states = [
      { id: 'queued', label: 'Queued', next: ['archived'] },
      { id: 'archived', label: 'Archived' }
    ];
    migratedApp.pages[0].blocks[0].durable = {
      timers: [{ state: 'queued', delayMs: 1000, next: 'archived' }]
    };

    writeFileSync(join(appsDir, 'ops-scale.json'), JSON.stringify(workflowApp));
    writeFileSync(join(candidateAppsDir, 'ops-scale.json'), JSON.stringify(migratedApp));

    const storage = createFileStorage(dataDir, { maxRows: 5000, maxBytes: 16 * 1024 * 1024 });
    const nowMs = Date.parse('2026-12-07T16:00:00Z');
    const dueRows = Array.from({ length: 1000 }, (_, i) => ({
      id: 'w-' + i,
      text: 'Procurement request #' + i,
      state: 'queued',
      createdAt: new Date(nowMs - 10_000).toISOString(),
      updatedAt: new Date(nowMs - 10_000).toISOString(),
      run: {
        timer: i < 500 ? { state: 'queued', next: 'done', dueAt: nowMs - 1000, status: 'waiting' } : undefined,
        jobs: [],
        history: []
      }
    }));
    storage.save('workflow', 'ops-scale', 'queue', dueRows);

    // 2. Measure CSV dry-run preview & commit import on 500 entity rows.
    const csvLines = ['code,name,budget'];
    for (let i = 0; i < 500; i++) {
      csvLines.push(`V-${String(i).padStart(4, '0')},"Vendor ${i}",${(100 + (i % 50)).toFixed(2)}`);
    }
    const csvText = csvLines.join('\n');
    const entitiesMap = entityCollection(workflowApp);
    const ops = createEntityOperations({
      entities: entitiesMap,
      readEntity: entityId => storage.read('entity', 'ops-scale', entityId),
      saveEntity: (entityId, nextRows) => storage.save('entity', 'ops-scale', entityId, nextRows)
    });

    const tPreview0 = performance.now();
    const preview = ops.previewImport('vendors', csvText);
    const csvPreviewMs = Math.round((performance.now() - tPreview0) * 100) / 100;

    const tCommit0 = performance.now();
    const committed = ops.commitImport('vendors', csvText, preview.digest);
    const csvCommitMs = Math.round((performance.now() - tCommit0) * 100) / 100;
    if (committed.imported !== 500) throw new Error('Expected 500 imported rows, got ' + committed.imported);

    // 3. Measure HTTP paginated read latency + background worker scan lag.
    const registry = createBuiltinRegistry();
    const latencies = [];
    let workerScanMs = 0;
    let workerTicks = 0;

    const server = createAppServer({
      directory: appsDir,
      dataDirectory: dataDir,
      registry,
      storage,
      workflow: { pollMs: 20, now: () => nowMs },
      getDefinitions: () => loadApps(appsDir, registry)
    });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    const origin = 'http://127.0.0.1:' + server.address().port;

    // Wait for initial worker tick to process 500 due timers.
    const tWorker0 = performance.now();
    for (let i = 0; i < 60; i++) {
      const currentRows = storage.read('workflow', 'ops-scale', 'queue');
      if (currentRows.filter(r => r.state === 'done').length === 500) {
        workerTicks++;
        break;
      }
      await new Promise(r => setTimeout(r, 10));
    }
    workerScanMs = Math.round((performance.now() - tWorker0) * 100) / 100;
    if (!workerTicks) throw new Error('Expected worker to transition 500 due timers.');

    // Warmup + 30 HTTP requests against 1,000-row paginated queue.
    for (let i = 0; i < 5; i++) {
      const w = await fetch(origin + '/ops-scale');
      await w.text();
    }
    for (let i = 0; i < 30; i++) {
      const tReq = performance.now();
      const res = await fetch(origin + '/ops-scale?page=' + ((i % 4) + 1));
      await res.text();
      latencies.push(performance.now() - tReq);
    }
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    latencies.sort((a, b) => a - b);

    // 4. Measure backup, offline migration rehearsal, and restore.
    const snapshotPath = join(dir, 'snapshot.json');
    const migratedPath = join(dir, 'migrated.json');
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify([{ app: 'ops-scale', workflow: 'queue', states: { done: 'archived' } }]));

    const tBackup0 = performance.now();
    backupStorage(dataDir, snapshotPath);
    const backupMs = Math.round((performance.now() - tBackup0) * 100) / 100;

    const tMigrate0 = performance.now();
    migrateStorage(snapshotPath, planPath, migratedPath, { targetAppsDirectory: candidateAppsDir });
    const migrateMs = Math.round((performance.now() - tMigrate0) * 100) / 100;

    const tRestore0 = performance.now();
    restoreStorage(migratedPath, restoredDir);
    const restoreMs = Math.round((performance.now() - tRestore0) * 100) / 100;

    // 5. Measure storage growth bytes per record.
    const workflowBytes = statSync(join(dataDir, 'ops-scale.queue.json')).size;
    const entityBytes = statSync(join(dataDir, 'entities', 'ops-scale.vendors.json')).size;

    return {
      measuredAt: new Date().toISOString(),
      nodeVersion: process.version,
      platform: process.platform + '/' + process.arch,
      httpPaginated1kRows: {
        requests: latencies.length,
        p50Ms: percentile(latencies, 50),
        p95Ms: percentile(latencies, 95)
      },
      workerScan500Timers: {
        completed: workerTicks > 0,
        elapsedMs: workerScanMs
      },
      csv500Rows: {
        previewMs: csvPreviewMs,
        commitMs: csvCommitMs
      },
      snapshotOperationsMs: {
        backupMs,
        migrateMs,
        restoreMs
      },
      storageFootprint: {
        workflowBytesFor1kRows: workflowBytes,
        bytesPerWorkflowRow: Math.round(workflowBytes / 1000),
        entityBytesFor500Rows: entityBytes,
        bytesPerEntityRow: Math.round(entityBytes / 500)
      }
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await runLimitsBenchmark();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('Sintheto Operational Limits Benchmark (' + report.nodeVersion + ' on ' + report.platform + ')');
    console.log('  HTTP paginated GET (1,000 rows, pageSize=25): p50=' + report.httpPaginated1kRows.p50Ms + 'ms, p95=' + report.httpPaginated1kRows.p95Ms + 'ms');
    console.log('  Worker 500 due timers: elapsed=' + report.workerScan500Timers.elapsedMs + 'ms');
    console.log('  CSV 500 rows: preview=' + report.csv500Rows.previewMs + 'ms, commit=' + report.csv500Rows.commitMs + 'ms');
    console.log('  Snapshot ops: backup=' + report.snapshotOperationsMs.backupMs + 'ms, migrate=' + report.snapshotOperationsMs.migrateMs + 'ms, restore=' + report.snapshotOperationsMs.restoreMs + 'ms');
    console.log('  Storage growth: ' + report.storageFootprint.bytesPerWorkflowRow + ' B/workflow row, ' + report.storageFootprint.bytesPerEntityRow + ' B/entity row');
  }
}
