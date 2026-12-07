# Sintheto Studio

Run `npm run showcase` and select **Open Studio** on the homepage. Studio and
the demos share a local address. Each has its own sample data.

To run Studio on its own:

```sh
node src/cli.mjs studio
```

Open the printed address (`http://127.0.0.1:3002/__sintheto/studio` by default).
In **Start with a template**, **Featured walkthroughs** match the four working
showcase demos. **More templates** includes Asset Register, Church Ministry
Hub, Admin Operations Desk, and Team Resource Hub. Every card lists the
intended audience, task, and real screen names. Choose **Preview** to browse a starter's screens
before opening it in the editor. These screens use only the bundled fictional
records and do not change the current draft. Open **Use this template** when
you want to try the workflow with working controls. It replaces the current
open draft, so save or export existing work first. Each preview also lists its
starter version (separate from the blueprint format version), release notes,
capabilities, and the organization-specific values to replace.

In the setup panel, give the app its own title and home headline, and choose
fictional sample records or an empty preview. With `--draft-dir ./drafts`,
enter a different **Save as a named draft** value for each copy you want to
keep. Switch between them under **Saved drafts**. A saved copy keeps its
blueprint and remembers the source starter version and record preset.
Preview edits to records are disposable. Reopening a sample copy reseeds its
original bundled fixture version if available, otherwise it opens empty.
No fixture rows or entered preview records are saved to the draft file or
copied into the exported JSON.

Use **Reset preview records** to discard changes to the open preview and
restore its original fictional or empty baseline. Studio asks you to confirm
first. The blueprint, saved revision, and other drafts are left alone.

**Compare with bundled starter** shows the copy’s source version, the bundled
version, and the current release notes. It compares the open copy to the
bundled blueprint, so differences can include your edits as well as changes
to the starter. To try an upgrade, open it as a separate named draft; Studio
does not replace, merge, or migrate an existing copy from the comparison.
When changing a bundled starter’s blueprint or fixtures, bump its version and
record the change and any setup or compatibility implications in its notes.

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
npm run showcase -- --draft-dir ./drafts
```

The same option works when starting Studio on its own:

```sh
node src/cli.mjs studio --draft-dir ./drafts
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
pages, fields, and workflow rules. Each explanation links to its JSON.
**Use template** loads the starter with its sample records. **Download JSON**
gives you a portable blueprint that you can import later.

| Starter | Built-in experience |
| --- | --- |
| Purchase approvals | Northline's live spend overview, standard and escalated review, and a purchase register. |
| Service desk | Assign, hand off, resolve, and reopen fictional support tickets. Filter late work and see due dates, owners, and recent activity in the register. |
| Asset register | A searchable, filterable equipment catalog with a responsive detail pane and typed location relationships. |
| Team resource hub | An editorial onboarding and reference site with multiple pages and no workflow requirement. |
| Church Ministry Hub | A service schedule, coordinator roster, coverage counts, and a phone-friendly volunteer assignment view. |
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


### Let authors select and review a model

For a managed connection, provide `modelConnection` instead of the older
one-step `propose` callback. The CLI remains offline by default.

```js
import { createStudioServer } from './src/studio.mjs';
import { checkModel, proposeWithModel } from './your-host-adapter.mjs';

createStudioServer({
  modelConnection: {
    label: 'My approved model service',
    models: ['approved-model-a', 'approved-model-b'],
    test: ({ model, signal }) => checkModel(model, { signal }),
    propose: (request, { model, signal }) => proposeWithModel(request, { model, signal })
  }
}).listen(3002, '127.0.0.1');
```

The host sets the display label and allowlist. Keep service destinations and
credentials in the host adapter, not in labels, models, browser-entered URLs,
or JSON blueprints. Implement the test as a minimal provider check and return
`true` only when that model is available. Pass the supplied abort signal to
both the provider check and proposal call. This is still a local, single-user
Studio, not a hosted sign-in or credential manager.

