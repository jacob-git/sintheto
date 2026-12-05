# Sintheto product backlog

**The blueprint is the app.** Describe an app, run the definition as-is, and reuse the same runtime across apps. Humans and AI author the definition; neither needs to generate a codebase for each app.

## How to work through this file

- Start with the first unchecked item in **Next**, unless it is blocked. Move on when its acceptance check passes. Use the stable IDs in commits and discussions.
- Update the checkbox and the **Current focus** line in the same change that completes the item. Keep wishlist items unchecked until verified. Split a task here if it gets too large.
- Work on `main` unless the owner asks for a branch. Follow [AGENTS.md](AGENTS.md), especially approval before any third-party runtime dependency. Run `npm test` for runtime changes.
- **Current focus: SIN-009, flagship browser quality gate; SIN-505c diagnostics are the next independent runtime work; SIN-406 awaits a configured provider for live verification.** Keep the default runtime dependency-free.

## Product guardrails

- **Zero application code per app.** An app is a versioned definition and its assets, not a generated React project, new deployable service, or required Git repo.
- **Start with JSON.** Node parses it natively. Keep the app model independent of syntax. A friendlier language can be considered later, but it should map to the same model.
- **Compose capabilities rather than accumulating templates.** Platform code is written once for a new reusable capability. Do not hide per-app JavaScript or arbitrary scripts inside JSON.
- **One runtime, many apps.** Install or host the engine once. New apps using existing capabilities should not need a rebuild or runtime deployment.
- **AI is optional at runtime.** The engine runs approved definitions deterministically. AI may propose definitions, not grant permissions or invent executable capabilities.
- **Start narrow, scale by composition.** Support richer workflows as the catalog grows. “Any kind of app” is a direction, not a promise that every domain fits today.

## Done: local proof of concept

- [x] **SIN-007 Workspace homepage.** Explain the JSON-to-app model, present live app cards, and keep empty and skipped-definition states usable. The visual system uses no external fonts, images, scripts, or dependencies.

- [x] **SIN-001 Repository and working rules.** Private GitHub repository, `main` as the working branch, and an explicit dependency policy in `AGENTS.md`.
- [x] **SIN-002 One CLI, multiple apps.** One loopback server reads an apps directory and serves a content website and an equipment request tracker.
- [x] **SIN-003 Real workflow and saved records.** Submit, approve, or decline requests. The server rejects disallowed transitions, and records survive restart.
- [x] **SIN-004 Live app discovery and validation.** Adding a third definition works without restarting. Invalid definitions are skipped without taking down valid apps.
- [x] **SIN-005 JSON and zero third-party runtime dependencies.** Both samples use JSON, parsed by Node, and the dependency tree is empty. End-to-end CLI tests cover the baseline.

## Next: make composition real

- [x] **SIN-101 Extract a capability registry.** Register the current `text` and `workflow` blocks outside the core routing and loading logic. Each capability owns its configuration validation and rendering; only capabilities with actions expose a server handler. **Done when:** both current apps and tests still work, and adding a test capability requires registration but no edits to the loader, router, or dispatch loop.
- [x] **SIN-102 Publish the version 1 definition contract.** Document IDs, blocks, configuration, action bindings, and error behavior; provide a machine-readable schema or catalog without introducing a runtime dependency. **Done when:** an author can see accepted fields and extension points, and tests distinguish invalid JSON, unknown capabilities, invalid transition targets, and duplicate IDs.
- [x] **SIN-103 Ship a third, meaningfully different demo.** Add a volunteer signup or review queue that combines existing content and workflow capabilities with its own states and labels. **Done when:** the sample is only JSON, runs next to the other two without restarting, and stores its records separately.
- [x] **SIN-104 Add routes and reusable layout composition.** Add navigable pages and reusable stacks, regions, and sections, without requiring custom HTML per app. **Done when:** a two-page app with a list and detail route runs from a definition.
- [x] **SIN-105 Package the local CLI.** Verify the package contents and commands for a clean install, run, and config validation. **Done when:** the packed CLI can serve the sample directory outside this repository. Publishing is a later decision.
- [x] **SIN-106 Pilot the optional Pallattu table pack.** Added a JSON-only dashboard sample that binds live workflow rows to the optional table adapter. The host explicitly enables the pinned first-party package and serves the modules locally; the default runtime installs no packages.

