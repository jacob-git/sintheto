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

A migration plan names each changed collection. A workflow entry can remap
states. An entity or workflow entry can backfill missing fields and remap
IDs in a declared reference field. Backfills never replace existing values.
This example renames workflow states, fills in an equipment label, and
changes one request reference to an existing replacement record:

```json
[
  {
    "app": "onboarding",
    "workflow": "provision",
    "states": { "hold": "cooldown", "ready": "provisioned" }
  },
  {
    "app": "inventory",
    "entity": "equipment",
    "backfill": { "asset-label": "Imported equipment" }
  },
  {
    "app": "inventory",
    "entity": "requests",
    "references": { "item": { "sample": "replacement" } }
  }
]
```

Rehearse against the proposed definitions before writing a snapshot:

```sh
node src/cli.mjs migrate ./snapshot.json --plan ./plan.json --target-apps ./candidate-apps --dry-run
node src/cli.mjs migrate ./snapshot.json --plan ./plan.json --target-apps ./candidate-apps \
  --output ./migrated.json --expect-digest <resultDigest-from-dry-run>
node src/cli.mjs restore ./migrated.json --data-dir ./.sintheto-migrated
node src/cli.mjs serve ./candidate-apps --data-dir ./.sintheto-migrated
```

The report counts records, waiting timers, pending receipts, and receipt
files before and after and summarizes each changed collection. The optional
expected digest pins the migrated snapshot, not the candidate blueprints.
Keep the same candidate definitions for rehearsal and activation. Backfills
and reference changes require `--target-apps`; state-only plans still run
without it for compatibility, but then no target-data check is performed.
An invalid candidate or an incompatible result cannot produce a migrated
snapshot when the data check is enabled.

Migrations preserve record IDs, timer deadlines, pending job IDs, and
finished receipts. They remap active workflow states, timer edges, and
pending job state references. Keep the original snapshot and definitions
as a recovery point: restore the original snapshot into a separate new
directory and verify that combination before retiring the old setup. An
offline migration does not modify the source store or activate any
release. For structural definition changes, verify the restored copy
with a separate managed release directory; the existing ledger's strict
rollback contract cannot be bypassed. App or collection renames, live
upgrades, and a production database migration are outside this command.


## Archive or recover an entity record

Stop the app and all writers before running either command. Back up the
store first and use the current active blueprint. For a managed deployment,
use the exact active definition rather than a draft. These are local
operator commands for built-in blueprints, not public app actions.

    sintheto entity-archive apps/hospital-facilities.json equipment RECORD-ID --data-dir ./records --dry-run
    sintheto entity-archive apps/hospital-facilities.json equipment RECORD-ID --data-dir ./records --expect-digest DIGEST

Redacted reports show affected record IDs and issue codes, not field values.
Use the returned digest only after reviewing a clean dry run. Apply rechecks
the store and aborts on new incoming links, invalid data, or changes to the
selected collection or definition. It does not lock other running writers.
A single collection write is atomic; an archive is not a deletion.

Archived records keep their IDs, field values, and unique keys in the same
collection and are included in backups and storage quotas. App lists,
details, search, reference choices, and workflow rules see active entity
records only. An active entity or workflow reference, including a retained
work order, blocks archiving its target. Archived sources can retain links
to other archived records. Recover related targets before their dependents.

Use the same preview and digest flow with `entity-restore` to recover the
record. Restore checks outgoing references and unique keys before returning
the record to active views. Both operations rotate the record's edit revision.

## Preview and apply a typed entity CSV

The preview does not write any records:

    sintheto entity-import apps/hospital-facilities.json equipment equipment.csv --data-dir ./records --dry-run

Use UTF-8 CSV (commas, optional quotes, doubled quotes inside quoted
cells) with declared field IDs as the first row. Quoted fields can
contain commas or line breaks. The preview accepts up to 1,000 records,
100 columns, and 2 MiB. Forms and CSV use the same type and default
rules. References use existing active record IDs, not display labels.
Unique keys also account for archived records and earlier accepted rows.

The preview returns totals, a digest, and up to 30 rejected line numbers
and issue codes without echoing CSV field values. Rejected rows produce
exit status 1; the report remains available on standard output.

Take a backup and stop the runtime and any other writers before previewing
and applying. Use the active definition, the same file, and the same
storage directory for both steps:

    sintheto entity-import apps/hospital-facilities.json equipment equipment.csv --data-dir ./records --expect-digest <digest>

Apply revalidates against the current collection and the active reference
targets. A changed file, definition, store, or dependency invalidates the
digest. No records are written if any row is rejected. To explicitly
import only the accepted rows from a reviewed report, use
`--expect-digest <digest> --accept-valid`. The apply report includes
`imported`, `blocked`, and the rejected-row examples; a successful
partial import exits zero. A report with no accepted rows never writes.

The import appends new records with generated IDs in one atomic collection
write; it never updates existing records or restores archived ones.
References must already exist, so import referenced collections first.
This is not a concurrent write protocol and does not replace a backup.


## Export typed records

Run against a stopped local store and a validated app definition:

    sintheto entity-export apps/hospital-facilities.json equipment --data-dir ./records --output equipment.csv

The export writes declared columns in definition order, with quoted UTF-8
values. Numbers, booleans, dates and times use the import format. References
keep their target IDs. Absent fields are blank; when you import again,
the target definition can supply defaults. Archived rows, record IDs, and
revision metadata are not exported. For a full-fidelity copy that you can
restore, use a storage snapshot instead.

The command writes a new owner-only file, never overwrites an existing
file, and does not modify the store. It uses the same 1,000-row, 100-column
and 2 MiB limits as import. Money fields include the declared currency
code, such as `USD 19.99`, to prevent accidental currency changes during
import. Check who can access the destination before
exporting data.

By default, export refuses formula-like text rather than silently rewriting
it. CSV quoting does not disable formulas, and spreadsheet programs may
also coerce dates, identifiers, and numbers. Use `--raw-for-import` only
for trusted machine-to-machine transfer when the original cell text must
be preserved. Do not open those raw exports in a spreadsheet.
