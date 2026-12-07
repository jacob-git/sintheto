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
