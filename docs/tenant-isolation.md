# Dedicated tenant runtimes

A trusted host can embed one Sintheto listener per provisioned tenant:

```js
import { createTenantServer } from './src/tenant.mjs';

const server = createTenantServer({
  root: './tenant-data',
  tenantId: 'acme',
  // Resolve your own verified session; never trust a tenant claim from a
  // request header or form. Return null if it has no workspace membership.
  authenticate: (request, tenantId) => resolveHostMembership(request, tenantId),
  configure(registry, tenantId) {
    // Install only host-approved capabilities here.
    // Construct adapters with credentials for this tenant alone.
    return { limits: { apps: 20, activeRequests: 8 } };
  }
});

server.listen(3000, '127.0.0.1');
```

The host resolver must return `{ tenantId, actor: { id, roles } }`. It
must verify the caller's session and that the caller belongs to that
specific tenant. The runtime rejects anonymous callers and membership
for a different tenant even when an app's own definition is public.
The gate also applies to the index, catalog, and local capability assets.

For each tenant, put definitions in `tenant-data/<tenant-id>/apps/`.
Workflow, entity, and receipt data stays under
`tenant-data/<tenant-id>/records/`. Identical app IDs in different
tenant roots are independent, and collections are scoped to the app.
Every dedicated listener gets its own registry and background workflow
worker. The host decides which capabilities and credentials to configure.
The runtime does not read tenant hints directly from HTTP and does not
expose a registration or tenant-switching endpoint.

The operator must control the directories, provisioning, listeners, and
credential adapters. Do not give tenant authors filesystem access. This
isolates configured application resources; it does not sandbox trusted
plug-in JavaScript, separate operating-system privileges, or guarantee CPU and memory
isolation in a shared process. Production sign-in is separate.

## App connector grants and limits

An installed operation is unavailable to app blueprints until the host
explicitly grants it to an app ID. After installing a connector, return
`connectorGrants: { 'inventory-desk': ['inventory.list'] }` from
`configure`. This grants only the named operation, not every operation
or other app in the workspace. Blueprints cannot add or change grants.
An app referencing an ungranted operation fails validation. The
tenant-wide catalog can still describe what the host installed; the catalog
is not a grant. Plug-in implementation code itself must be trusted.

Dedicated tenants default to 50 definition files, 1,000 rows and 1 MiB
per entity or workflow collection, 16 active HTTP requests, 15,000 ms
per HTTP request (`requestTimeoutMs`), 15,000 ms per background tick
(`workerTimeoutMs`), and 2,000 receipt files or 8 MiB of receipt contents
across all apps (whichever limit is reached first). To override these,
return `limits` with `apps`, `rowsPerCollection`, `bytesPerCollection`,
`activeRequests`, `requestTimeoutMs`, `workerTimeoutMs`, `receipts`, or
`receiptBytes` from `configure`. The file and collection limits apply to
background work too. A rejected write leaves existing data intact.

Sintheto passes an `AbortSignal` (`ctx.signal` in `authenticate`, and
`signal` on capability `action` and `tick` calls) that aborts on
`requestTimeoutMs`, `workerTimeoutMs`, or early client disconnect. When
an HTTP request exceeds `requestTimeoutMs`, the server emits an
`http.timeout` diagnostic (when `onDiagnostic` is set), returns HTTP 504,
and immediately releases the active-request slot. When a background scan
tick exceeds `workerTimeoutMs`, it aborts and logs a `timeout` worker
failure without stalling other blocks or foreground requests.

Hosts can measure current on-disk receipt usage with
`measureReceiptUsage(directory)`, which scans the receipt directory
(including orphaned temporary files) and returns `{ files, bytes }`.

When a background job cannot write a new receipt, it follows its
configured retry policy and is marked failed when attempts run out.
Replaying a receipt already on disk does not consume quota or change
its contents. Usage includes existing files and orphaned temporary
files, including after a restart. Inspect or archive retained files with the
runtime stopped; receipts must not be pruned while a job might replay
them. There is no automatic eviction or job redrive.

Run only one writer process per tenant storage directory. Quota checks
and publication run synchronously within that writer; they do not guard
against simultaneous processes, external filesystem writes, or disk
usage outside the receipt directory. Use a filesystem quota for a hard
deployment-wide disk limit. These limits do not terminate stuck plug-ins
or provide CPU/memory isolation or a hosted sandbox.

## Optional process watchdog

Hosts can run each tenant listener and its background worker in a dedicated
Node process instead of embedding them together:

```js
import { startTenantProcess } from '@pallattu/sintheto';

const runtime = startTenantProcess({
  root: './tenant-data',
  tenantId: 'acme',
  hostModule: './trusted-tenant-host.mjs',
  startupMs: 10_000,
  heartbeatMs: 2_000,
  maxMemoryMb: 256,
  maxHeapMb: 192,
  maxCpuMs: 1_000,
  cpuWindowMs: 5_000
});
const { url } = await runtime.ready;
runtime.exited.then(status => reportTenantStopped('acme', status));
```

The host module exports a default setup function that accepts `{ tenantId }`
and returns the trusted `authenticate` and optional `configure` functions
from the embedding example. Keep this module outside blueprint storage.
To run multiple Sintheto runtime versions side by side across tenants (for
canary or staged rollouts), pass optional `runtimeWorker` (path to another
trusted build's `tenant-process-worker.mjs`) and `runtimeChannel` label;
`runtime.ready` resolves with `runtimeVersion` and `runtimeChannel`. See
[hosted runtime versioning](runtime-versioning.md).
The child binds to loopback on an available port, or the explicit `port`.
It does not inherit the supervisor's environment or Node flags; pass only
necessary tenant-scoped values in `env`. Use an explicit host diagnostics
sink if needed. The supervisor's status reports only the exit reason and
process status, not tenant records or credentials.

A missed heartbeat (`heartbeat-timeout`), exceeded RSS cap or V8 heap
limit (`memory-limit`), exceeded CPU budget (`cpu-limit`), or slow startup
(`startup-timeout`) stops that child process without stopping other
tenants. Pass `maxMemoryMb` (RSS cap in MiB, also the default V8
`--max-old-space-size`), optional `maxHeapMb` (`--max-old-space-size`),
and `maxCpuMs` with optional sliding `cpuWindowMs` to enforce hard CPU
and memory limits on child processes. Call `runtime.metrics()` to inspect
the latest snapshot (`{ rssBytes, heapUsedBytes, cpuMs, windowCpuMs, updatedAt }`).
A synchronous callback stuck in a request or background scan cannot respond
to its heartbeat. `await runtime.stop()` terminates the child with reason
`stopped` and waits for it to exit; this is a forced stop, not a graceful
drain. There is no automatic restart. Before replacing an exited runtime,
the host should inspect the exit reason and reconcile interrupted work. A
single supervisor prevents two child writers for the same tenant path;
deployments must still prevent duplicate supervisors or a separate embedded
writer from using that path.

The watchdog enforces Node process-level memory, CPU, and per-operation
deadlines within a single supervisor, and terminates child processes if
the parent exits cleanly. It is not an OS privilege or seccomp sandbox,
and a synchronous loop may consume resources between heartbeat checks
until the watchdog acts, nor can a forced stop undo an external side
effect. Use deployment-level container or OS controls for non-shared
privilege boundaries, hard disk quotas, and multi-tenant hosting with
untrusted plug-ins.
