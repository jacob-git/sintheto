# Data and security operating policy

This policy governs pilot and self-hosted Sintheto deployments using [data-governance.mjs](../src/data-governance.mjs) (`dataGovernancePolicy`).

## Supported data types and exclusions

- **Supported**: operational text strings (bounded by `form-limits.mjs`), finite numbers and fixed-scale decimals (`USD`, `EUR`, `GBP`), booleans, ISO `YYYY-MM-DD` dates and `HH:MM` times, typed internal record links, and workflow audit timelines.
- **Excluded without dedicated host controls**: payment card data (PCI), regulated clinical records (PHI), government identification numbers, and raw third-party credentials inside blueprints, entity rows, or audit logs.

## Where data lives and who can access it

| Store | Filesystem location | Access boundary |
| --- | --- | --- |
| App blueprints & release pins | `./apps` or `--release-dir/releases.json` | Owner/release operators (`workspace-admin`, `uid`-verified reviewer) |
| Workflow queues & timers | `--data-dir/<app>.<workflow>.json` | App `readRoles`/`writeRoles` and workflow `submitRoles`/`reviewRoles` |
| Entity collections | `--data-dir/entities/<app>.<entity>.json` | App `readRoles`/`writeRoles` (`createEntityOperations`) |
| Idempotent delivery receipts | `--data-dir/receipts/<app>.<workflow>.<id>.json` | Background worker and operator inspection |
| External connector credentials | `<connectionDir>/connections.json` + `secrets.json` | Scoped `(workspaceId, appId, environment, connectorId)`; encrypted with AES-256-GCM; managed only by `workspace-admin` or assigned `ownerRole` |
| Production audit logs | `<auditDir>/production.audit.jsonl` | SHA-256 hash-chained & HMAC-signed; metadata only (zero payloads/secrets) |

## Retention, export, deletion, and secret rotation

- **Retention defaults**: active operational records remain until archived or deleted; production audit logs retain 90 days active before archival via `pruneExpired`; scheduled offline backups retain 30 days; host sessions cap at 24 hours (`createHostSessions`).
- **Subject export**: use `exportSubjectData({ storage, appId, entities, workflows, match })` to export all records matching a subject without mixing collections across apps.
- **Subject deletion**: use `deleteSubjectData({ storage, appId, scope, collectionId, recordId, actor, audit })` to remove records atomically, verify removal, and log `governance.record-deleted` without retaining deleted values.
- **Secret rotation**: use `rotateConnectionSecret({ connectionStore, scope, newSecret, probe, actor, audit })` to rotate credentials inside the isolated secret store, re-verify connectivity immediately, and record an audit trail without exposing key material.

## Dependencies and vulnerability response

- **Dependencies**: Sintheto ships with zero third-party runtime dependencies (`AGENTS.md`). Every optional package (such as `@pallattu/*`) must declare zero transitive runtime dependencies.
- **Vulnerability reporting**: follow [SECURITY.md](../SECURITY.md) through private owner contact; target acknowledgment is within 24 hours, compromised connection revocation within 15 minutes (`connectionStore.revoke`), and full restore recovery within 30 minutes.
