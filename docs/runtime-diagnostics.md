# Observe an embedded Sintheto runtime

An embedded Node host can pass an optional `onDiagnostic(event)`
callback to `createAppServer` or return it from `createTenantServer`'s
trusted `configure` function. No diagnostics endpoint is exposed.
The host decides where to store events, whether to sample them, and
who can access them. Keep the callback fast and avoid synchronous I/O.

| Event | What it reports |
| --- | --- |
| `http.failure` | Classified as capacity, load, or mutation-uncertain. A mutation-uncertain outcome must be checked before retrying. |
| `action.audit-failed` | A completed action could not write its audit event. Includes the attempted event ID; it does not replay the action. |
| `http.request` | Method class, HTTP status (null if aborted), elapsed milliseconds, and recognized app/action IDs. |
| `definitions.skipped` | Number of invalid definitions in a request or worker load. |
| `definitions.unavailable` | A request or worker could not load definitions, classified as capacity or load. |
| `workflow.rejected` | A declared workflow action returned a non-success status. |
| `workflow.receipt-failed` | A background workflow receipt attempt raised an error. The existing workflow retry policy still applies. |
| `workflow.worker-failed` | A workflow tick raised an error that stopped the current scan. |

Events omit form values, record content, cookie and actor data, query
strings, filenames, and exception details. App and action IDs are
included only after the runtime resolves them. Events are observations,
not an audit or deployment record. A callback failure does not fail
a request or change persisted records; send events to a durable
external sink if you need reliable retention.

## Connect a support report to runtime events

With diagnostics enabled, the runtime emits UTC timestamps and generates
a fresh request ID. The `X-Sintheto-Request-Id` response header and the
support reference on runtime 5xx problem pages use that same ID. Inbound
request IDs are ignored. Search the host sink for `requestId`. When a
completed action has a retained audit event, the event also holds that
request ID; use [trace-action](releases.md#trace-a-local-release) with its
event ID to inspect the exact activation. If the audit write failed,
check the actual record before deciding how to reconcile the audit gap.

Worker events use a separate `scanId`. Built-in receipt failures also
include the stored opaque `jobId`, stable across retries in separate scans.
This is not the record ID or a receipt payload. A failure event describes
one attempt, not the final job state. Verify the job's stored status
before recovery. For a forced tenant stop, start from the supervisor
exit reason and reconcile in-flight operations before restarting.

Use the [scale benchmark](runtime-benchmark.md) for local HTTP
comparisons. Set targets from the pilot workload before using these
numbers as a deployment capacity decision.
