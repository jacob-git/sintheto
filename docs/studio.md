# Sintheto Studio

Run `npx @pallattu/sintheto showcase` and select **Open Studio** on the homepage. Studio and
the demos share a local address. Each has its own sample data.

To run Studio on its own:

```sh
npx sintheto studio
```

Open the printed address (`http://127.0.0.1:3002/__sintheto/studio` by default).
From then on, the workflow runs in the browser:

1. **Create draft.** Enter a prompt such as
   `Create an approval tracker called "Equipment Requests" for "Equipment needed"`
   or `Create a website called "Club" with "Practice is on Saturday."`.
2. **Save edits.** Change the app title, and for supported simple drafts,
   the page text or request field label. The identifiers in the blueprint
   are not edited by these controls.
3. **Open preview.** Switch between desktop and phone, try the workflow with
   sample data, or expand **Blueprint changes** to inspect what changed.
4. **Export blueprint** to download portable JSON. To resume, select
   **Import a blueprint file** and choose a previously exported file.

Studio is a local workspace with one open draft at a time. It stays offline, uses the
constrained local drafter, and handles only built-in capabilities. Imported
blueprints are subject to the same validation as other preview drafts. Creating
or importing replaces the open draft; editing resets the simulated data.
Without a draft directory, export before closing Studio or replacing a draft you want to keep. Export
does not include sample records or publish the app.

See [authoring](authoring.md) for the optional model handoff outside Studio
and [preview](preview.md) for the simulation boundaries.

Run the [prompt-to-preview benchmark](studio-benchmark.md) to measure the offline Studio path and reproduce the browser timing protocol.

## Visual Builder

Select **Open Visual Builder** from Studio (or open `/__sintheto/studio/builder`) to assemble and preview Sintheto apps interactively in a three-pane workspace without hand-writing JSON.

- **Build (Pages & Palette)**: add, reorder (`↑`/`↓`), switch, or remove app pages, filter the 5 component categories (**Content & Layout**, **Forms & Inputs**, **Tables & Views**, **Workflows**, and **Analytics & Integrations**), and drag components onto the canvas or into nested `layout` containers. Each dropped block automatically scaffolds required entities, workflows, or detail pages so the blueprint stays valid v1 JSON.
- **Data (Entities & Fields)**: create, rename, and delete typed entities and add `text`, `number`, currency (`USD`, `EUR`, `GBP`), `boolean`, `date`, `time`, and `reference` fields while automatically keeping dependent tables and views synchronized.
- **Workflows (States, Decisions & Rules)**: edit statuses, allowed `next` transitions, named `decisionActions` with optional reason prompts, numeric form fields, and `events.created` routing rules.
- **Live Canvas, Page Flow, Theme Presets & JSON Source**: toggle **Canvas**, **Split**, **Flow**, or **JSON** view, switch **Desktop** (`100%`) and **Phone** (`390px`) widths, preview Light/Dark mode and flagship theme presets (`default`, `northline`, `facilities`, `service-desk`, `editorial`, `midnight`), navigate pages directly via the canvas top bar and clickable preview links/KPI drill-downs, inspect the **Flow** view for navigation order, an SVG connection map, and dangling-route warnings, and undo/redo changes (`Cmd/Ctrl+Z`).
- **Property Inspector**: with no block selected, rename the active page title or URL slug (`page.id`, updating all blueprint links automatically) and reorder pages. Select any block on the canvas to configure its heading, `text` page links (`links`), workflow `detailPage` / split `intakePage` wiring, bound entity or workflow, visible columns, search/filter/sort/editable/CSV toggles, workflow pagination/filters/SLA deadlines, chart kind, dashboard widgets, or connector inputs.
- **Save & Export**: click **Copy JSON**, **Download `.json`**, or **Import `.json`** anywhere (including the static GitHub Pages Studio demo). When running Studio locally (`npx sintheto studio` or `npx @pallattu/sintheto showcase`), click **Save to Studio** to run the server `validate()` engine with revision protection and open the running app via **Open live preview**.

## Edit a draft’s structure

Open a template or import a blueprint, then select **Edit structure**.

- **Pages and navigation** adds text pages, sets the navigation order, edits
  page titles and content, and changes overview shortcuts.
- **Forms and fields** changes labels and adds text, number, and relationship
  fields to existing workflows.
- **Data and views** edits record fields and relationships and chooses the
  columns on supported lists, registers, and workflow record details.
- **Workflow** adds statuses, edits transitions and decision actions, and
  changes comparisons in existing numeric rules.

