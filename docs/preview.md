# Preview and review a draft

```sh
node src/cli.mjs preview ./draft-apps/equipment.json
node src/cli.mjs preview ./draft-apps/equipment-v2.json --base ./draft-apps/equipment.json
```

Open the local review link printed by the command. Use **Desktop** and
**Phone** to switch the app frame between a flexible layout and a 390 CSS pixel
viewport. Both views use the same in-memory preview session. This checks
responsive layout; it is not native-device or Safari emulation.

**App change review** groups changes by pages, records, workflow rules and
actions, permissions, and integrations. It identifies affected definitions
and flags which owners should review changes before publishing. It never
inspects live records or approves a release. In Studio with a draft directory,
choose **Review** beside any retained revision to compare that revision with
the current saved revision and browse its pages in a read-only frame.
The frame does not load saved records or accept submissions. Reviewing
does not restore a revision, overwrite the editor, or publish it.

**Blueprint changes** shows added, removed, and changed values with the old
and new values side by side. Long values and large diffs are abbreviated.
The optional base and draft must identify the same app.

The preview uses a separate loopback server and only receives the chosen
draft and optional base. It never opens a production storage directory.
For workflows without an explicit fixture collection, preview tries to
submit a synthetic request using the same built-in submission handler as
the app form. Required text gets a fictional value (or the first valid
choice), numbers use 1, and required references need a fixture record.
The draft's rules determine whether the request is accepted and which state
it enters. See **Sample rows not added** in the preview when the generated
values were rejected or the workflow needs an authorized requester.
Curated starter collections remain explicitly seeded snapshots, not inferred
submissions.

You can enter your own fictional records, choose actions, and watch supported
local timers and receipts run in memory. Stop and restart the preview to
reset it. Nothing is published.

Only built-in capabilities run by default. Preview rejects custom renderers,
optional packs, live connector calls, and external or filesystem effects.
The explicit fictional catalog rehearsal below is the only connector UI
exception; it does not run a connector handler.

## Compare with a release target

Export a catalog on the runtime that will host the app, using the same pack
flags as that runtime. Bring only the catalog and optional list of role IDs
into the isolated preview:

```sh
node src/cli.mjs catalog > target-catalog.json
node src/cli.mjs preview apps/northline.json --target-catalog target-catalog.json
```

Use `--target-catalog` with `studio` or `showcase` to see the same check
when opening a draft in Studio preview. To verify the declared role names
as well, pass `--target-roles roles.json`. The file should contain a JSON
array such as `["requester", "reviewer"]`. An empty array declares no roles;
omitting the option leaves required roles unchecked.

**Release target check** reports missing capabilities, provider or version
differences, action or nesting differences, declared schema differences,
and missing required roles. It identifies the block type and affected page
IDs so an author can find what to change. Export the catalog again when
the target's runtime or installed capabilities change.

This is a comparison against a supplied snapshot. It does not install target
packs, execute the target runtime, grant permissions, validate live identity
or connector credentials, or certify publishing. Preview continues to use
disposable records and does not load target code. Use validation on the
actual target before release. A Node host can supply the same data with
`createStudioServer({ target: { catalog, roles } })`.

## Rehearse integration and role behavior

```sh
node src/cli.mjs preview examples/mock-catalog/apps/equipment.json --rehearse-integrations
```

Open **Integration rehearsal** under the app frame. The frame shows the
available case. The panel shows both the same table with fictional rows and
the same renderer's unavailable message. The flag accepts only the
repository's fixed `demo-catalog.list` fixture contract; it does not import
target connectors, run operation handlers, accept credentials, or fetch data.
Use the same flag on `studio` or `showcase` before importing the example.
The Node SDK option is `rehearseIntegrations: true`.

In Studio, open **Admin Operations**, switch to a fictional account, and
open preview. **Role rehearsal** shows what signed-out and single-role
accounts could do under the blueprint rules. The counts show protected
workflows the role can submit to or review, assuming another user owns the
request. Adding a role to the target list does not grant it locally or on
the target. Verify identity-provider mappings, actual credentials, tenant
access, and data grants separately before release.

## Review a repaired import

When an import contains a broken page or entity reference, Studio identifies
the referenced field and offers valid replacements. Applying a correction
updates the pending import only. **Review the repair diff** shows the old
and new values against the original upload. Only **Open repaired blueprint**
changes the editor, and only once the complete blueprint passes validation.
Use the normal Studio preview to test it with disposable data before export.
