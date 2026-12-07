# Operator onboarding: validating, releasing, and operating Sintheto

This guide walks an operator through installing, validating, releasing, securing, and troubleshooting Sintheto apps.

## 1. Install and validate blueprints

With Node.js 22 or newer, install `@pallattu/sintheto`, verify blueprints against the exact host flags, and confirm installed pack compatibility:

```sh
npm install @pallattu/sintheto
npx sintheto validate ./drafts
npx sintheto catalog > host-catalog.json
```

If optional packs such as `@pallattu/table`, `@pallattu/charts`, or `@pallattu/deck` are enabled, verify version alignment with [compatibility diagnostics](compatibility.md).

## 2. Publish with an independent approval gate

Keep draft JSON separate from live releases. Stage candidate blueprints under a host-controlled `--release-dir` and approve from a second trusted operator account:

```sh
npx sintheto check-release ./drafts --release-dir ./releases --data-dir ./records
npx sintheto stage ./drafts --release-dir ./releases
npx sintheto approve <review-id> --release-dir ./releases
npx sintheto serve --release-dir ./releases --data-dir ./records
```

See the [release guide](releases.md) for rollback commands and `traceReleaseAndActions` audit traceability.

## 3. Configure host identity, workspace roles, and external connections

- **Authentication**: wire `createHostSessions` and `createWorkspaceAdmin` ([workspace administration](workspace-admin.md)) into `createAppServer({ requireIdentity: true, authenticate })` so role downgrades and removed members lose access immediately across records, exports, workflows, and connectors.
- **Scoped credentials**: manage external API tokens via `createConnectionStore` ([connectors](connectors.md)), scoped strictly by `(workspaceId, appId, environment, connectorId)` outside blueprints and exports.

## 4. Diagnose common operational failures

| Failure | Where to check | Recovery steps |
| --- | --- | --- |
| Release or pack version mismatch | `diagnoseCompatibility(...)` or `check-release` stderr | Install the exact matching `@pallattu/*` version (`0.4.0` or `0.5.0`) or roll back (`npx sintheto rollback <release-id>`). |
| Expired or revoked external connection | `formatRecoveryGuidance(connection)` / `testConnection(scope)` | Identify the scope and accountable `ownerRole`, call `reconnect(scope, { secret })` with refreshed credentials, run `testConnection`, then `deliveryQueue.replay(jobId)`. |
| Data corruption or failed migration | `monitor.correlate(correlationId)` & snapshots | Stop server/workers, run `npx sintheto restore ./snapshot.json --data-dir ./.sintheto-restored`, verify record & queue counts, and check `monitor.getHealth()`. |

For detailed recovery targets, see the [operations runbook](operations-runbook.md) and [data & security policy](data-security-policy.md).
