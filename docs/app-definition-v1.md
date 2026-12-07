# Sintheto app definition v1

Sintheto reads UTF-8 JSON files from the apps directory on each request. Keep definitions at or below 128 KiB. The [JSON Schema](app-v1.schema.json) describes the built-in vocabulary for editor tooling; the runtime uses its own dependency-free validator and also checks references between fields. App files do not need a `$schema` property. To use a schema in your editor, associate the relevant files with `docs/app-v1.schema.json` in the editor configuration.

## Application

| Field | Meaning |
| --- | --- |
| `version` | The integer `1`. |
| `id` | Stable slug: a lowercase ASCII letter followed by up to 47 lowercase letters, digits, or hyphens. Unique across app files. |
| `title` | Nonblank display text, at most 200 characters. |
| `blocks` | For a single-page app, an ordered list of 1–100 blocks. |
| `entities` | Optional list of typed data models and references in the same app. |
| `pages` | For a multi-page app, an ordered list of 1–100 pages. Use exactly one of `blocks` and `pages`. |

The app is available at `/<app-id>`. Unknown fields and unregistered block types are rejected, and if multiple files claim the same ID, none of those files is loaded. Other valid apps keep working and the local index gives an error for each skipped definition.

## Built-in blocks

**Text:** `type: "text"`, `heading` (nonblank, up to 200 characters), and `body` (nonblank, up to 4,000 characters). Headings and body are plain text, not HTML or executable code.

**Workflow:** `type: "workflow"`, `id` (slug), `heading` and `fieldLabel` (nonblank, up to 200 characters), `initial` (the ID of an existing state), and `states` (1–100 objects). Each state has a unique slug `id`, a nonblank `label` of up to 200 characters, and optional `next`, an array of unique IDs for permitted target states. Omit `next` or use `[]` for a terminal state. Workflow IDs must be unique within the app because they bind both actions and storage. Keep app and workflow IDs stable to retain existing records.

See [equipment requests](../apps/requests.json) for a complete example.

**Layout:** `type: "layout"`, `mode` of `stack`, `regions`, or `section`, optional `heading`, and nested `blocks`. Regions use responsive columns when space permits. Nested blocks use the same registry as top-level blocks.

**Records list:** `type: "records"`, `heading`, `source` (a workflow ID in the same app), and `detailPage` (the ID of a record page for that workflow).

**Record detail:** `type: "record"` and `heading`. Use only on a record page. It renders the row resolved for that URL, not a duplicate copy in the definition.

**Entity form:** `type: "entity-form"`, a unique action `id`, a `heading`, and `entity` referring to a declared model. The runtime renders inputs for the declared fields and a simple summary of saved records.

## Typed entities and relationships

An entity has a unique `id`, a `label`, and 1–100 fields with unique `id` values, a `label`, a `type`, optional `required`, and (for scalar fields) an optional typed `default`. The field types are `text` (up to 500 trimmed characters), `number` (finite decimal values), `boolean`, and `reference`. A reference requires a `target` entity ID in the same app and stores the ID of an existing target record. Reference fields cannot have defaults. Missing optional fields without defaults are omitted rather than stored as null.

The action at `POST /<app-id>/<form-id>` accepts field names from its entity config and validates types and references on the server. A valid create gets HTTP 303; invalid data gets 422. The optional editable list described below can update an entity record; deleting entity records is not supported. [Equipment Inventory](../apps/inventory.json) shows a request pointing to a record in the equipment catalog.

## Entity lists and editing

See [data value semantics](data-semantics.md) for defaults, blanks, numbers, and calendar values shared with CSV.

An `entity-list` takes a unique action `id`, `heading`, `entity`, and `columns` (field IDs). Optional fields:

- `search`: scalar fields to search, case-insensitive substring match across any configured field.
- `filters`: scalar fields to filter, case-insensitive exact match combined across configured filters.
- `sort`: allowed scalar sort fields, ascending or descending. Numeric fields sort numerically. Missing values sort last.
- `pageSize`: 1–100 rows per page (default 20).
- `editable`: enables server-validated updates from the record detail form; omitted means read-only.

