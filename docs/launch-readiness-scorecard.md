# Launch readiness scorecard (`SIN-805`, `SIN-509b`)

One summary for the owner to review completed engineering gates alongside the remaining human, device, pilot, and legal decisions before wider customer adoption.

## 1. Automated engineering & operations evidence (verified)

| Gate | Ticket | Latest evidence | Status |
| --- | --- | --- | --- |
| Runtime test suite & CI release verification | `SIN-804` | `npm test` (`188/188` pass) and `npm run verify:release` (`ok: true`, zero runtime deps, compat fixture restore, tarball pack check) | Verified |
| Flagship functional, keyboard & theme checks | `SIN-009`, `SIN-304`, `SIN-308` | Desktop and phone Chromium checks across Northline, Hospital Facilities, Volunteer Signups, plus live GitHub Pages mobile CTA fix | Verified |
| Data integrity, lifecycle & CSV portability | `SIN-217`, `SIN-218` | Currency minor-unit math, time zones, computed fields, revision conflicts, archive/restore, RFC 4180 CSV preview/import | Verified |
| Integrations, connections, mapping, delivery & sync | `SIN-702`–`SIN-705`, `SIN-707`, `SIN-708` | Async contracts, AES-256-GCM scoped vault, Studio mapping/reconciliation, idempotent queue, HMAC sync, Pallattu `0.5.0` browser check, webhook ERP reference pack ([examples/webhook-connector](../examples/webhook-connector/README.md)) | Verified |
| Storage coordination, workspace admin, observability & policy | `SIN-504b`, `SIN-509`–`SIN-513` | Atomic collection locks, worker leases, live role/session revocation, `x-correlation-id` health monitor, limits benchmark, governance policy | Verified |
| Modular blueprints, MCP tooling & runtime versioning | `SIN-501`, `SIN-506` | Folder-per-app blueprints (`split`/`bundle`), `$ref` includes, 12-tool MCP server (`sintheto mcp`), SemVer / `--strict-pin` release checks, `check-upgrade`, multi-version workers, and self-hosting container kit ([examples/self-hosting](../examples/self-hosting/README.md)) | Verified |
| Onboarding, operator docs & link integrity | `SIN-803` | Author & operator guides, support route, operations runbook, `CHANGELOG.md`, `test/docs-links.test.mjs` | Verified |
| Host OIDC identity-provider integration | `SIN-507b` | `createOidcHostAuth` & `verifySignedIdToken` (`PKCE S256`, `RS256`/`ES256` JWKS, role mapping, rotation, revocation) verified in [idp-integration.test.mjs](../test/idp-integration.test.mjs) | Verified |
| Hard limits for shared hosting | `SIN-503c` | `requestTimeoutMs`/`workerTimeoutMs` `AbortSignal` cancellation, supervisor `maxMemoryMb`/`maxHeapMb`/`maxCpuMs`/`cpuWindowMs` caps, and cumulative `measureReceiptUsage` under load and restart verified in [tenant-hard-limits.test.mjs](../test/tenant-hard-limits.test.mjs) | Verified |

## 2. External pilot, live provider & device gates (open)

- [ ] **`SIN-801` / `SIN-802`**: Prospective customer confirmation and observed real-team pilot sessions ([pilot-charter.md](pilot-charter.md)).
- [ ] **`SIN-505e`**: Pilot workload targets compared against single-process saturation telemetry.
- [ ] **`SIN-406` / `SIN-412` / `SIN-405`**: Live provider evaluation via `scripts/evaluate-authoring-live.mjs` and timed 2-minute human browser benchmark ([authoring-evaluation.md](authoring-evaluation.md)).
- [ ] **`SIN-311`**: Real iOS Safari, Android Chrome, desktop Safari/Firefox/Edge, and screen-reader sign-off ([device-accessibility-matrix.md](device-accessibility-matrix.md)).
- [ ] **`SIN-701` / `SIN-706`**: Pilot sign-off on Northline PO handoff and live staging ERP round-trip test ([pilot-integration-spec.md](pilot-integration-spec.md)).

## 3. Public-release & legal checklist (`SIN-509b`, owner completed)

- [x] Owner selects and commits software license (`Apache-2.0` in [LICENSE](../LICENSE), [NOTICE](../NOTICE), and [CITATION.cff](../CITATION.cff)).
- [x] Full Git commit history audited for private material, credentials, or oversized binaries (clean single-author history `Jacob George <jacob.ptpm@gmail.com>`).
- [x] Private vulnerability reporting channel updated in [SECURITY.md](../SECURITY.md) (`https://github.com/jacob-git/sintheto/security/advisories/new`).
- [x] Public GitHub repository enabled (`https://github.com/jacob-git/sintheto`) with GitHub Pages showcase live (`https://jacob-git.github.io/sintheto/`).
- [x] Published to npm as `@pallattu/sintheto` with automated CI channels (`@canary` on `main` and `@latest` on `v*.*.*` tags).
- [ ] Owner records ongoing GA launch bar sign-off after external pilot (`SIN-805`).