For example, open **Purchase approvals**, choose **Workflow**, and change the
escalation comparison from **5,000** to **10,000**. In **Open preview**, submit
a synthetic purchase for $5,000 and check that it enters standard review.
**Undo last change** restores the previous definition while the same draft
is open. Named drafts save structural changes as revisions. Use **Export
blueprint** to download the validated JSON.

## Repair an import or structural edit

When a blueprint fails validation, Studio shows the first issue and its
location. For supported repairs, you can supply a title or label, choose a
destination or related record type, repair a numeric rule, or replace an
unavailable component with a text block. Each repair runs the same validation
used by the runtime. Choose **Open repaired blueprint** once the blueprint
passes. The uploaded file stays unchanged.

For malformed JSON or an unsupported blueprint version, use **Choose another
file**. The installed capability catalog lists the components and schema that
Studio can validate.

If a structural change fails, choose **Return to the control**. Studio opens
the matching form using the last valid configuration so you can make the
correction there.

## Keep drafts locally

Start the showcase with a draft directory to opt in to persistent storage:

```sh
npx @pallattu/sintheto showcase --draft-dir ./drafts
```

The same option works when starting Studio on its own:

```sh
npx sintheto studio --draft-dir ./drafts
```

1. Create or import a blueprint. **Apply edits to preview** updates an
   unnamed draft without writing it to disk.
2. In **Keep this draft**, give it a name and select **Save draft locally**.
   Studio saves valid changes after a brief pause and shows the saved
   revision. Choose **Save changes** to save immediately or **Save a copy**
   for an independent experiment.
3. After a restart, open the named draft from **Saved drafts**. In
   **Revision history**, select **Restore** to bring back an earlier
   version as a new revision. Studio keeps the current version and up to
   four earlier snapshots.

Saved drafts contain the blueprint and local metadata only. Preview records,
starter fixture state, and model prompt history are excluded. A copy keeps
the blueprint's app ID.

If the draft changed in another tab, Studio stops autosave in the older
editor. Choose **Reload and review** to compare your pending changes with the
latest saved values. Choose **Load recovered edits**, review the fields, and
select **Save changes** when you're ready. Pending fields are kept in the
current browser tab. The saved revisions are kept in the draft directory.
If another draft is open after reloading, reopen the original named draft
to see its pending edits.

Use one Studio process per private draft directory and keep it on loopback.
The store supports up to 30 saved drafts; it is not a shared team store.
You can make a backup by copying the draft directory while Studio is stopped.
The default CLI, without `--draft-dir`, still makes no local writes.

## Starter gallery and app layouts

In **Start with a template**, choose **View blueprint** to inspect a starter's
delivery contract, pages, fields, and workflow rules. Each explanation links to
its JSON. Choose **Preview starter** from the blueprint viewer to try a
read-only screen preview before replacing your open draft, then pick sample
data or a blank workspace. **Reset sample data** and **Clear preview data** let
you switch or restore preview records without changing your blueprint.
**Download JSON** gives you a portable blueprint that you can import later. See
[Starter delivery contract](starters.md) for the full contract fields.

| Starter | Built-in experience |
| --- | --- |
| Purchase approvals | Northline's live spend overview, standard and escalated review, and a purchase register. |
| Service desk | Assign, hand off, resolve, and reopen fictional support tickets. Filter late work and see due dates, owners, and recent activity in the register. |
| Asset register | Locate equipment by site or owner, flag maintenance issues, and track repairs through return to service with derived readiness. |
| Team resource hub | An editorial reference site with a searchable policy index, an onboarding checklist, and guidance for organizing pages. |
| Church Ministry Hub | Plan or copy services from an earlier week, fill open roster slots, catch duplicate assignments, and check a phone-friendly volunteer assignment view. |
| Hospital Facilities Desk | An equipment availability board, repair queue, and work-order history using fictional operational data only. |
| Admin Operations Desk | A protected request queue that demonstrates requester and reviewer views and blocks self-approval. |

Sample records are added only to the local preview, not exported. Starting
from a template replaces the open draft. You can edit the app title, home
headline and copy, and the first workflow's field label when those fields
exist. **App layout** lets you switch between Standard, Operations workspace,
and Editorial site. Switching the layout does not change the app's routes,
entities or actions, but saving an edit resets the simulated preview data.

To use a blueprint outside Studio, export it and place the file in the
target runtime's apps directory. The receiving runtime will validate it,
and it starts without preview fixtures.

See the [Ministry Hub walkthrough](ministry-hub.md) for an example of two
different views operating on the same schedule.

See the [Hospital Facilities walkthrough](hospital-facilities.md) for a
workflow that changes a live operational view without duplicating records.