The list shows the full record when a user selects **View**. Its controls are URL query parameters namespaced by block ID, e.g. `?entries.q=lee&entries.filter-active=true&entries.sort=name&entries.page=2`. Only fields enabled by the definition can be searched, filtered, or sorted. Reference fields may be displayed, but are not supported as search, filter, or sort keys in this version.

An editable list accepts form-encoded updates at `POST /<app-id>/<list-id>/<record-id>`. The form replaces the record's field values after schema and reference validation; the ID is preserved. Missing optional fields are cleared or get their default. Invalid fields return 422 and do not write changes. Read-only lists and unknown records return 404 for writes. See the [Community Directory](../apps/directory.json).

## Pages and navigation

Every page has a unique slug `id`, `title`, and `blocks`. In a multi-page app, `home` is required and maps to `/<app-id>`; other regular pages are linked at `/<app-id>/<page-id>`. A detail page has a `recordSource` pointing to a workflow. It maps to `/<app-id>/<page-id>/<record-id>` and is reached from a list rather than the top navigation. Detail pages are read-only. Missing pages or records return 404. See [Equipment Review](../apps/review.json) for a list, queue, and separate detail route.

## Page selection bindings

A page may declare `selections`, a list of `{ "id": "...", "entity": "..." }` bindings. Each ID is unique on the page and each entity must be declared in the app. A list with `selection` picks a binding for its **own** entity and writes a selected record ID into the URL. It highlights the selected row and delegates details to another block, so it cannot use `editable: true` in this mode.

A separate `entity-detail` block takes `heading`, `selection`, and optional `fields`. It reads the same typed binding and displays the record, regardless of which list selected it. The runtime validates references, resolves the selected record only from that app's entity, and preserves list filters when the selection changes or clears. An absent or invalid ID leaves the detail panel empty. This works on refresh and with a shared local URL, without wiring one component to another or requiring client-side code.

See the **Directory focus** page in [the directory example](../apps/directory.json).

## Reusable screen patterns and mobile web

- `content-page`: `heading`, `body`, and optional `sections` of `{ heading, body }`. It supplies a shared article layout for plain text.
- `form`: the same `id`, `heading`, and `entity` as `entity-form`, plus optional `intro`. It uses the existing server-validated create action.
- `browse-detail`: `id`, `entity`, a declared page `selection`, a `list` (heading, columns, and optional search, filters, sort, and page size), and a `detail` (heading and optional fields). The pattern composes an entity list and independent detail block through the registered capabilities.

A wide browser shows a table and side detail pane. At 650 CSS pixels or narrower, the same list renders as cards; choosing a record displays the detail as the only content pane, with **Back to results** preserving the filter and selection URL rules. Both renderings point to the same typed record ID. The app does not author device-specific layouts and does not need client-side JavaScript for this behavior. See [Directory focus](../apps/directory.json) and [Browse equipment](../apps/inventory.json).

## Action bindings and errors

The runtime generates HTML forms from the workflow config:

- `POST /<app-id>/<workflow-id>` takes form-encoded `text` (1–200 characters, trimmed), creates a record in the initial state, and redirects to the page that owns the workflow with HTTP 303.
- `POST /<app-id>/<workflow-id>/<record-id>` takes `current` and `next`. The server compares `current` with the saved state and checks that `next` is allowed from there. Success is HTTP 303; a stale or disallowed transition is 409.
- Unknown apps, routes, or records return 404. Invalid form values return 422; non-form submissions return 415. Browser submissions must be same-origin. The loopback examples use synthetic data; a host may enforce actor and role checks on protected definitions.

## Workflow queue pagination and filters

Add `"pageSize": 25` to a `workflow` block to show at most 25 visible
requests at a time (allowed: 1–100). Opted-in queues show newest records
first and use a block-specific URL parameter such as `?repairs.page=2`.
Approval and other transitions return to the displayed queue page; new
requests return to page one. Authorization filters records before
pagination. A queue without `pageSize` retains its original rendering
and ordering. This setting does not change a register, metrics, or
workflow storage behavior.

