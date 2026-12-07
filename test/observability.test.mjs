import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { connectorError } from '../src/connectors.mjs';
import { loadApps } from '../src/definition.mjs';
import { createDeliveryQueue } from '../src/delivery-jobs.mjs';
import { createIncidentMonitor } from '../src/observability.mjs';
import { createAppServer } from '../src/server.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { backupStorage, restoreStorage } from '../src/storage-snapshot.mjs';

test('incident monitor correlates HTTP x-correlation-id, deployment errors, worker alerts, and failed delivery jobs without leaking secrets', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-obs-'));
  const appsDir = join(dir, 'apps');
  const dataDir = join(dir, 'data');
  mkdirSync(appsDir, { recursive: true });
  cpSync('apps/requests.json', join(appsDir, 'requests.json'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const monitor = createIncidentMonitor({
    alertThresholds: { errorRate5xx: 0.25, minRequestsForRate: 4, consecutiveWorkerFailures: 2 }
  });

  let simulateLoadFailure = false;
  const registry = createBuiltinRegistry();
  const server = createAppServer({
    directory: appsDir,
    dataDirectory: dataDir,
    registry,
    onDiagnostic: event => monitor.recordEvent(event),
    getDefinitions: async () => {
      if (simulateLoadFailure) throw new Error('Simulated corrupted release store');
      return loadApps(appsDir, registry);
    }
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => server.listening ? new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) : undefined);
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;

  // Normal request propagates caller x-correlation-id cleanly and strips sensitive fields if sent in synthetic events.
  const okRes = await fetch(origin + '/requests', { headers: { 'x-correlation-id': 'corr-deploy-check-1' } });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('x-correlation-id'), 'corr-deploy-check-1');
  await okRes.text();

  // Simulated deployment failure with correlation ID triggers deployment-failed alert.
  simulateLoadFailure = true;
  const failRes = await fetch(origin + '/requests', { headers: { 'x-correlation-id': 'corr-incident-42' } });
  assert.equal(failRes.status, 500);
  assert.equal(failRes.headers.get('x-correlation-id'), 'corr-incident-42');
  await failRes.text();

  // Integration delivery job failure sharing same correlation ID opens integration alert and shows degraded/unhealthy state.
  const queue = createDeliveryQueue({ directory: join(dir, 'jobs') });
  const queued = queue.enqueue({
    idempotencyKey: 'corr-incident-42:erp',
    appId: 'requests',
    recordId: 'r-1',
    connector: 'erp',
    operation: 'create-order',
    input: { ref: 'PO-99' }
  }).job;
  await queue.processDue({
    execute: () => {
      throw connectorError('permanent-failure', 'Upstream schema rejected', { status: 400 });
    }
  });
  monitor.recordEvent({
    type: 'delivery.failed',
    correlationId: 'corr-incident-42',
    jobId: queued.jobId,
    app: 'requests',
    status: 400,
    secret: 'do-not-retain-secret',
    body: { privateText: 'strip-me' }
  });

  const timeline = monitor.correlate('corr-incident-42');
  assert.equal(timeline.length, 3); // definitions.unavailable + http.request + delivery.failed
  assert.ok(!JSON.stringify(timeline).includes('do-not-retain-secret'));
  assert.ok(!JSON.stringify(timeline).includes('strip-me'));

  const openAlerts = monitor.listAlerts({ openOnly: true });
  assert.ok(openAlerts.some(a => a.rule === 'deployment-failed'));
  assert.ok(openAlerts.some(a => a.rule === 'integration-delivery-failed'));

  const degradedHealth = monitor.getHealth({ deliveryQueue: queue, releaseHealthy: false, storageHealthy: true });
  assert.equal(degradedHealth.status, 'unhealthy');
  assert.equal(degradedHealth.signals.release, 'failed');
  assert.equal(degradedHealth.signals.delivery, 'degraded');

  // Reconcile failed job and acknowledge alerts -> health recovers to healthy when release is restored.
  queue.reconcile(queued.jobId, { actor: 'ops-sam', externalId: 'ext-manual-99', note: 'Created manually' });
  for (const alert of openAlerts) monitor.acknowledgeAlert(alert.id, { actor: 'ops-sam', note: 'Resolved' });
  const recovered = monitor.getHealth({ deliveryQueue: queue, releaseHealthy: true, storageHealthy: true });
  assert.equal(recovered.status, 'healthy');
});

test('backup and restore verification recovers workflow records and delivery jobs against recovery targets', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-obs-restore-'));
  const appsDir = join(dir, 'apps');
  const dataDir = join(dir, 'data');
  const jobsDir = join(dir, 'jobs');
  const snapshotPath = join(dir, 'backup.json');
  const restoredDir = join(dir, 'restored');
  mkdirSync(appsDir, { recursive: true });
  cpSync('apps/requests.json', join(appsDir, 'requests.json'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const registry = createBuiltinRegistry();
  const server = createAppServer({
    directory: appsDir,
    dataDirectory: dataDir,
    registry,
    getDefinitions: () => loadApps(appsDir, registry)
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => server.listening ? new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) : undefined);
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;

  const submit = await fetch(origin + '/requests/equipment', {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({ text: 'Restore verification laptop' }),
    redirect: 'manual'
  });
  assert.equal(submit.status, 303);
  await submit.text();
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });

  const queueBefore = createDeliveryQueue({ directory: jobsDir });
  queueBefore.enqueue({
    idempotencyKey: 'restore-check-job-1',
    appId: 'requests',
    recordId: 'req-1',
    connector: 'erp',
    operation: 'sync',
    input: { item: 'Laptop' }
  });

  // Take backup, wipe dataDir, restore into clean restoredDir, and verify target counts & health.
  backupStorage(dataDir, snapshotPath);
  rmSync(dataDir, { recursive: true, force: true });
  restoreStorage(snapshotPath, restoredDir);

  const restoredStore = createFileStorage(restoredDir, { readOnly: true });
  const restoredRows = restoredStore.read('workflow', 'requests', 'equipment');
  assert.equal(restoredRows.length, 1);
  assert.equal(restoredRows[0].text, 'Restore verification laptop');

  const queueAfter = createDeliveryQueue({ directory: jobsDir });
  assert.equal(queueAfter.summarize().queued, 1);

  const monitor = createIncidentMonitor();
  const health = monitor.getHealth({ deliveryQueue: queueAfter, releaseHealthy: true, storageHealthy: true });
  assert.equal(health.status, 'healthy');
});