## Grow the app model: data, state, and actions

- [x] **SIN-201 Typed entities and relationships.** Define fields, defaults, validation, and simple references between records. **Done when:** an equipment request can reference an item in a catalog without application code.
- [x] **SIN-202 Reusable data operations.** Add validated create, read, update, list, and lookup actions; support filtering, sorting, search, and pagination through controlled inputs. **Done when:** a directory with many entries is searchable, filterable, and paginated from JSON.
- [x] **SIN-203 Data bindings and shared page state.** Define typed bindings and a shared selected-record ID without direct module-to-module imports. **Done when:** a grid and an independently registered detail view stay synchronized.
- [x] **SIN-204 Richer workflow primitives.** Add reusable conditions, validation, scoped event triggers, and bounded sequences of named actions. **Done when:** a request above a threshold follows a different path without a custom script.
- [x] **SIN-205 Durable workflow execution.** Add human approval steps, timers, retries, idempotency for side effects, and visible run state. **Done when:** an in-flight approval or delay survives restart and a retry does not send a duplicate notification.
- [x] **SIN-206 Connectors and capability packs.** Register versioned packs with typed inputs and outputs, declared permissions, and clear failure behavior. Start with one approved example integration or a mock. **Done when:** two apps reuse one installed capability pack without a core edit or app-specific code.
- [x] **SIN-207 Storage providers and migrations.** Define the boundary between app logic and storage. Evaluate a production-capable store only when needed. **Done when:** backups and restore are tested and a definition upgrade can preserve records and in-flight workflows.
- [x] **SIN-208 Add the optional Pallattu chart adapter.** Reuse the table pack's host-defined, locally served module pattern and bind vetted data to `@pallattu/charts`. **Done when:** a definition can add a chart to a page without affecting the default install.
- [x] **SIN-209 Add the optional Pallattu Deck adapter.** Embed a full `@pallattu/deck` dashboard in view mode where needed. **Done when:** approved datasets and a dashboard definition work as one block with version-pinned first-party libraries and no app code.

## Flagship examples

- [x] **SIN-008 Northline Spend Desk.** Feature a complete JSON-only procurement demo with synthetic data, a live overview, a meaningful approval path, a responsive register, and a guided walkthrough.
- [ ] **SIN-009 Flagship browser quality gate.** Walk through Northline and Hospital Facilities on desktop and phone and with keyboard only. Review visual hierarchy, density, empty and error states, focus, and responsive navigation. Capture real screenshots and fix issues before calling it launch-ready.
- [x] **SIN-010 Second flagship workflow and showcase entry.** Show a different class of app, such as asset readiness or service operations using typed relationships and search. Hospital Facilities Desk shares its JSON with Studio and ships with a verified equipment readiness journey. Both flagships still need SIN-009 browser acceptance.
- [x] **SIN-011 Studio starter gallery and reusable layouts.** Provide purchase approvals, service desk, asset register, and resource hub as validated app blueprints with isolated sample data. Let users switch between standard, operations, and editorial layouts without changing the blueprint’s behavior.
- [x] **SIN-012 Church Ministry Hub starter.** Schedule services, fill roster slots, prevent duplicate assignments per service, and preview the same assignment from a separate read-only phone view. Use synthetic records only.
- [x] **SIN-013 Hospital facilities starter.** Track equipment availability and repairs using synthetic operational data only; no patient records or clinical workflows.
- [x] **SIN-014 Admin operations starter.** Build an intake, review, and decision-history flow. Secure role-based access requires SIN-502.

## Adaptive UI and design systems

