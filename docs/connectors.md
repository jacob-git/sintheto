# Calling external APIs and connectors

App JSON blueprints in Sintheto stay declarative and never embed raw HTTP URLs, API keys, auth headers, or `fetch()` scripts. Instead, the host registers trusted connector implementations with `defineConnector`, stores scoped credentials separately via `createConnectionStore`, and grants specific operations per app via `connectorGrants`. Blueprints only reference declared connector names, operations, and typed inputs.

## Integration patterns at a glance

| Pattern | Blueprint / Studio side | Host runtime API | Use case |
| --- | --- | --- | --- |
| Read external REST API data | `connector-table` block (synchronous read capability) or custom host capability | `defineConnector` (`mode: 'read'`), `createConnectionStore`, `invokeConnectorAsync` | Live catalog lookups, external inventory, status panels |
| Send outbound API requests on workflow transitions | Declared workflow states and approvals | `defineConnector` (`mode: 'write'`), `createDeliveryQueue` | ERP purchase orders, ticketing webhooks, billing sync |
| Receive inbound webhooks | App entities and records | `verifyWebhookSignature`, `createSyncEngine` | Order status updates, external approval callbacks |
| Pull paginated external data on a schedule | App entities and records | `createSyncEngine.runScheduledSync` | Nightly backfills and incremental cursor sync |
| Map external rows into app entities | Studio mapping editor (`/__sintheto/studio/mapping`) | `validateConnectorMapping`, `previewConnectorMapping` | Importing external records with field transforms and conflict checks |

## Reading from an external REST API

Hosts implement `fetch()` inside typed connector operations so every upstream request gets deadline enforcement, permission checks, and schema validation before data enters an app.

```js
import {
  connectorError,
  createConnectionStore,
  createTenantServer,
  defineConnector,
  invokeConnectorAsync
} from '@pallattu/sintheto';

// 1. Store credentials outside blueprints, scoped by workspace, app, environment, and connector.
const connectionStore = createConnectionStore({
  directory: './data/connections',
  secretKey: process.env.SINTHETO_VAULT_KEY
});

const scope = {
  workspaceId: 'northline',
  appId: 'spend-desk',
  environment: 'staging',
  connectorId: 'erp-webhook'
};

connectionStore.connect({
  ...scope,
  endpoint: process.env.ERP_API_URL,
  authType: 'bearer',
  secret: process.env.ERP_API_TOKEN,
  ownerRole: 'finance-ops'
});

const probe = await connectionStore.testConnection(scope);
if (!probe.ok) {
  throw new Error(probe.guidance);
}

// 2. Define typed connector operations in Node.js using standard fetch().
const erpConnector = defineConnector('erp-webhook', {
  permissions: ['erp:read', 'erp:write'],
  operations: {
    'list-orders': {
      mode: 'read',
      timeoutMs: 5000,
      maxRows: 100,
      requiredPermissions: ['erp:read'],
      input: {
        limit: { type: 'number', required: false }
      },
      rows: {
        'external-id': 'text',
        ref: 'text',
        supplier: 'text',
        status: 'text'
      },
      async run(input, { signal, connection }) {
        const active = connection ?? connectionStore.resolveForExecution(scope);
        const query = Number.isFinite(input.limit)
          ? '?limit=' + encodeURIComponent(String(input.limit))
          : '';
        const response = await fetch(active.endpoint + '/orders' + query, {
          method: 'GET',
          headers: { ...active.headers, accept: 'application/json' },
          signal
        });

        if (response.status === 401 || response.status === 403) {
          const check = await connectionStore.testConnection(scope, {
            probe: async () => ({ status: response.status })
          });
          throw connectorError('permission-denied', check.guidance, {
            code: 'connection-expired',
            status: response.status
          });
        }
        if (response.status === 429 || response.status >= 500) {
          throw connectorError('temporary-failure', 'ERP returned HTTP ' + response.status, {
            status: response.status,
            retryable: true
          });
        }
        if (!response.ok) {
          throw connectorError('permanent-failure', 'ERP rejected request: HTTP ' + response.status, {
            status: response.status,
            retryable: false
          });
        }

        const payload = await response.json();
        return (payload.orders ?? []).map(row => ({
          'external-id': String(row.externalId ?? ''),
          ref: String(row.ref ?? ''),
          supplier: String(row.supplier ?? ''),
          status: String(row.status ?? '')
        }));
      }
    }
  }
});

// 3. Install the pack on the host registry and grant operations per app.
const pack = {
  id: 'erp-webhook-pack',
  version: '1.0.0',
  permissions: erpConnector.permissions,
  connectors: { [erpConnector.name]: erpConnector }
};
registry.installPack(pack, ['erp:read', 'erp:write']);

// Tenant grants use dot notation: '<connectorId>.<operationId>'.
// Example in createTenantServer options:
// connectorGrants: { 'spend-desk': ['erp-webhook.list-orders'] }

// 4. Invoke async HTTP operations directly on the host (or inside host endpoints/jobs).
const orders = await invokeConnectorAsync(
  erpConnector.operations['list-orders'],
  { limit: 10 },
  { permissions: ['erp:read'], connection: connectionStore.resolveForExecution(scope) }
);
```

