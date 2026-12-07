# Operations runbook: incidents, health, and recovery

This guide covers incident detection, request-to-job correlation, backup cadence, recovery targets, and restore verification for self-hosted or embedded Sintheto deployments.

## Structured diagnostics and correlation

- **Correlation IDs**: every HTTP request accepts an `x-correlation-id` header (`/^[a-zA-Z0-9._-]{4,64}$/`) or generates a fresh UUID on entry, returns it on `x-correlation-id`, and propagates it into `onDiagnostic` (`http.request`, `definitions.skipped`, `definitions.unavailable`, `workflow.rejected`) and `writeAudit` (`action.completed`) without logging form inputs, cookies, or secrets.
- **Incident monitor & alerts**: wire `onDiagnostic` and delivery queue events into `createIncidentMonitor` ([observability.mjs](../src/observability.mjs)). Sensitive keys are stripped automatically, and alert rules open actionable incidents for `deployment-failed`, `worker-failing`, `integration-delivery-failed`, and `http-error-spike`.
- **Health checks**: call `monitor.getHealth({ deliveryQueue, releaseHealthy, storageHealthy })` to inspect unified `healthy`, `degraded`, and `unhealthy` signals across storage, release loading, background workers, and outbound delivery jobs.

## Backup frequency and recovery targets

| Target | Single-host policy | Verification |
| --- | --- | --- |
| Scheduled backup cadence | Daily automated snapshot of `--data-dir` plus `--release-dir` after pausing writes/workers | `node src/cli.mjs backup <snapshot.json> --data-dir ./.sintheto` |
| Pre-release & pre-migration backup | Mandatory snapshot immediately before every structural change or migration | Checked automatically before running `migrate` |
| Recovery Point Objective (RPO) | Up to 24 hours on daily schedule; 0 data loss for controlled pre-release windows | Restore snapshot checksum + record counts |
| Recovery Time Objective (RTO) | Within 30 minutes to restore, validate blueprint pins, and resume pending work | Verified in restore drills |

## Diagnosing a failed deployment or integration

1. Collect the `x-correlation-id` from the failed HTTP response, release alert, or delivery job record.
2. Call `monitor.correlate(correlationId)` to inspect the timeline across HTTP requests, definition load failures (`definitions.unavailable`), worker errors, and delivery outcomes (`delivery.failed` / `delivery.uncertain`).
3. For release/definition failures: run `node src/cli.mjs validate ./apps` and `diagnoseCompatibility(...)` or inspect `releases.json` (`traceReleaseAndActions`), then roll back with `rollbackRelease` / `stage-rollback` if needed.
4. For integration failures: inspect `deliveryQueue.listJobs({ status: 'failed' })` or `uncertain` jobs, check connection status with `connectionStore.testConnection(scope)`, reconnect if expired, and call `deliveryQueue.replay(jobId)` (idempotent) or `deliveryQueue.reconcile(jobId, ...)` (non-idempotent).

## Routine backup, restore, and target check

1. Stop the running server and worker process before restoring into a clean directory:
   ```sh
   node src/cli.mjs restore ./snapshot.json --data-dir ./.sintheto-restored
   ```
2. Verify restored workflow/entity record counts match expectations and reload any persisted delivery queue (`createDeliveryQueue`) to ensure interrupted `'delivering'` jobs transition safely to `'uncertain'` for operator review rather than silently dropping.
3. Re-run `node src/cli.mjs check-release ./apps --release-dir ./releases --data-dir ./.sintheto-restored` before starting traffic, then confirm `monitor.getHealth(...)` returns `status: 'healthy'`.
