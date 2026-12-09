# Flagship integration spec: Northline Spend Desk to external ERP

**Status:** Reference HTTP connector pack available in [examples/webhook-connector](../examples/webhook-connector/README.md); ready for pilot review (`SIN-701`) and live staging test-account verification (`SIN-706`). Runtime building blocks (`SIN-702` through `SIN-705`, `SIN-707`, `SIN-708`) are implemented and tested locally against HTTP fixtures.

## 1. Handoff summary (`SIN-701`)

- **Flagship workflow:** Northline Spend Desk (`apps/northline.json`, `spend` workflow).
- **Manual step eliminated:** re-typing approved purchase requests (supplier, cost center, amount, requestor, approval timestamp) into the external ERP or accounting portal.
- **External system & operation:** External purchasing API (`erp.create-order` / `erp.list-orders`), configured under a strict `(workspaceId, appId, environment, connectorId)` scope (`src/connections.mjs`).
- **Initiating event:** Reviewer approves a spend request (`submitted`/`escalated` -> `approved`), enqueuing a durable outbound delivery job keyed by `northline:<releaseId>:<recordId>:erp.create-order` (`src/delivery-jobs.mjs`).
- **Expected result:** One purchase order record created in the external ERP (verified via `Idempotency-Key`), and the external `externalId` stored back on the Sintheto job record.
- **Accountable operator (`ownerRole`):** `finance-ops` (for connection setup, credential rotation, replay, and manual reconciliation).

## 2. Field mapping & permissions

| Source (Northline `spend`) | Target (`erp.create-order` input) | Conversion / Constraint | Contract reference |
| --- | --- | --- | --- |
| `id` | `ref` | Text slug (`<= 128` chars) | [connectors.md](connectors.md) |
| `supplier` | `supplier` | `trim`, required text | [connector-mapping.mjs](../src/connector-mapping.mjs) |
| `team` | `costCenter` | `trim`, mapped category | [connector-mapping.mjs](../src/connector-mapping.mjs) |
| `amount` | `totalCents` / decimal | Fixed-scale currency precision (`USD`) | [data-semantics.md](data-semantics.md) |

- **Required pack permissions:** `erp:read`, `erp:write` explicitly granted per app via `connectorGrants`.
- **Credential boundary:** API key or bearer token stored only in `createConnectionStore` outside blueprints, drafts, exports, and logs.

## 3. Failure modes and operator recovery

| Failure case | Runtime classification | Automatic behavior | Operator action |
| --- | --- | --- | --- |
| Bad field value or missing supplier | `invalid-input` | Rejected before HTTP dispatch; zero retries | Fix field or reconcile in Studio (`/__sintheto/studio/mapping`) |
| Token expired or revoked (`401`/`403`) | `permission-denied` (`expired`/`revoked`) | Blocked via `resolveForExecution`; alerts `finance-ops` | Reconnect in connection store, run `Test connection`, then `replay(jobId)` |
| Upstream rate limit (`429`) or outage (`503`) | `temporary-failure` | Honors `Retry-After` and exponential backoff across restarts | Wait for recovery or inspect `createIncidentMonitor` health |
| Socket closed after POST before response | `temporary-failure` (`uncertain: true`) | Pauses in `uncertain` with idempotency guidance | Call `replay(jobId)` (idempotent ERP) or `reconcile(jobId, { externalId })` (non-idempotent ERP) |

## 4. Pilot confirmation & live test-account gate

- **SIN-701 (Pilot user confirmation):**
  - [ ] Pilot finance/procurement user confirms the approved-spend handoff removes a manual re-entry step.
  - [ ] Required ERP read/write API scopes reviewed and approved.
- **SIN-706 (Live provider test account run):**
  - [ ] Staging ERP test account connected via `createConnectionStore` (`environment: 'staging'`).
  - [ ] Approved request creates expected record in both Sintheto and ERP portal, traceable to `releaseId`, `recordId`, `connection`, and `jobId`.
  - [ ] Deliberate failure test (invalid credential or simulated `503`) diagnosed from operator trace/monitor UI and recovered cleanly.