- [x] **SIN-301 Reusable semantic patterns.** Add browse/detail, content, and form patterns above the basic blocks. **Done when:** two apps reuse one pattern without repeating layout instructions.
- [x] **SIN-302 Desktop and mobile web from the same definition.** Use available width to select a desktop table and side pane or a phone card list and full-screen detail. **Done when:** filters, record IDs, and action inputs behave consistently in both views.
- [x] **SIN-303 Bring your own design system.** Map registered components to an organization's styles or components and support design tokens. **Done when:** two distinct themes reuse the same app definition and behavior.
- [x] **SIN-307 Customer table renderer.** A trusted host can use its own table in the built-in entity-list without editing a blueprint. Verified against the default renderer with the same filters, paging, selection, and record update. Mobile cards and actions stay managed by Sintheto.
- [ ] **SIN-304 Accessibility and internationalization.** Support keyboard use, focus, labels, contrast, locale-aware formats, and translatable text. **Done when:** the sample flows are usable with a keyboard and one sample supports a second locale without duplicating its workflow.
  - Implemented: app language negotiation, Spanish Volunteer Signups, focus and skip links, and automated checks for built-in theme contrast. Remaining: verify representative flows with keyboard only in a browser.
- [x] **SIN-305 Role- or preference-aware presentation.** Let the same definition choose appropriate views without treating hidden UI as security. **Done when:** two roles see different options and the backend independently enforces actual permissions.
  - Admin Operations proves the requester and reviewer controls differ while the server enforces role and ownership.
- [ ] **SIN-306 Native rendering, only if justified.** Prove mobile Safari first. Evaluate a native renderer only when a workflow needs native capabilities that mobile web cannot supply. **Done when:** a native proof of concept shares the app definition and action contract with web.
  - Parked until mobile Safari is verified and a workload needs a capability unavailable on mobile web.

## AI authoring and Studio

- [x] **SIN-401 Export the installed catalog.** Expose capabilities, signatures, examples, and limits to authors and AI. **Done when:** a generated definition can be checked against the exact catalog installed on the target runtime.
- [x] **SIN-402 Generate and edit definitions from a prompt.** Accept a goal and return a validated JSON draft or a patch to an existing definition. Treat unsupported features as missing capabilities, not a reason to invent code. **Done when:** supported requests produce valid files without hand edits and unsupported requests produce a useful explanation.
  - Verified offline website and workflow drafts, title edits with retained records, and a validated AI-provider response contract. The core does not call a live model by default.
- [x] **SIN-403 Safe preview and review.** Provide sample data, a readable diff, and desktop/mobile preview before publishing. Approved actions with side effects stay disabled or simulated in preview by default. **Done when:** a user can compare drafts and click through a workflow without touching real data.
- [x] **SIN-404 Browser-based Studio.** Make authoring and preview available without a terminal or repo; support export/import for portability. **Done when:** a user can create, edit, preview, and export a definition without seeing JSON unless they choose to.
- [x] **SIN-405a Reproducible offline Studio benchmark.** Measure supported prompt-to-preview paths and an unsupported request over local HTTP with no blueprint edits. [Results and browser protocol](docs/studio-benchmark.md).
- [ ] **SIN-405 Benchmark the one- to two-minute goal in the browser.** Time a fresh prompt to a runnable preview after the platform is configured; record follow-up turns, manual edits, and unsupported requests. **Done when:** representative workflows reach preview in under two minutes without app-specific source code. Production approval time is separate.
- [x] **SIN-406a Wire Studio to a host-configured model adapter.** Provide explicit per-prompt opt-in, validation, a timeout, and stale-draft protection; verify with an in-process test provider.
- [ ] **SIN-406 Verify Studio with a live model provider.** Connect an explicitly configured provider to the authoring contract without making AI or credentials a runtime requirement. **Done when:** a live provider proposes a validated draft and explains a missing capability; no request is sent without host configuration.

## Self-hosting, safety, and release