The [Admin Operations walkthrough](admin-operations.md) explains the
fictional identity switcher and how requests are protected on the server.

## Optional model authoring

The standard Studio CLI stays offline. In a trusted Node host, configure
`createStudioServer` with your own model adapter:

```js
import { createStudioServer } from './src/studio.mjs';
import { propose } from './your-host-adapter.mjs';

createStudioServer({ propose, modelTimeoutMs: 30_000 })
  .listen(3002, '127.0.0.1');
```

Your adapter implements `propose(request, { signal })`, passes the abort signal
to its service call, and returns a JSON object or JSON string using the
[authoring response contract](authoring.md). Keep credentials in your host,
not in an app blueprint or form. Bind Studio to loopback; the workspace
is single-user and does not have production authentication.

When configured, **Create with configured model** explicitly sends the
prompt and installed capability catalog to the host adapter. It does not
send the previous draft, its sample records, or local credentials. Creating
offline, loading a template, editing, and previewing do not invoke the
adapter. Use synthetic goals for testing. A provider can report an
unsupported feature, and the runtime rejects invalid definitions instead
of running unrecognized blocks or generated code. A failed or stale model
response does not replace the current draft.

The repository tests use a controlled stand-in for a model. End-to-end
verification against a real provider requires a host adapter, credentials,
and consent to send synthetic prompts to that provider.

## Connect your own model

Authors can connect a supported model directly inside Studio from **Connect model** (`/__sintheto/studio/model`):

- **Hosted OpenAI-compatible API** (`https://...` or loopback `http://`)
- **Hosted Gemini API** (`https://...` or loopback `http://`, sending the credential in the `x-goog-api-key` header)
- **Local model endpoint (Ollama)** (`http://127.0.0.1:...` or `http://localhost:...`, requiring no API key)

Use **Test connection** to verify reachability and discover listed models, update or replace keys at any time if a credential expires, or **Revoke connection** to clear credentials from Studio process memory. Credentials are never written into blueprints, exported JSON, saved drafts, or application records.

Before Studio sends a request to a connected model, **Prepare a model call** / **Prepare with connected model** displays the target provider, endpoint URL, model ID, and the exact outbound JSON context so the author can inspect what is shared and explicitly choose **Approve and send to model**. Apps generated from a connected model execute deterministically in the runtime and remain runnable after disconnecting or revoking the model.

### Use a built-in hosted or local adapter

In a trusted Node host, configure the built-in OpenAI or Ollama connection helpers from `@pallattu/sintheto` with a model ID and (for OpenAI) a restricted API key from outside your repository:

```js
import { createStudioServer, createOpenAIModelConnection, createOllamaModelConnection } from '@pallattu/sintheto';

const { SINTHETO_MODEL, SINTHETO_PROVIDER, OPENAI_API_KEY } = process.env;
if (!['ollama', 'openai'].includes(SINTHETO_PROVIDER)) throw new Error('Set SINTHETO_PROVIDER to ollama or openai.');
const options = { models: [SINTHETO_MODEL], timeoutMs: 60_000 };
const connection = SINTHETO_PROVIDER === 'ollama'
  ? createOllamaModelConnection(options)
  : createOpenAIModelConnection({ ...options, apiKey: OPENAI_API_KEY });

createStudioServer({
  modelTimeoutMs: 60_000,
  propose: (request, { signal }) => connection.propose(request, { model: connection.models[0], signal })
}).listen(3002, '127.0.0.1');
```

| Provider | Connection test | Approved draft |
| --- | --- | --- |
| OpenAI | Retrieves the selected model at `https://api.openai.com/v1/models/{model}` with no request body. | Responses API at `https://api.openai.com/v1/responses` in JSON mode with `store: false` and no tools. |
| Ollama | Lists installed models at `/api/tags` and checks for the exact selected ID. | Chat API at `/api/chat` in JSON mode with no tools. The default origin is `http://127.0.0.1:11434`, and any custom `origin` is restricted to bare numeric loopback HTTP(S) origins. |

Both adapters use fixed routes, reject redirects, cap outgoing JSON and decoded response bodies at 512 KiB, and cap returned draft text at 132 KiB. Timeout or abort stops Studio from waiting for the response, and neither adapter retries or surfaces raw provider error bodies. Studio validates the returned JSON before opening any draft.

For a local-only setup, use a trusted Ollama process with a downloaded local model and disable Ollama cloud features. Loopback constrains where Studio connects, not what a local server or proxy does with the request, so keep loopback outside any host proxy. For hosted use, `store: false` opts out of retrieving stored Responses and is not a zero-retention guarantee; review your provider's data controls before using anything other than synthetic goals.
