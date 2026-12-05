# Contributing to Sintheto

Sintheto is currently developed in a private repository. These
guidelines are for invited contributors; public contribution terms and
licensing have not been set.

## Local development

Use Node.js 22 or newer. Run `npm test` before sharing a change. Use
`node src/cli.mjs validate ./apps` after editing a blueprint. To exercise
distribution changes without publishing, run the offline tarball test
with `node --test test/distribution.test.mjs`.

Read [AGENTS.md](AGENTS.md) for the repository's dependency and branch
rules, and [BACKLOG.md](BACKLOG.md) for priorities and acceptance criteria.

## What belongs in a change

- Keep individual apps declarative. Put reusable behavior in the
  runtime and compose it with JSON instead of generating source code.
- Cover runtime changes with a regression test and update the schema,
  catalog, examples, and docs if the public blueprint contract changes.
- Use fictional data and identities. Do not commit employer material,
  account exports, credentials, production records, or copied code you
  cannot share.
- Do not add third-party runtime dependencies without owner approval.
  This includes indirect dependencies, CDN assets, and vendored code.
- Report suspected security problems privately; see [SECURITY.md](SECURITY.md).
