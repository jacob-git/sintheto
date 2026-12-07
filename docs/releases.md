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

## Check records before activation

Pause writes and the background worker before running the data check or
activation. Run against the actual local record directory or use a separate
restored copy for rehearsal:

```sh
node src/cli.mjs check-release ./drafts --release-dir ./releases --data-dir ./records
node src/cli.mjs publish ./drafts --release-dir ./releases --data-dir ./records
```

`check-release` is read-only. It reports record and pending-work counts,
affected record counts, and up to 30 examples with collection and record
IDs, not stored field values. It exits nonzero for incompatible data,
an unreadable or oversized collection, or an incompatible blueprint
contract. The inspection is limited to 500 collections and 100,000
records, with a 16 MiB limit per local file; it fails closed at the limit.

A successful checked publish, rollback, or stage enrolls the ledger in
data checks. CLI ledgers are bound to the canonical record-directory path.
Use the same `--data-dir` for future publish, stage, approve, or rollback
commands and when serving the release. For reviewed releases, approval
rechecks storage rather than trusting the staging result. Existing
un-enrolled ledgers retain their original behavior until a checked release
operation enrolls them. Embedded hosts can supply an explicit read-only
storage reader and are responsible for pointing it at the correct store.

A clean report does not authorize a data-contract change. The existing
compatibility gate still blocks structural changes; this check explains
why particular records would break and does not migrate them. A release
ledger lock serializes release operators, not app writers. This is not a
transactional check across running workers or a production datastore.

## Trace a local release

The `releases` command shows publish and rollback events, their previous
and new release IDs, UTC timestamps, and the operating-system account
that ran the command. It also shows each blueprint's fingerprint, access
policy, entity names, workflow states, and known connector references.
A connector reference describes what the blueprint asks to use, not
credential access. Historical releases first created before auditing was
added have no retrospective activation events.

The managed server writes completed form actions to
`actions.audit.jsonl` inside its record directory. Each event carries
the action and app IDs, release ID, and the exact blueprint fingerprint
used by the request, even if a new release activates during that request.
Embedded hosts can pass a `writeAudit` callback to `createAppServer`.
Verified user IDs are included when a host identity resolver is
configured. Anonymous actions have a null actor. Form bodies, cookies,
credentials, and record contents are not logged.

This is local operational history, not a compliance-grade audit trail.
Workflow timer and background effects, true blueprint authorship,
tamper-evident retention, and atomicity between storage and action audit
writes are not covered. The server logs an audit write failure without
retrying a mutation that already completed. Restrict access to both
release and record storage, and rotate the local action log as needed.
Release operation history is capped at 1,000 entries.

## Require independent release review

Use `stage` instead of `publish` to enroll a managed directory in reviewed
mode. This is an opt-in policy for that directory, including subsequent
rollbacks. It does not make a staged blueprint active.

```sh
node src/cli.mjs stage ./drafts --release-dir ./releases
node src/cli.mjs releases --release-dir ./releases
node src/cli.mjs approve <full-review-id> --release-dir ./releases
node src/cli.mjs stage-rollback <full-release-id> --release-dir ./releases
```

The staging response shows a review ID, exact release fingerprint, previous
release, preparer, checks passed, and a summary of app access, data
collections, workflows and connector references. Have an independent
reviewer inspect it before approving. A new stage supersedes the old
review ID. Changes to the source drafts do not change the staged snapshot.
Approval checks the pin and compatibility again under the writer lock,
then activates the reviewed snapshot and records the two operators in the
same ledger update. Direct publish and rollback cannot bypass this mode.
Keep all operator tools on a build that supports the review policy.

The CLI derives identity from its effective OS account and refuses
self-approval by numeric user ID, even if the account's display name changes.
The private ledger is mode 0600; the CLI does not grant another account
access or reconfigure host permissions. For multiple operators, use a
trusted host wrapper that owns the directory and calls the exported
`stageRelease` and `approveRelease` APIs with an authorized, verified
operator resolver. Derive `uid` and `username` from host identity; never
accept them from an untrusted request or let preparation and approval be
carried out by the same user. The SDK returns an error if the numeric
identity is unavailable. A first staged release has no servable snapshot
until approved.

This gate records who prepared the snapshot, not who edited every field.
It is not proof of production identity, live connector grants, immutable
retention, or cryptographic signatures. An operator with unrestricted
filesystem write access could edit the ledger outside Sintheto. Use
host-controlled directories and restrict direct operator access.

## Production audit, retention, and traceability

For environments that need tamper-evident audit retention and release-to-action traceability across restarts, use `createProductionAudit` and `traceReleaseAndActions` in [audit.mjs](../src/audit.mjs):

- **Hash-chained JSONL with optional HMAC signatures**: `createProductionAudit({ directory, retentionDays, signingSecret })` records normalized governance and action metadata (`eventType`, `actor`, `appId`, `releaseId`, `definitionHash`, `action`, `recordId`, `checksPassed`, `capabilities`, `correlationId`) while omitting form inputs and secrets. Each entry chains `prevHash` -> `entryHash` (`SHA-256`) and signs `entryHash` when `signingSecret` is configured.
- **Verification and retention archival**: `verifyChain()` detects modified lines, broken hash chains, or invalid HMAC signatures. `pruneExpired()` archives expired entries to `production.audit.archive.<timestamp>.jsonl` while updating `initialPrevHash` so active chain verification remains valid.
- **End-to-end release trace**: `traceReleaseAndActions({ releaseDirectory, auditDirectory, releaseId })` joins the release ledger snapshot (exact definition hashes, access policy, entity list, capability pin, preparer/approver reviews) with matching production audit entries for a release or record ID.
