# Connector operation contract

Hosts register trusted connector implementations with `defineConnector` and grant scoped permissions when installing a pack. App definitions select declared connector operations and input shapes without embedding code or credentials.

## Operations and schemas

Each operation under `defineConnector(name, entry)` declares:

- **`mode`**: `'read'` (default) or `'write'`.
- **`input`**: map of up to 100 typed inputs (`text`, `number`, `boolean`, `date`, `time`), optional `choices`, and `required` (`true` by default; `false` allows omission).
- **`rows` or `result`**: exactly one output shape must be provided (`rows` for a bounded list up to `maxRows`, or `result` for a single record response).
- **`maxRows`**: integer from `1` to `1000` bounding row count returned by `rows` operations (default `1000`).
- **`timeoutMs`**: integer from `50` to `60000` (default `5000`).
- **`requiredPermissions`**: subset of `entry.permissions` checked before running via `invokeConnectorAsync`.

## Asynchronous execution and deadlines

`invokeConnectorAsync(operation, input, { permissions, timeoutMs, signal, connection })` verifies required permissions and input schema, runs the operation inside a bounded deadline (`AbortSignal` + timer), passes `{ signal, deadlineAt, connection }` to the host handler, and validates the response schema before returning data.

Synchronous list-only packs (such as `mock-catalog`) continue to run via `invokeConnector(operation, input)` with the same input and `maxRows` enforcement.

## Error taxonomy (`ConnectorError`)

Callers distinguish five error kinds via `error.kind` and `error.retryable`:

- **`invalid-input`** (`retryable: false`): caller supplied unknown fields, invalid scalar types, out-of-range dates/times, or missing required inputs before calling the provider.
- **`permission-denied`** (`retryable: false`): caller lacks one or more `requiredPermissions` for the operation.
- **`temporary-failure`** (`retryable: true`): operation exceeded its deadline or hit a transient upstream condition (`timeout`, rate limit `429`, upstream `503`). Safe for bounded retry/replay with idempotency.
- **`permanent-failure`** (`retryable: false`): upstream rejected the request permanently (`400`, `404`, unsupported target state) or handler threw a non-transient error.
- **`invalid-output`** (`retryable: false`): handler returned malformed fields, wrong scalar types, or more than `maxRows` records; rejected before rendering or persisting.

## Scoped connections

External credentials live in [connections.mjs](../src/connections.mjs) via `createConnectionStore({ directory, allowedEnvironments, secretKey })`, isolated from blueprints, drafts, exports, and record data.

- **Scope tuple**: every connection is bound strictly to `(workspaceId, appId, environment, connectorId)` with `environment` constrained to `allowedEnvironments` (by default `development`, `staging`, `production`). A connection verified for staging or another app cannot be resolved by production execution.
- **Secret isolation**: raw credentials live only in store memory or the dedicated `secrets.json` vault (`0o600`, optionally encrypted with `AES-256-GCM` when `secretKey` is provided). Public summaries (`getConnection`, `listConnections`, `renderConnectionBanner`) expose only masked hints such as `••••1234`.
- **Lifecycle**: `connect` -> `testConnection` -> `connected`. HTTP `401`/`403` responses or a passed `expiresAt` timestamp transition the connection to `expired`; `revoke` immediately deletes stored credentials and transitions to `revoked`; `reconnect` replaces credentials and clears prior revocation or expiry before re-testing.
- **Operator recovery**: `resolveForExecution` and `formatRecoveryGuidance` fail closed with `ConnectorError('permission-denied')`, naming the exact scope and accountable `ownerRole` (for example `finance-ops`) and explaining how to reconnect and re-test.

## Data mapping and reconciliation

Authors configure external-to-entity mappings declaratively and preview them in Studio (`/__sintheto/studio/mapping`) via [connector-mapping.mjs](../src/connector-mapping.mjs):

- **Declared source & destination schemas**: `validateConnectorMapping` checks that mapped source fields and `matchOn.sourceField` exist on the connector operation (`rows` or `result`), destination fields and `matchOn.targetField` exist as editable non-computed fields on the blueprint entity, conversions belong to `mappingConversions` (`none`, `trim`, `number`, `boolean`, `date`, `lowercase`, `uppercase`), and no duplicate target fields are mapped.
- **Representative preview & pre-publish validation**: `previewConnectorMapping` runs conversions, applies field defaults when empty, validates entity types and currency scales, computes derived fields, and classifies each row as `create`, `update`, `skip`, `duplicate`, or `rejected`. Publishing stays blocked (`ok: false`) whenever `rejected > 0` or `duplicate > 0`.
- **Reconciliation**: rejected rows (for instance invalid numbers or missing required values) and duplicate rows (either matching an existing record on `matchOn.targetField` under `onDuplicate: 'flag'` or repeating within the batch) can be skipped, switched to `update`, or repaired inline with field overrides before publishing.

## Reliable external delivery

Durable outbound side effects use `createDeliveryQueue` in [delivery-jobs.mjs](../src/delivery-jobs.mjs):

- **Persistent job IDs & idempotency**: `enqueue` persists a stable `jobId` indexed by `idempotencyKey` before any network call is attempted, returning `{ duplicate: true }` on repeat triggers so duplicate dispatches do not multiply.
- **Rate limits & outages**: `temporary-failure` errors honor provider `retryAfterMs` (`Retry-After`) at the connector/connection scope and exponential backoff per job, leaving jobs in `retry-wait` across restarts until the provider recovers. Permanent failures stop automatic retries cleanly.
- **Provider guarantees & uncertain deliveries**:
  - *Idempotent providers* (`idempotentProvider: true`): safely support operator `replay(jobId)` with the identical `jobId` and `idempotencyKey` after an `uncertain` lost response or socket drop, reconciling to the provider's canonical `externalId`.
  - *Non-idempotent providers* (`idempotentProvider: false`): `uncertain` deliveries pause with recovery guidance so an operator inspects the external system and closes the loop via `reconcile(jobId, { externalId, actor, note })` without risking double creation.

## Inbound events and scheduled cursor sync

Inbound webhooks and paginated pull syncs live in [connector-sync.mjs](../src/connector-sync.mjs):

- **Event authentication**: `signWebhookPayload` and `verifyWebhookSignature` sign and verify `${timestamp}.${payload}` with HMAC-SHA256 (`timingSafeEqual`) plus bounded timestamp skew (`maxSkewSeconds`, default `300`), rejecting tampered bodies, invalid headers, and stale replays.
- **Deduplication & out-of-order protection**: `createSyncEngine` tracks `seenEventIds` and per-`externalId` `(sequence, occurredAt)` versions, ignoring repeated or regressive events while recording every decision in `history`.
- **Field ownership**: per-field rules (`external`, `local`, or `latest`) prevent external updates from clobbering locally owned edits or newer local changes.
- **Resumable cursor & backfill**: `runScheduledSync` commits each fetched page's records and `nextCursor` atomically so an interrupted multi-page sync resumes cleanly from the last completed page, while `mode: 'backfill'` processes historical pages without regressing newer records or overwriting the live incremental cursor.

See [compatibility matrix & pack support](compatibility.md) for exact supported pack versions, permissions, fallbacks, and preflight diagnostics, and [webhook ERP connector example](../examples/webhook-connector/README.md) for a complete runnable HTTP integration using `createConnectionStore` and `createDeliveryQueue`.