Set `"queueFilters": true` to add title search and a status filter. Search
matches a substring of the request title without regard to case. The status
picker lists the workflow's declared states. Both controls apply to the
authorized records before pagination and use block-specific URL parameters
such as `?repairs.q=cart&repairs.state=release-review`. A decision preserves
those filters. When the updated request leaves the filtered results, focus
returns to the filter controls.

A queue with filters may also declare `queuePriority`, an ordered list
of distinct state IDs. When no status is selected, the queue shows only
those states, in that order, newest first within each state. Search
applies to that default set; choose **All statuses** to search every
authorized row. The first-result shortcut goes to the first record on the
current page. Existing workflows without this setting keep their behavior.

Set `"compactDecisions": true` to collapse named queue actions into
keyboard-expandable choices. A validation error reopens the attempted
action and focuses its invalid field. This does not change permissions.

### Separate intake and review

Set `intakePage` on the workflow to a regular page containing exactly one
`{ "type": "workflow-intake", "heading": "New request", "source": "requests" }`
block, where `source` points back to the workflow ID. Place the workflow
itself on a different page. Its view shows the queue without the submission
form. Set `detailPage` to a record page with that workflow's `recordSource`.
Queue titles link to those details. Invalid submissions re-render the
intake page; successful submissions open the new record. Both pages use
the same action endpoint, stored records, and access rules.

## Named decisions and record history

A workflow can add `decisionActions` to label a manual transition and
optionally require a reason. For example:

```json
{
  "id": "return-for-changes",
  "label": "Send back",
  "from": "submitted",
  "to": "returned",
  "reasonLabel": "What needs changing?"
}
```

Add the object to the workflow's `decisionActions` array. Each ID and
each `from`/ `to` pair must be unique in that workflow and target an
existing nonscheduled edge. The generated form posts `current` and
`decision` (the action ID), plus `decisionReason` when required
(1–300 characters after trimming). For an edge declared this way,
the old `next` field cannot substitute for the action ID. Unnamed
edges still accept `next`. Named actions do not replace approval
confirmation or reviewer permissions, and automatic rules cannot
take a named edge. Reasons are not included in connector calls or
host action diagnostics.

Opting in also records submissions, manual transitions, and completed
timer transitions for that workflow. The built-in `record` detail
shows the latest 50 recorded steps, newest first, including the
resulting state, server timestamp, and any reason or trusted actor ID.
Older records aren't backfilled; truncated history is marked. Reasons
are visible to everyone who can read the record, so avoid confidential
information in shared workflows. This timeline is not a compliance audit
log. See [Northline](../apps/northline.json) for a JSON-only example.

## Workflow rules

A workflow may declare `numberFields` (`id`, `label`, optional `required`) and `events.created` or `events.transitioned`. Numeric form values must be finite. An event runs before the record is saved; a failed requirement or an illegal state change leaves storage unchanged.

- `require`: check a condition; use `message` if it fails.
- `if`: evaluate a condition and run `then` or optional `else` actions in order.
- `set-state`: choose a declared state. On creation it can set the starting route; after a submitted transition it may only follow another edge already allowed by the state graph.

