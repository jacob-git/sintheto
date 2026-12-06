# Author app drafts from intent

Sintheto drafts application **definitions**, not application source code.
There are two ways to use authoring. Neither writes a file or publishes a
definition by itself.

## Offline quick start

The built-in drafter is intentionally narrow and does not use a model or
network. It supports a content page, a submit/approve/decline workflow, and
renaming an existing app.

```sh
mkdir -p ./draft-apps
node src/cli.mjs draft 'Create an approval tracker called "Equipment Requests" for "Equipment needed"' > ./draft-apps/equipment.json
node src/cli.mjs preview ./draft-apps/equipment.json
```

Open the local [review link](preview.md) printed by the command. The preview simulates the workflow in memory and does not publish it. Do not enter real sensitive records. You can also try
`Create a website called "Club" with "Practice is on Saturday."` or run
`draft 'Rename this app to "Equipment Desk"' --base ./draft-apps/equipment.json`.
Never redirect an edit directly to its own input file: the shell would
truncate it before the command starts.

## Use an AI author

Run `author-request '<goal>'`, with the same pack flags that the target runtime
uses. For edits add `--base existing.json`. The command emits a request including
the goal, the installed catalog, an optional existing blueprint, and the JSON
response contract. Give that request to an approved model and save its JSON
response. Then run `author-apply response.json` with the same pack flags and
base file, if any. Successful output is the entire validated draft, ready to
review. An unsupported request exits with code 2 and prints the reason to
standard error, not a partial app.

An embedded host can call `authorBlueprint({ goal, existing, registry, propose })`.
The host's `propose(request)` supplies the configured model and returns a JSON
object or JSON string. Sintheto does not include a model connection, send data
to any provider by default, or evaluate model output as code. A host should
only submit requests and existing blueprints that it is authorized to share.

The runtime validator rejects unknown blocks, invalid references, and unsupported
configuration. Edits also require the matching base fingerprint and preserve
existing app, route, entity, action and workflow state identifiers. These checks
are not migrations or approvals; review changes before deploying, particularly
new or modified workflow actions.

For repeatable synthetic jobs, request data, and the live-provider gate, see [Authoring evaluation](authoring-evaluation.md).
