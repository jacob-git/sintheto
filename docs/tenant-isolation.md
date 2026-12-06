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
per entity or workflow collection, 16 active HTTP requests, and 2,000
receipt files or 8 MiB of receipt contents across all apps (whichever
limit is reached first). To override these, return `limits` with `apps`,
`rowsPerCollection`, `bytesPerCollection`, `activeRequests`, `receipts`,
or `receiptBytes` from `configure`. The file and collection limits apply
to background work too. A rejected write leaves existing data intact.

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