In **Connect model**, select a host-approved model. Connecting or reconnecting
does not itself make a provider call. **Test connection** runs the separate
host check with the selected model name and abort signal, without sending a
prompt, draft, catalog, or records. Studio shows a generic failure without
echoing provider diagnostics.

When preparing a draft, the author sees the provider and selected model,
then the exact authoring JSON passed to the adapter. The host adapter may
add provider-specific transport fields, as before. Nothing is sent until
the author approves that request. The prepared request is create-only:
it contains the prompt, installed capability catalog, and response contract,
but no existing draft or preview records. Use the separate
[AI handoff and remix flow](authoring.md#bring-your-own-ai-chat-from-studio) to review edits to an existing
blueprint. Approval expires after ten minutes and cannot be replayed.
Changing the open draft or model invalidates an outstanding review.

**Revoke Studio connection** invalidates pending reviews and aborts attempts
from this workspace. It neither rotates the host's API key nor retracts a
request already received by a provider. Existing blueprints and previews
continue to work offline. The connection setting lives in memory for this
Studio process and is not saved in a blueprint, draft, or export.

Verified December 7, 2026 using a fictional adapter and Chromium 131 at
1280 × 720 and 390 × 844: selection, explicit test, comparison of the visible
JSON to the adapter input, keyboard confirmation, revocation, and a runnable
offline preview. This verifies the controls and data contract, not any live
provider.

### Use a built-in hosted or local adapter

From a checked-out repository, put this host-only setup in a file beside
`package.json`. Configure the model ID and, for OpenAI, a restricted API key
outside the repository. Studio takes one provider per process; restart it to
change provider or credentials.

```js
import { createStudioServer, createOpenAIModelConnection, createOllamaModelConnection } from './src/index.mjs';

const { SINTHETO_MODEL, SINTHETO_PROVIDER, OPENAI_API_KEY } = process.env;
if (!['ollama', 'openai'].includes(SINTHETO_PROVIDER)) throw new Error('Set SINTHETO_PROVIDER to ollama or openai.');
const options = { models: [SINTHETO_MODEL], timeoutMs: 60_000 };
const modelConnection = SINTHETO_PROVIDER === 'ollama'
  ? createOllamaModelConnection(options)
  : createOpenAIModelConnection({ ...options, apiKey: OPENAI_API_KEY });

createStudioServer({ modelConnection, modelTimeoutMs: 60_000 }).listen(3002, '127.0.0.1');
```

Open `http://127.0.0.1:3002/__sintheto/studio`, choose **Connect model**,
and run **Test connection** before preparing a fictional draft.

| Provider | Connection test | Approved draft |
| --- | --- | --- |
| OpenAI | [Retrieve the selected model](https://developers.openai.com/api/reference/resources/models/methods/retrieve). There is no request body. | [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) at `https://api.openai.com`, in JSON mode with `store: false` and no tools. Choose a model that supports these options. |
| Ollama | [List installed models](https://docs.ollama.com/api/tags) and look for the exact selected ID, including its tag if present. There is no request body. | [Chat API](https://docs.ollama.com/api/chat) in JSON mode with no tools. The default origin is `http://127.0.0.1:11434`; the optional `origin` is restricted to bare numeric loopback HTTP(S) origins. No API key is sent. |

A test proves metadata access, not that the model can draft a valid app.
Both adapters use fixed routes, reject redirects, cap outgoing JSON and
decoded response bodies at 512 KiB, and cap returned draft text at 132 KiB.
Timeout or revocation stops Studio from waiting for the response. Neither
adapter retries or displays the provider's raw error body. Studio still
validates the returned JSON before it opens any draft.

For a local-only setup, use a trusted Ollama process with a downloaded local
model and [disable Ollama cloud features](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features).
Loopback constrains where Studio connects, not what a local server or a proxy
does with the request. Keep loopback outside any host proxy. For hosted use,
`store: false` opts out of retrieving stored Responses and is not a
zero-retention guarantee. Review your provider's data controls before using
anything other than fictional goals.

The automated checks use an intercepted OpenAI request and a fictional Ollama
HTTP server. Live accounts and local model inference have not been tested.
