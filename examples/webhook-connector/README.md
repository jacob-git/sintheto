# External HTTP / Webhook ERP connector example

Reference implementation of the Northline approved-purchase handoff specified in [pilot-integration-spec.md](../../docs/pilot-integration-spec.md). It connects Sintheto's async connector contracts, encrypted scoped connection vault, and persistent idempotent delivery queue to a real external HTTP API.

## What it demonstrates

- **Scoped credential isolation**: stores bearer tokens outside blueprints and logs using `createConnectionStore` (`AES-256-GCM` vault on disk).
- **Contract enforcement**: defines `create-order` (`mode: 'write'`, `requiredPermissions: ['erp:write']`) and `list-orders` (`mode: 'read'`, `requiredPermissions: ['erp:read']`) with `defineConnector`.
- **Idempotent durable delivery**: dispatches approved orders with `Idempotency-Key` via `createDeliveryQueue` and persists delivery attempts across restarts.
- **Typed failure recovery**:
  - `401` / `403` automatically transitions the connection to `expired` with recovery guidance for `finance-ops`.
  - `429` honors `Retry-After` headers and places the job in `retry-wait`.
  - Socket drops after dispatch pause the job as `uncertain` for safe operator `replay` or `reconcile`.

## Run locally

Run with a self-contained loopback receiver:

```sh
node examples/webhook-connector/host-example.mjs
```

Or test against an external HTTPS staging webhook/ERP API implementing `POST /orders` and `GET /orders`:

```sh
ERP_WEBHOOK_URL=https://staging-erp.example.com ERP_WEBHOOK_TOKEN=your-token \
  node examples/webhook-connector/host-example.mjs
```
