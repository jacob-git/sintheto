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
