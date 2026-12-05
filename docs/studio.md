# Sintheto Studio

Start the local Studio once:

```sh
node src/cli.mjs studio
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

Studio is a local, single-draft workspace. It stays offline, uses the
constrained local drafter, and handles only built-in capabilities. Imported
blueprints are subject to the same validation as other preview drafts. Creating
or importing replaces the open draft; editing resets the simulated data.
Export before closing Studio or replacing a draft you want to keep. Export
does not include sample records or publish the app.

See [authoring](authoring.md) for the optional model handoff outside Studio
and [preview](preview.md) for the simulation boundaries.

Run the [prompt-to-preview benchmark](studio-benchmark.md) to measure the offline Studio path and reproduce the browser timing protocol.

## Starter gallery and app layouts

Choose **Start with a template** to load a validated blueprint:

| Starter | Built-in experience |
| --- | --- |
| Purchase approvals | Northline's live spend overview, standard and escalated review, and a purchase register. |
| Service desk | Internal request intake, a queue with assignment and resolution states, and a request register. |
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
