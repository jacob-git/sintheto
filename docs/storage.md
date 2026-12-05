# Local storage and offline migrations

The server takes a synchronous storage provider with `read(scope, appId, collectionId)`, `save(scope, appId, collectionId, rows)`, and `writeReceipt(appId, workflowId, receipt)`. The default provider uses local JSON files: workflow rows at the root, typed entity rows in `entities/`, and idempotent receipts in `receipts/`. A storage provider's receipt writer must be idempotent for the supplied receipt ID. A custom provider is trusted host code, not something an app definition loads. The existing reader and worker assume a single writer; this is not a production datastore or live migration service.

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
