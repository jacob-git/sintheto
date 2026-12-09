# Operational limits and capacity verification

Use `node scripts/benchmark-limits.mjs` to measure request response latency, workflow timer lag, CSV dry-run and bulk import throughput, offline snapshot backup/migration/restore speed, and storage growth on representative data.

## Measured baseline (`Node.js v22.23.2`, `darwin/arm64`)

| Operation | Workload | Target ceiling | Observed result |
| --- | --- | --- | --- |
| Paginated workflow read (`pageSize: 25`) | 1,000 workflow rows, 30 sequential requests | `p95 <= 100 ms` | `p50: 2.47 ms`, `p95: 4.06 ms` |
| Background workflow worker scan | 1,000 workflow rows with 500 due timers | `<= 500 ms` | `13.35 ms` |
| Typed CSV dry-run preview | 500 entity rows (`previewImport`) | `<= 500 ms` | `2.58 ms` |
| Typed CSV bulk commit | 500 entity rows (`commitImport`) | `<= 500 ms` | `2.48 ms` |
| Snapshot backup + migrate + restore | 1,000 workflow rows + 500 entity rows | `<= 1,000 ms` combined | `4.19 ms` backup, `9.01 ms` migrate, `1.90 ms` restore |
| Storage footprint | JSON local collection persistence | Linear bounded growth | `218 B` / workflow row, `106 B` / entity row |

## Configured runtime and tenant defaults

- **Blueprint definition size**: `128 KiB` maximum for core structure (`maxBlueprintBytes`), `128 KiB` per translation locale (`maxTranslationLocaleBytes`) up to `512 KiB` total translations (`maxTranslationsTotalBytes`), capped at `100` fields/states/entries per list and up to `500` managed releases (`50` snapshots / `32 MiB` history in `releases.json`). See [modular JSON blueprints](modular-blueprints.md) for splitting large apps across files.
- **Tenant & file collection caps** (`createTenantServer` / `createFileStorage`): default `maxRows = 1,000` (configurable up to `50,000`), `maxBytes = 1 MiB` (configurable up to `16 MiB`), `activeRequests = 16` (up to `256`), `maxReceipts = 2,000` (up to `20,000`), `maxReceiptBytes = 8 MiB` (up to `64 MiB`).
- **Scaling guidance**:
  - Always set `pageSize` on `workflow` and `entity-list` queues expected to grow past 100 rows so HTML responses stay bounded around ~6 KiB.
  - Keep entity CSV batches within 1,000 rows per import pass and pause live workers before taking offline backups or running schema migrations.
  - Run `node scripts/benchmark-limits.mjs --json` alongside `node scripts/benchmark-mixed.mjs` whenever changing parsers, validators, or storage formats, and shard tenants across separate directories/processes once per-collection JSON sizes exceed tenant `bytesPerCollection` targets.
