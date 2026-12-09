# AGENTS.md

## Working in Sintheto

- Always pull the latest changes from `origin/main` before starting any work.
- Work directly on `main` unless the repository owner asks for a separate branch.
- Keep application definitions declarative: compose reusable runtime capabilities instead of generating or writing source code for individual apps.
- Run `npm test` before committing runtime changes.
- Run `node src/cli.mjs validate ./apps` after editing any blueprint in `apps/`.

## Runtime dependencies

Do not add any third-party runtime dependency without explicit approval from the repository owner. This applies to direct and transitive dependencies, including vendored libraries and scripts loaded from a CDN. Prefer the Node.js standard library and existing runtime capabilities.

Before asking for approval, name the dependency, explain why existing options are insufficient, and describe any new runtime dependencies it would pull in. Do not add it to the manifest, lockfile, or runtime until approval is granted.

Sintheto currently has no third-party runtime dependencies. App definitions use JSON and Node's built-in parser.

## Code hygiene and best practices

### File size and modularity

- Target 300 lines or fewer per source file in `src/` and `scripts/`, with a hard limit of 400 lines for any new file.
- Do not keep growing files that are already over 400 lines. When adding substantial behavior to an oversized file, extract cohesive responsibilities into focused sibling modules instead.
- Keep test files focused on one module or feature area, and split them when they grow past roughly 400 to 500 lines.
- Separate concerns cleanly: avoid combining HTTP routing, state management, validation, and large HTML/CSS or client script templates in a single module.

### Functions, style, and cleanup

- Keep functions small and single-purpose (aim for under 50 lines). Extract helpers when logic branches deeply or handles multiple concerns.
- Use ES modules (`.mjs`) with explicit relative extensions and `node:` prefixes for Node.js built-in imports.
- Reuse existing helpers instead of duplicating logic across modules (for example, shared validators in `src/validation.mjs` and HTML escaping in `src/render.mjs`).
- Remove dead code, unused imports or exports, commented-out blocks, and temporary debug logging before finishing.
- Keep diffs focused on the task. Do not reformat or refactor unrelated code outside the files you need to change.

### Safety and boundaries

- Escape all dynamic or untrusted values before interpolating them into HTML or attributes (`esc` in `src/render.mjs` on the server; `textContent` or an explicit escaper on the client).
- Validate external input (blueprints, request bodies, query parameters, file paths) at system boundaries with explicit error handling, and prevent path traversal on filesystem operations.
- Use only fictional data and identities in tests, fixtures, examples, and docs. Never commit secrets, credentials, tokens, or real user or production data.

### Testing and contract sync

- Cover every runtime change or bug fix with a regression test in `test/` using `node:test` and `node:assert/strict`.
- When public blueprint behavior or capabilities change, keep the schema (`docs/app-v1.schema.json`), catalog, examples, and docs in sync in the same change.