Conditions include `state-is`, numeric `gt`, `gte`, `lt`, `lte`, and `eq` on a declared numeric field, and [typed reference checks](#workflow-references-and-derived-availability). An omitted numeric value does not match. A failed numeric requirement on intake appears beside the affected field, with the submitted values still in the form. Definitions may declare up to 50 rules and nest at most five levels. The scoped rules above do not run custom code, create external side effects, wait, or retry; the optional durable layer below handles wait and receipt execution. In [Expense Approval](../apps/expenses.json), amounts at or above 500 enter the manager-review state. That state is a routing example, not an authorization role.

## Durable timer, approval, and receipt runs

Add `durable` to a workflow to configure any of these:

- `approvalStates`: state IDs whose outgoing manual transition requires the explicit confirmation checkbox (form field `approved=yes`). Timers and rules cannot bypass this wait. It is not authenticated role-based approval; the local demo has no user accounts.
- `timers`: entries with `state`, `delayMs` (100 ms to 30 days), and `next`. The target must be an existing outgoing edge. The deadline is persisted when the state is entered. The single-process worker resumes overdue timers after restart, honors transition rules, and reports a blocked timer if it cannot proceed. Timer cycles with no manual step are rejected; automatic transitions are bounded.
- `onEnter`: entries with `state`, `action: "write-receipt"`, `message`, and an optional `retry` with `maxAttempts` (1–10) and `delayMs`. A pending receipt is saved with the record before delivery. Its stable ID makes replay idempotent: the local sink creates one file per job and does not overwrite it on later attempts. The workflow shows pending, retry, completion, and failure states.

The worker runs while the server is up and catches up on restart. It does not send email, call a webhook, or promise exactly-once delivery to external services. Local receipt files are stored under `.sintheto/receipts` or the configured data directory. Keep active workflow IDs and state definitions stable for this prototype. See [Device Onboarding](../apps/onboarding.json).

## Extension point

The host, not the definition, registers a capability with `registry.register(type, { validate, render, action?, children?, validateLinks?, tick? })`. `validate(block, location)` checks capability-specific config. `render(block, { appId, readRecords })` returns HTML; escape user-supplied text. An optional `action(block, { segments, data, readRecords, saveRecords })` handles app-scoped form submissions. Return no value to redirect to the app, or a `{ status, message }` problem. The built-in storage writes synchronously in one local process; do not assume read-modify-write is safe across awaits or separate processes. Action-capable blocks require a unique `id` in the app. `children(block)` optionally exposes nested blocks to validation and routing; `validateLinks(block, context)` can check cross-block and cross-page references after indexing. App JSON must never load code or grant permissions. A custom capability can extend the machine-readable vocabulary without changing the core loader. See the [registry test](../test/registry.test.mjs).

## Optional Pallattu table

When the host explicitly enables the Pallattu table pack, a `table` block takes `heading`, `data` (the ID of a workflow in the same app), and `columns` (an ordered list of objects with `key` and `label`). The pilot supports unique keys from `id`, `text`, and `state`. The server provides a plain HTML fallback and serves the pinned table module locally. No scripts, package names, or asset paths are accepted from app definitions. This block is not part of the built-in editor schema.

## Optional mock catalog pack

Start with `node src/cli.mjs serve ./examples/mock-catalog/apps --mock-catalog`. Two JSON apps use the same `demo-catalog` connector, but select different catalogs and output columns. No package installation, network access, or secret is needed. Its `connector-table` block takes `heading`, `connector`, `operation`, `input`, and `columns`. The input fields and allowed output columns are checked before the app loads. The runtime validates returned rows before display. Malformed or failed output shows an unavailable state rather than partial or unvalidated data.

A host installs a pack with `registry.installPack({ id, version, capabilities, connectors }, allowedPermissions)`. Versions are exact, an install grants nothing by itself, and names are scoped to the host registry. The mock only gets the explicit `fixtures:read` grant. Connector operations declare typed input fields and typed output row fields; this first contract supports synchronous read operations. Permission declarations are host policy checks, not a sandbox for arbitrary plug-in code. App JSON cannot install packs or request extra permissions. See [mock catalog source](../src/packs/mock-catalog.mjs) for the pack contract.

## Optional Pallattu chart and dashboard

With `--pallattu-charts`, a `chart` block takes `heading`, `data` (the ID of a workflow in the same app), and an optional `kind` of `bar`, `horizontalBar`, or `donut`. The runtime supplies only counts by declared state; record text and raw rows are not included in the chart payload.

With `--pallattu-deck`, a `dashboard` block takes a slug `id`, `heading`, a list of up to eight `datasets` (`{ "id": "...", "workflow": "..." }`), and up to 12 `widgets` (`{ "id": "...", "type": "chart" | "table", "title": "...", "dataset": "..." }`). Optional `kind` is supported only for a chart widget. Each dataset must bind a workflow declared in this app, and each widget must use a declared dataset. The adapter supplies a layout and configures view mode with editing and sharing disabled. The backend controls which aggregate data is delivered; view mode is not an authorization boundary.

Both packs use the pinned Pallattu 0.4.0 packages. The chart has no dependencies and the dashboard's graph contains only Pallattu data, layout, charts, and table. No definition may load a URL, package, script, custom query, or dashboard plug-in. The plain HTML counts remain available even when the interactive module cannot load.

### App translations

An app can add a top-level `translations` object keyed by language tag. The
server uses the browser's `Accept-Language` header, falls back to a matching
base language, and uses English if no configured locale matches.

Use authored display strings as keys for titles, page and block headings,
allowed choice labels, states, decision actions, and messages declared in rules.
For shared workflow and navigation copy, use stable message IDs such as
`chrome.skipToContent`, `queue.search`, `workflow.saved.decision`, or
`workflow.fieldRequired`. The browser receives the translated copy, not the
IDs. Runtime lookup prefers the stable ID, then an older English-key
translation, then the original copy. Older blueprints can keep their keys.

Some shared messages provide named placeholders: `{field}` in validation,
`{count}` in queue counts, and `{page}` and `{total}` in pagination.
Keep the names but move them as your language needs. Dictionaries are plain
text, not markup or code. [Northline](../apps/northline.json) shows the
shared IDs and authored labels used for a full Spanish purchase workflow.
[Volunteer Signups](../apps/volunteers.json) shows the older English-key form.

Workflow numbers and timestamps are formatted for display; record and state
IDs, numeric values, UTC timestamps, rules, and URLs don't change with locale.
Server problem pages, the Studio shell, and optional packs are not fully localized.

### Searching app reference pages

Add a `content-index` block on a regular page to browse and search up to
24 other regular pages in the same app. List their IDs in browse order.
Each listed page must have a top-level `content-page` block; the index
never reads record data, nested blocks, remote sites, or files.

```json
{
  "type": "content-index",
  "id": "resources",
  "heading": "Find a guide",
  "searchLabel": "Search by topic",
  "pages": ["first-week", "access-policy", "agreements"]
}
```

The built-in GET form uses a shareable query such as `resources.q=project`.
Search checks words in the page title, content headings and body text.
Results link to the page and display an excerpt from its closest matching
section. Titles and headings rank above body matches. Changes in Studio
are reflected without building a separate search index. Keep stable page
IDs to preserve links; the visible titles can change independently. See
the [Resource Hub starter](../examples/templates/resource-hub.json).

### Schedules and related records

Entity fields may use `date` (a real calendar date in `YYYY-MM-DD`, years
1000–9999) or `time` (local 24-hour `HH:mm`, without a timezone). Entity
`unique` accepts lists of field IDs for compound uniqueness. The local
runtime rejects an insert or edit that duplicates an existing combination;
constraints with a missing optional field don't apply to that record.

Entity-list `filters` can include reference fields. Authors get a picker
for the related records and, for optional relationships, an Unassigned
option. An `operations-overview` may use `entitySource` instead of workflow
`source` to count records. Entity metrics can include
`where: { "field": "volunteer", "presence": "missing" }` or `"present"`.

A workflow metric can set `queue` to the page that contains its source
workflow with `queueFilters: true`. This adds a **View records** link to
the same records counted or summed by that metric. For a filtered metric,
the link applies its `states` (up to 12); for an unfiltered metric, it
includes all statuses even if the queue normally opens on priorities only.
The queue still enforces its usual record-level permissions.

### Copying a related set into an empty group

Use an `entity-copy` block to start a new project checklist, service roster,
or similar group from a previous one. The destination parent already exists.
Choose a required reference in the child entity as `groupBy`:

```json
{
  "type": "entity-copy",
  "id": "copy-roster",
  "heading": "Copy a previous roster",
  "entity": "slots",
  "groupBy": "service",
  "copyFields": ["role", "arrival", "meeting"],
  "fromLabel": "Previous service",
  "toLabel": "New service",
  "submitLabel": "Copy serving slots"
}
```

Only listed stored scalar fields are copied. Other relationships, notes
unless explicitly listed, and calculated values are not carried over.
Declared defaults apply to omitted fields. Parent records and the source
rows remain unchanged; the new rows get new IDs. Active source rows are
copied in one write after checking types, required fields, uniqueness, and
capacity. The destination must have no active or archived rows. A repeated
submission or failed validation does not append partial or duplicate
records. Each copy supports up to 100 rows within the local collection
limit. Clock labels are copied as written, not shifted by the difference
in start times.

The [Church Ministry Hub starter](../examples/templates/church-ministry.json)
copies serving roles, arrival times and meeting locations, but deliberately
does not copy volunteer assignments or notes. Its volunteer view is a
shared read-only preview, not a personal account or reminder service.

### Calculated entity fields

Add a read-only number to an entity by naming two stored number fields on
the same record. For example, multiply the quantity of cartons by the units
in each carton:

```json
{
  "id": "total-units",
  "label": "Total units",
  "type": "number",
  "calculation": { "op": "multiply", "fields": ["cartons", "units-per-carton"] }
}
```

Use `add`, `subtract`, `multiply`, or `divide`. Operand order matters for
subtraction and division. The field is available in lists and details and
can be searched, filtered, or sorted as a number. To sum it across
matching records before pagination, add `"calculatedTotals": ["total-units"]`
to the entity list (or the list within a browse-detail block). Missing
operands, division by zero and nonfinite results produce no field value,
not zero. Totals report coverage when some matching records are skipped.

Define the calculation in blueprint JSON; it is not a script. Only the
inputs are editable or included in portable CSV. See
[calculation and rounding semantics](data-semantics.md#calculated-numbers).

### Workflow references and derived availability

Workflow `referenceFields` are named, labeled links to declared entities.
Set `required: true` to require a valid linked record for new submissions.
The queue, register, and detail use the current related record label; when
a saved ID no longer resolves they show **Unavailable record** without
dropping the work item or overwriting the ID.

Rules in `events.created` and `events.transitioned` can use:
- `{ "op": "reference-present", "field": "asset" }` for any existing record in the field's target entity.
- `{ "op": "reference-is", "field": "asset", "value": "record-id" }` for one exact, existing record ID. Labels and other fields cannot be compared with this operator. Use fixed IDs only when those IDs are stable across deployments.

Both are false for an omitted link or missing target, even if the stored
ID matches an exact rule. Use `if` to choose a branch or `require` to reject
a submission or decision with an explanation. Automatic transitions run
the same checks; a failed requirement marks the timer blocked without
moving the record or repeatedly retrying. Other actions are unaffected
unless their rules explicitly require the reference.

`exclusiveActive: { "field": "asset", "states": ["reported", "in-repair"] }`
enforces one active workflow record per value of that required reference.
This policy is not compatible with automatic workflow timers in v1.

An entity-list can declare
`availability: { "source": "repairs", "label": "Availability", "ready": "Available", "held": "On hold" }`.
The source workflow's exclusive reference must target the list's entity.
For a restricted workflow, only reviewers with full record visibility
can see or filter the derived status. A hidden repair never makes an
asset look available to other roles. The runtime computes
the label and filter from active records. Add `enabledField` with a
boolean field ID and a `disabled` label to keep an item out of use after its
hold clears. An open work order takes priority; without one, only a true
value (or a declared true default for a missing value) is ready.

Put the same `availability` object on a `browse-detail` block to show one
status in its table, phone cards, and selected record. A standalone
`entity-detail` can use it too. The [Asset Register starter](../examples/templates/asset-register.json)
uses the existing repair workflow and typed asset tags. It records why
a repair passed or failed verification without asking users to separately
set the equipment status after a repair.

A read-only
list may use `presentation: "adaptive"` for cards on phones and a desktop table.
Set `"compactFilters": true` to put secondary filters and sorting behind
a native disclosure while keeping search visible. The disclosure shows the
number of applied choices, and clearing those choices preserves search.
An optional `description` of up to 500 characters appears below the heading.

### Assigning workflow records

Configure `"assignment": { "field": "owner", "states": ["new", "assigned"] }`
on a workflow to manage an optional reference field from the queue, rather
than accepting it at intake. The field targets an entity in the same app,
such as a directory of coordinators. Operators can assign and reassign
only in the listed states. With workflow access enabled, the same review
permissions apply, including the rule against reviewing your own request.
An assignment does not grant access, change the workflow state, or trigger
a receipt, timer, or external notification.

Assignment changes rotate the record revision. Stale forms cannot overwrite
a handoff, and invalid or unchanged choices do not add history. Work history
retains the previous and new assignee labels as they were at the time. Use
a `reference-present` rule to require an existing owner before a status
change. The [Service Desk starter](../examples/templates/service-desk.json)
shows this pattern without app-specific code.

### Workflow deadlines

Set a submission deadline in elapsed UTC hours:

```json
"deadline": { "hours": 48, "activeStates": ["new", "assigned", "in-progress"], "escalationHours": 12 }
```

The server stores each new ticket's due time at submission. Handoffs,
resolution, and reopening keep that original time; changing the blueprint
policy only affects new tickets. Existing records without a deadline show
**No deadline recorded** rather than getting an invented value. The deadline
becomes overdue at the stored instant and **Needs escalation** at the
optional number of hours past that instant. Neither status is shown in
states outside `activeStates`. Both hour settings accept whole numbers
from 1 to 8,760 and do not count business hours or holidays.

For a business-clock cutoff, use `local` instead of `hours`:

```json
"deadline": {
  "local": { "days": 1, "time": "17:00", "timeZone": "America/Chicago" },
  "activeStates": ["new", "assigned", "in-progress"],
  "escalationHours": 12
}
```

This example means 5 p.m. on the next calendar day in Chicago, even when
the elapsed time differs across a daylight-saving change. Specify 1 to 365
calendar days, a 24-hour `HH:mm` time, and a named IANA time zone (or
`UTC`) supported by the host. If the target clock time is skipped,
submission fails without recording a ticket. If the clock time repeats,
the default is also to reject submission; set `"repeatedTime": "earlier"`
or `"repeatedTime": "later"` to select one occurrence explicitly. The
resulting instant is stored and displayed in UTC; escalation continues to
count elapsed hours. This is a one-time deadline, not a holiday calendar,
recurring schedule, timer or notification.

Turn on `queueFilters` to expose the Deadline filter. **Overdue** includes
work needing escalation. **Needs escalation** shows only work beyond the
additional threshold. The ticket detail and register show the due time, and
the register shows latest activity when assignment is enabled. Escalation
is a queue flag for an operator; it does not move the ticket, change its
assignee, send notifications, or start a timer.

### Runtime form limits

Entity text fields accept up to 500 UTF-16 code units, workflow titles up
to 200, workflow text fields up to 100, and decision reasons up to 300.
The URL-encoded POST budget accounts for each declared field, including
multibyte text, with a 512 KiB hard ceiling. Numbers use finite decimal
input of up to 512 characters; reference IDs are limited to 512 code
units. Other capabilities retain a 4 KiB default. The runtime returns
HTTP 413 with recovery guidance if the request exceeds its budget.
Host storage quotas still apply independently of the form budget.

### App and workflow access

An app may set `access: { "readRoles": ["requester", "reviewer"],
"writeRoles": ["requester", "reviewer"] }`. Write roles must also be read
roles. Each workflow in a protected app then declares
`access: { "submitRoles": ["requester"], "reviewRoles": ["reviewer"] }`.
Those workflow roles must be app write roles. Workflow records store their
creator on submission from the authenticated actor, and reviewers cannot
review their own records. Protected workflow lists, metrics, and record
details use server-filtered data. A protected workflow can require
conditions, but cannot use a timer or a rule to move to another state.
Configuration never creates accounts or
asserts an actor's roles; see [host identity integration](admin-operations.md#host-integration-boundary).
