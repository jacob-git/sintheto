# Changelog

All notable changes to Sintheto are documented in this file.

## 0.1.0 (2026-12-08)

First public milestone release of `@pallattu/sintheto`.

### Core runtime and workflows
- Zero third-party runtime dependencies on Node.js 22+ executing declarative version 1 JSON blueprints without generated per-app source code.
- Built-in capabilities for content pages, typed entities (`text`, `number`, `boolean`, `reference`, `computed` fields), browse/detail views, workflow state machines, split intake, named decision actions, deadlines, assignments, receipts, timers, and operations overview dashboards with drill-down metrics.
- Localization across shared runtime messages, validation errors, dates, numbers, and record histories (`app.translations`), with separated structural (`128 KiB`) and translation (`128 KiB` per locale, `512 KiB` total) size budgets.
- Data portability and lifecycle management (`archive`/`restore`, RFC 4180 CSV dry-run preview, digest-verified bulk import, and export).
- Hard shared-hosting bounds (`requestTimeoutMs`, `workerTimeoutMs`, `AbortSignal` propagation, process supervisor `maxMemoryMb`, `maxHeapMb`, `maxCpuMs`, `cpuWindowMs`, and `measureReceiptUsage`).

### Modular blueprints and editor tooling
- Folder-per-app blueprint layouts (`app.json` plus optional `entities/`, `pages/`, and `translations/`) alongside single-file apps, plus root-confined local JSON `$ref` includes (`sintheto split` and `sintheto bundle`).
- Built-in zero-dependency Model Context Protocol server (`sintheto mcp`) with workspace slice inspection and editing tools (`sintheto_get_workspace_app`, `sintheto_get_blueprint_slice`, `sintheto_update_blueprint_slice`) plus VS Code `.vscode/mcp.json` and JSON Schema association.
- Browser-based Studio editor and showcase demos (Northline Spend Desk, Hospital Facilities Desk, Service Desk, and Customer Onboarding) with responsive desktop and mobile layouts and an interactive static demo build (`npm run build:demo`).

### Hosted runtime versioning and operations
- Managed releases (`releases.json`) with two-person review gates, SemVer-compatible upgrade checks by default, opt-in `--strict-pin` mode, and read-only preflight `sintheto check-upgrade`.
- Multi-version side-by-side tenant processes via `runtimeWorker` and `runtimeChannel` options on `startTenantProcess`.
- Production self-hosting starter kit (`examples/self-hosting/`) with `publicOrigin` reverse-proxy support, `Dockerfile`, `compose.yaml`, `Caddyfile`, `/healthz`, hash-chained production audit logging, and upgrade preflight script.
- Reference HTTP webhook/ERP connector pack (`examples/webhook-connector/`) wiring `defineConnector`, `createConnectionStore`, and `createDeliveryQueue` with idempotency, `401` expiry recovery, `429` rate limits, and uncertain delivery reconciliation.
- Automated npm publishing workflow separating `@canary` builds on `main` from tagged `@latest` releases (`v*.*.*`).
