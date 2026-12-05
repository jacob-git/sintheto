# Publish and roll back blueprints

Studio and `sintheto preview` remain unpublished. Export JSON into a
drafts directory; a managed server only loads explicitly published versions.

```sh
node src/cli.mjs publish ./drafts --release-dir ./releases
node src/cli.mjs serve --release-dir ./releases --data-dir ./records
```

To release an update, validate or preview the changed drafts, then run
the same publish command. It prints the full SHA-256 release ID. A
running managed server sees the published version on the next request.
Changing, adding, or deleting files in the drafts directory alone has
no effect on the managed server.

```sh
node src/cli.mjs releases --release-dir ./releases
node src/cli.mjs rollback <full-release-id> --release-dir ./releases
```

Each version contains the validated definitions and the runtime's
declared capability versions and catalog fingerprint. Use the same
runtime build and pack flags for serving, publishing, and rolling back.
An installed-catalog mismatch fails closed. The ID verifies snapshot
content, not the operator's identity or the provenance of their build.

Rollback changes definitions, not live storage. Records written before
or after the version switch are retained. The initial version can
include multiple apps. In this first managed mode, later releases may
change presentation and content, but must keep the same app IDs, app
access policies, entities, and action definitions. Changes that require
a data migration or a runtime upgrade are outside this rollback mode.
For those changes, plan a separate deployment and back up your data first.

Use a separate, host-controlled release directory on a local filesystem.
Keep it out of any draft, web, or source-control directory. The release
file is atomically replaced under a local writer lock; only one operator
can publish or roll back at a time. History is limited to 50 snapshots
and 32 MiB. If a process crash leaves `.release-lock`, verify that no
operator process is still using it before removing it. Back up the release
directory and record storage separately. This is a local operator
workflow, not a multi-tenant control plane or a public deployment.
