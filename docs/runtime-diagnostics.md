# Observe an embedded Sintheto runtime

An embedded Node host can pass an optional `onDiagnostic(event)`
callback to `createAppServer`. No diagnostics endpoint is exposed.
The host decides where to store events, whether to sample them, and
who can access them. Keep the callback fast and avoid synchronous I/O.

| Event | What it reports |
| --- | --- |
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

Use the [scale benchmark](runtime-benchmark.md) for local HTTP
comparisons. Set targets from the pilot workload before using these
numbers as a deployment capacity decision. See the [operations runbook](operations-runbook.md) for `x-correlation-id` tracing, `createIncidentMonitor` alerting, health checks, and backup recovery targets.
