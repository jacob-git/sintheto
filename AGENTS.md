# AGENTS.md

## Working in Sintheto

- Work directly on `main` unless the repository owner asks for a separate branch.
- Keep application definitions declarative: compose reusable runtime capabilities instead of generating or writing source code for individual apps.
- Run `npm test` before committing runtime changes.

## Runtime dependencies

Do not add any third-party runtime dependency without explicit approval from the repository owner. This applies to direct and transitive dependencies, including vendored libraries and scripts loaded from a CDN. Prefer the Node.js standard library and existing runtime capabilities.

Before asking for approval, name the dependency, explain why existing options are insufficient, and describe any new runtime dependencies it would pull in. Do not add it to the manifest, lockfile, or runtime until approval is granted.

The existing `yaml` dependency is unchanged by this policy. Its presence does not authorize adding other dependencies.
