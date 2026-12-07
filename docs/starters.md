# Starter delivery contract

Every starter in Studio declares a consistent contract in
[starter-templates.mjs](../src/starter-templates.mjs) so authors can inspect
what a starter does, preview its screens before choosing it, start with sample
data or a blank workspace, and check upgrade notes.

## What each starter declares

| Field | Purpose |
| --- | --- |
| `version` | Semantic version (`major.minor.patch`) of the starter blueprint. |
| `audience` | Who the starter is designed for. |
| `job` | One-sentence description of the operational job it handles. |
| `capabilities` | Built-in capability types used in the blueprint. |
| `connectors` | Any external connectors required (empty for built-in starters). |
| `setupFields` | The main fields, lists, or rules teams usually customize first. |
| `fixturePresets` | `sample` (seeded fictional records) and `blank` (empty collections). |
| `resetBehavior` | How preview data behaves on reset, reload, and blueprint export. |
| `upgradeNotes` | Version history noting what changed and whether stored records require migration. |

## Preview before choosing, start blank, and reset

1. Open **View blueprint** or **Preview starter** (`/__sintheto/studio/starter-preview/<id>`)
   to inspect the starter contract, read-only screens, and upgrade notes
   without replacing your current Studio draft.
2. Choose **Use starter with sample data** (`preset=sample`) to explore with
   fictional records, or **Start blank (your own data)** (`preset=blank`) to
   load the same blueprint with empty collections.
3. While a draft is open in Studio, use **Reset sample data** or **Clear
   preview data** to switch between seeded sample records and a clean slate
   without altering the blueprint or saved draft revisions.
4. Use **Save draft locally** and **Save a copy** (with `--draft-dir`) to keep
   independent copies created from the same starter. Blueprint exports never
   include sample or preview records.