In a blueprint JSON file, built-in read packs such as `demo-catalog` use the `connector-table` block (note that the built-in `connector-table` capability invokes synchronous `read` connectors, while async HTTP calls use `invokeConnectorAsync` in host capabilities, delivery jobs, or server endpoints):

```json
{
  "type": "connector-table",
  "heading": "Equipment availability",
  "connector": "demo-catalog",
  "operation": "list",
  "input": { "catalog": "equipment" },
  "columns": ["item", "units", "available"]
}
```

## Pushing outbound API calls (webhooks and ERP writes)

For outbound mutations such as posting an approved purchase request to an ERP or webhook endpoint, wrap your `mode: 'write'` connector operation inside `createDeliveryQueue`. The queue assigns a durable `jobId` indexed by `idempotencyKey` before making the network request, honors `Retry-After` on HTTP `429`, pauses on `401`/`403` expiry with operator guidance, and lets operators replay or reconcile uncertain network drops.

```js
import {
  createDeliveryQueue,
  invokeConnectorAsync
} from '@pallattu/sintheto';

const deliveryQueue = createDeliveryQueue({ directory: './data/delivery-queue' });

// Enqueue after a workflow transition (for example, state === 'approved').
const { job, duplicate } = deliveryQueue.enqueue({
  idempotencyKey: ['spend-desk', '1', 'req-1001', 'erp-webhook.create-order'].join(':'),
  appId: 'spend-desk',
  revision: '1',
  recordId: 'req-1001',
  connector: 'erp-webhook',
  operation: 'create-order',
  connectionScope: scope,
  input: {
    ref: 'req-1001',
    supplier: 'Northwind Hardware',
    'cost-center': 'Engineering',
    'amount-cents': 625000
  },
  idempotentProvider: true
});

const createOrderOp = pack.connectors['erp-webhook'].operations['create-order'];

await deliveryQueue.processDue({
  execute: async queued => {
    const active = connectionStore.resolveForExecution(scope);
    const outcome = await invokeConnectorAsync(
      createOrderOp,
      { ...queued.input, 'idempotency-key': queued.idempotencyKey },
      { permissions: ['erp:write'], connection: active }
    );
    return {
      externalId: outcome['external-id'],
      summary: 'ERP order ' + outcome['external-id'] + ' (' + outcome.status + ')'
    };
  }
});
```

See [webhook ERP connector example](../examples/webhook-connector/README.md) for the complete runnable HTTP implementation covering `POST /orders`, `401` reconnect, `429` backoff, and lost-socket reconciliation.

## Receiving inbound webhooks and scheduled sync

Verify inbound HTTP webhook callbacks with `verifyWebhookSignature` and pass valid payloads into `createSyncEngine` so duplicate deliveries, out-of-order sequences, and locally owned fields are handled consistently:

```js
import {
  createSyncEngine,
  verifyWebhookSignature
} from '@pallattu/sintheto';

const sync = createSyncEngine({
  directory: './data/sync',
  streamId: 'erp-orders',
  ownership: {
    status: 'external',
    internalNotes: 'local'
  }
});

// Inside an HTTP webhook handler (rawBody is the exact UTF-8 request payload):
const auth = verifyWebhookSignature({
  payload: rawBody,
  signatureHeader: req.headers['x-sintheto-signature'],
  timestampHeader: req.headers['x-sintheto-timestamp'],
  secret: process.env.ERP_WEBHOOK_SIGNING_SECRET
});
if (!auth.ok) {
  res.writeHead(401).end(auth.error);
  return;
}

const event = JSON.parse(rawBody);
sync.applyInboundEvent({
  eventId: event.id,
  externalId: event.externalId,
  sequence: event.sequence,
  occurredAt: event.occurredAt,
  data: event.data,
  source: 'webhook'
});
```

To pull paginated updates on a schedule, call `sync.runScheduledSync` with your connector fetch loop. Each completed page persists its `nextCursor` atomically so interrupted runs resume cleanly:

```js
const report = await sync.runScheduledSync({
  mode: 'incremental',
  maxPages: 25,
  fetchPage: async cursor => {
    const page = await fetchErpChanges({ cursor });
    return {
      items: page.events,
      nextCursor: page.nextCursor,
      hasMore: Boolean(page.hasMore)
    };
  }
});
```

## Operations and schemas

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