- [x] **SIN-501 Versioned draft, publish, and rollback.** Separate automatically refreshed local previews from published versions. Pin definition and capability versions. **Done when:** an operator can publish an exact version, restore the previous one, and preserve existing records. Local managed releases verify matching capability pins and reject data-contract changes; see [operator guide](docs/releases.md).
- [x] **SIN-502 Identity and server-side authorization.** Add authenticated actors and app, record, and action permissions. **Done when:** a submitter cannot approve via the UI or a direct request and a reviewer can.
  - Verified with an embedded host identity adapter and fictional Studio sessions. Production identity-provider configuration is separate.
- [x] **SIN-503a Dedicated tenant runtime boundaries.** Gate all routes on verified membership and isolate definitions, records, capability registries, and workflow workers. [Embedding and trust model](docs/tenant-isolation.md).
- [x] **SIN-503b App-scoped connector grants and basic quotas.** Deny ungranted operations, and cap definition count, collection capacity, and concurrent requests.
- [ ] **SIN-503c Hard limits for shared hosting.** Prove execution cancellation, CPU/memory and cumulative receipt limits under foreground and background load before offering multi-tenant hosting.
- [x] **SIN-504a Local release history and action trace.** Record activation and rollback operators, summarize blueprint capabilities, and tie successful runtime actions to the exact release and definition.
- [ ] **SIN-504b Production audit and approval history.** Record who changed definitions, approved publishes, and ran actions. Show what a release can read or do and what checks passed. **Done when:** a maintainer can trace an action and a deployment to their exact definition. Reuse existing verification tools before considering a separate release checker.
- [x] **SIN-505a Managed release cache and HTTP scale baseline.** Verify publish, rollback, and failure invalidation, and benchmark multiple release and record counts. [Benchmark](docs/runtime-benchmark.md).
- [x] **SIN-505b Paginated workflow queues.** Bound HTML rendering after authorization, preserve review position, and measure the throughput impact.
- [ ] **SIN-505c Operational targets and diagnostics.** Set production workload targets, add validation and workflow diagnostics, and measure mixed load and paginated records. **Done when:** a documented benchmark shows where the single-process design stops meeting agreed targets.
- [x] **SIN-506 Self-hosted and embedded distribution.** Document one install hosting many apps; evaluate an SDK for embedding the runtime in an existing product. **Done when:** a new team can serve more than one app from one deployment and embedding requires no repo per app. [Verified from a private tarball install](docs/self-hosting.md).
- [x] **SIN-507a Host session lifecycle.** Offer a cookie-backed adapter for upstream-verified identities, with expiry, rotation, revocation and tenant scope. Verify protected routes with synthetic identities.
- [ ] **SIN-507b Production identity-provider integration.** Document and verify a real host sign-in/session integration and its lifecycle, separately from the fictional Studio actor switcher.
- [x] **SIN-509a Private release prep.** Draft contributor and security guidance, check public package discoverability, and record verification and approval gates. [Checklist](docs/release-readiness.md).
- [ ] **SIN-509b Public-release decisions and history review.** Verify npm account authorization and name at release time, choose a license with the owner, and review full history for private material. **Done when:** the owner explicitly approves a public release and any npm publication. Until then, keep the repo private.
- [ ] **SIN-508 Hosted service, if justified.** Explore hosted Studio, app URLs, and managed hosting only after isolation and operations are proven and demand exists. **Done when:** a user can securely create and run an app without installing anything.

## Parked ideas

- [ ] **SIN-601 Friendlier authoring syntax.** If users want hand-authored text, consider a small `.sintheto` syntax or optional import/export tools that map to JSON. Do not build a YAML parser; do not require a syntax layer to run apps.
- [ ] **SIN-602 Shareable workflow and capability packs.** Explore a registry of reusable patterns, example apps, and vetted extensions once the contracts are stable. Start with examples in the repo, not a marketplace.
- [ ] **SIN-603 Richer application families.** Use scenarios such as public sites, directories, approval queues, and inventory or scheduling to find what the model lacks. Add reusable primitives based on real needs, not a catch-all imperative escape hatch.

**Out of scope for the initial milestones:** generating an app's source tree, requiring a repo per app, deploying a service per app, recreating YAML, building a separate release-gate product, or claiming production readiness for the current local demo.
