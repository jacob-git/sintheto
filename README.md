# Sintheto

**The blueprint is the app.** One runtime, many apps, no generated source code per app.

This local proof of concept interprets JSON definitions directly. A definition can combine content blocks with a reusable workflow that collects records and runs declared state transitions.

## Run it

Requires Node.js 22+. No third-party packages are needed.

```sh
npm start
```

Open **http://127.0.0.1:3000/**. The index lists the two examples:

- **Sintheto Field Guide** (/website): a content site defined entirely in JSON.
- **Equipment Requests** (/requests): submit a request, then approve or decline it. Records persist in `./.sintheto` across restarts.

To try the CLI directly: `node src/cli.mjs serve ./apps --port 3000`. Use `--data-dir` to put local records elsewhere. The npm package is not published; `npm start` is the supported local entry point.

## Add a third app without touching the runtime

Save this as `apps/directory.json` while the server is still running, then refresh:

```json
{
  "version": 1,
  "id": "directory",
  "title": "Community Directory",
  "blocks": [
    {
      "type": "text",
      "heading": "Welcome",
      "body": "This is a new app. No JavaScript was added or generated."
    }
  ]
}
```

The index reads the folder at request time, so there is no rebuild or restart. For definitions from the earlier prototype, convert YAML to JSON and retain the same app and workflow IDs to keep local records. YAML files are no longer loaded. You can add a `workflow` block to the same app; see [requests.json](apps/requests.json) for the format. Unknown block types and invalid state transitions in definitions are rejected. An invalid file does not hide other valid apps.

## Verification

```sh
npm test
```

The tests start the actual CLI, add a third definition during execution, submit and transition a record, confirm persistence after restart, and check that an invalid definition is skipped.

## Scope

This is a local, single-process demo, not a hosted platform. It binds to the loopback interface and has no user accounts, authentication, permissions by role, or tenant isolation. Do not expose it to a network or use real sensitive records. Keep app and workflow IDs stable; definitions can change live, but existing records are not migrated when a state or ID is removed. The next milestone is to separate the capability registry from the built-in blocks and prove a third app can reuse existing behavior in a different combination. AI authoring comes after the app contract is proven.
