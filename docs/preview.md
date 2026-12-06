# Preview and review a draft

```sh
node src/cli.mjs preview ./draft-apps/equipment.json
node src/cli.mjs preview ./draft-apps/equipment-v2.json --base ./draft-apps/equipment.json
```

Open the local review link printed by the command. Use **Desktop** and
**Phone** to switch the app frame between a flexible layout and a 390 CSS pixel
viewport. Both views use the same in-memory preview session. This checks
responsive layout; it is not native-device or Safari emulation.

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

Only built-in capabilities run here. Optional packs, custom capabilities
and renderers, connector calls, and external or filesystem effects are not
available in preview. A draft requiring such a capability is rejected rather
than running that capability with access to live data.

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
or connector credentials, or certify publishing. Preview still runs only
its built-in capabilities and disposable records. Use validation on the
actual target before release. A Node host can supply the same data with
`createStudioServer({ target: { catalog, roles } })`.
