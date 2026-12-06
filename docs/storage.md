# Local storage and offline migrations

The server takes a synchronous storage provider with `read(scope, appId, collectionId)`, `save(scope, appId, collectionId, rows)`, and `writeReceipt(appId, workflowId, receipt)`. The default provider uses local JSON files: workflow rows at the root, typed entity rows in `entities/`, and idempotent receipts in `receipts/`. A storage provider's receipt writer must be idempotent for the supplied receipt ID. A custom provider is trusted host code, not something an app definition loads. The existing reader and worker assume a single writer; this is not a production datastore or live migration service.

## Timer and receipt ordering

The worker first saves the new workflow state and pending job ID together
in the workflow collection. Only then does it deliver the local receipt.
A failed transition save cannot produce a receipt. If receipt publication
succeeds and the acknowledgement save fails, restarting or retrying uses
the persisted ID. The local writer leaves an existing receipt unchanged,
and the worker can then mark that job complete. Both failure points are
covered by restart tests with the file provider.

This ordering assumes one synchronous writer and an idempotent receipt
sink. It covers process interruption and save failure, not a guarantee
against filesystem or power loss. It does not provide exactly-once
delivery for external systems.

## Edit conflict recovery

Editable entity lists include the record's revision in every save form.
If another save changed the record, the server returns HTTP 409 instead of
overwriting it. The conflict shows current values alongside the valid
unsaved submission and loads the latest values into the editor. No edits
are merged automatically. Refresh older forms before saving; direct host
submissions must use the revision supplied by a fresh editor.
A revision still changes when an edit restores old values, so an old form
cannot become valid again. Existing records need no migration.

Workflow decision forms also include a revision. It changes when a
person or timer moves the record, even if the record later returns to the
same state. An outdated decision is not applied or automatically retried;
the queue shows the current status and where to review it. Receipt delivery
alone does not invalidate a decision form. Direct submissions must carry
the fresh hidden `_sintheto_revision` field as well as the current state.

## Offline backup and migration

Stop Sintheto before taking a backup. The local format does not make a cross-file live snapshot. Use an output path outside the data directory:

```sh
node src/cli.mjs backup ./snapshot.json --data-dir ./.sintheto
node src/cli.mjs restore ./snapshot.json --data-dir ./.sintheto-restored
```

The checksum detects accidental corruption, not authenticity. Treat snapshots as sensitive if their source records are sensitive. Backup and migration refuse to overwrite existing snapshots; restore refuses to write into an existing directory.

For a definition change that renames workflow states, first back up the current data and create a plan. Use original state names as keys and new names from the updated app as values:

```json
[
  {
    "app": "onboarding",
    "workflow": "provision",
    "states": { "hold": "cooldown", "ready": "provisioned" }
  }
]
```

```sh
node src/cli.mjs migrate ./snapshot.json --plan ./state-plan.json --output ./migrated.json
node src/cli.mjs restore ./migrated.json --data-dir ./.sintheto-migrated
node src/cli.mjs validate ./apps
node src/cli.mjs serve ./apps --data-dir ./.sintheto-migrated
```

Migration preserves record IDs, timer deadlines, pending job IDs, and entity records. It remaps active states, pending timer edges, and pending job state references. It leaves completed receipt history intact. Review the new definition and test against the restored copy before relying on it. App or collection renames, live upgrades, multi-writer storage, and production database providers are not supported by this command.
