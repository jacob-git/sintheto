# Sintheto

**The blueprint is the app.** One runtime, many apps, no generated source code per app.

Sintheto runs internal tools and workflows from JSON blueprints. Run the CLI
on your infrastructure or embed the runtime in a Node.js project. Keep
blueprints in your repository and store records separately.

Live Showcase and Studio Demo: https://jacob-git.github.io/sintheto/

## Get started

You'll need Node.js 22 or newer. The runtime has no third-party dependencies.

Clone the repository and run the built-in showcase and Studio locally:

```sh
git clone https://github.com/jacob-git/sintheto.git
cd sintheto
npm run showcase
```

Once `@pallattu/sintheto` is installed as a package, you can also run it directly with `npm install @pallattu/sintheto` and `npx @pallattu/sintheto showcase`.

- [Run it yourself](docs/self-hosting.md#serve-many-blueprints-with-one-command) uses `node src/cli.mjs` (or `npx sintheto`) to validate and serve a folder of blueprints.
- [Embed in Node.js](docs/self-hosting.md#embed-once-in-an-existing-node-host) starts the same runtime from your own project.

## Try the showcase and Studio

To start the built-in demos and visual Studio editor locally:

```sh
npm run showcase
```

(Or `npx @pallattu/sintheto showcase` when installed as an npm package.)

Open **http://127.0.0.1:3000/**. The workspace homepage explains how Sintheto uses definitions and lists the installed apps:

- **Sintheto Field Guide** (`/website`): a content site defined entirely in JSON.
- **Equipment Requests** (`/requests`): submit a request, then approve or decline it.
- **Equipment Review** (`/review`): navigate from a review list to an individual record.
- **Community Directory** (`/directory`): search, filter, sort, page through, and edit typed records. The Focus page uses a table and detail pane on wide screens, and cards with a dedicated detail view on phones.
- **Device Onboarding** (`/onboarding`): confirm approval, restart during the timer, then see one durable local receipt.
- **Expense Approval** (`/expenses`): validate an amount and route higher expenses to a separate review state.
- **Equipment Inventory** (`/inventory`): define typed equipment records and link requests to them.
- **Volunteer Signups** (`/volunteers`): join the waitlist, confirm a signup, and check the volunteer in.

Workflows keep separate records in `./.sintheto` across restarts.

To serve any directory of `.json` blueprints directly, run `npx sintheto serve ./blueprints --port 3000`.
Use `--data-dir` to put local records elsewhere.

## Validate and manage blueprints

Run `npx sintheto validate ./blueprints` to check definitions without starting the server. The command exits nonzero if a definition is invalid or the directory contains no JSON apps.

For installation, embedding in an existing Node host, or serving multiple apps from one managed release, follow the [self-hosting guide](docs/self-hosting.md). See the [contributor guide](CONTRIBUTING.md) and [release readiness checklist](docs/release-readiness.md).

## Optional Pallattu table pilot

The default runtime remains dependency-free. In a project using optional table enhancement, install the verified first-party table package (`0.4.0` or `0.5.0`) alongside `@pallattu/sintheto`:

```sh
npm install --no-save --no-audit --no-fund @pallattu/table@0.5.0
npx sintheto validate ./blueprints --pallattu-table
npx sintheto serve ./blueprints --pallattu-table
```

Open `/requests-table` and submit a request. The `table` block binds the workflow's saved records, enhances a server-rendered fallback with Pallattu Table, and loads its modules locally. It is disabled unless the host sets the flag. See [the example definition](examples/pallattu-table/apps/requests.json) and [the table contract](docs/app-definition-v1.md#optional-pallattu-table).

## Optional Pallattu charts and dashboards

Install the first-party visualization packages (`0.4.0` or `0.5.0`) needed for the block:

```sh
npm install --no-save --no-audit --no-fund @pallattu/charts@0.5.0 @pallattu/deck@0.5.0
npx sintheto serve ./blueprints --pallattu-charts
npx sintheto serve ./blueprints --pallattu-deck
```

The [chart example](examples/pallattu-charts/apps/status.json) and [dashboard example](examples/pallattu-deck/apps/overview.json) use only per-status workflow counts. Add a record and the counts update on the next page load. Browser modules and styles are served locally. The dashboard is view-only. Both keep server-rendered data tables visible as a fallback. See the [adapter contract](docs/app-definition-v1.md#optional-pallattu-chart-and-dashboard) and [compatibility matrix](docs/compatibility.md).

## Optional Pallattu forms pack

To progressively enhance entity forms in the browser with client-side validation, localized currency formatting, and accessible error summaries while keeping Sintheto's HTML fallback and server-side POST validation:

```sh
npm install --no-save --no-audit --no-fund @pallattu/forms@1.4.0
npx sintheto serve ./blueprints --pallattu-forms
```

See [the form example definition](examples/pallattu-forms/apps/inventory-form.json) and [compatibility matrix](docs/compatibility.md).

## Optional mock connector pack

Run `npx sintheto serve ./blueprints --mock-catalog` to try two catalogs built from one versioned, permissioned connector using built-in fixture data and no external service.

## Add another app without touching the runtime

Save this as `apps/neighborhood.json` while the server is still running, then refresh:

```json
{
  "version": 1,
  "id": "neighborhood",
  "title": "Neighborhood Guide",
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

See the [version 1 definition contract](docs/app-definition-v1.md) and [editor schema](docs/app-v1.schema.json) for accepted fields.

## Runtime capabilities

The host registers executable capabilities in code. A JSON definition can only name an already registered block. The built-in `text` and `workflow` blocks use the same [registry](src/registry.mjs) as extensions; each provides validation and rendering, and only action-capable blocks receive POST dispatch. See the [extension test](test/registry.test.mjs) for a complete example.

## Verification (developing from source)

```sh
npm test
```

From a repository checkout, `npm start` serves the bundled examples and `npm test` runs the full suite: CLI checks, live definition reloads, record persistence across restart, extension registration, and browser verification.

## Back up or migrate local data

See [offline storage operations](docs/storage.md) for checksummed backups, restores into a new directory, and explicit workflow-state migrations.

## Scope

The quickstart runs a single process bound to loopback. Protected workflows
use a verified identity supplied by the host. For team access, use the
[host sign-in guide](docs/host-sessions.md). Keep app and workflow IDs stable
and use an [offline migration](docs/storage.md) for supported state renames.
See the [backlog](BACKLOG.md) for upcoming work.

### Design-system themes

Run the same app definitions with `--theme midnight` or a host theme file such as
`--theme-file examples/midnight-theme.json`. Theme tokens can restyle individual
registered capabilities without changing the app JSON or workflow. See [themes](docs/themes.md).

### Installed capability catalog

Use `npx sintheto catalog` to export the runtime's supported blocks,
examples, and JSON Schema for humans and AI. Add the same pack flags used by
`serve` and `validate`. See [the installed catalog](docs/catalog.md).

### Draft an app from intent

Try `npx sintheto draft 'Create an approval tracker called "Equipment Requests"'`
to get a JSON blueprint without generating app code. For the offline supported
phrases and the optional external AI handoff, see [authoring](docs/authoring.md).

Preview a draft with `npx sintheto preview ./draft-apps/equipment.json`. The
[review page](docs/preview.md) offers desktop and phone widths, a before/after
comparison, and a simulated workflow separate from live records.

### Browser-based Studio

Run `npx @pallattu/sintheto showcase`, open the printed local link, and select **Open Studio**.
Create, edit, preview, import, and export apps in the browser. To start just
Studio, run `npx sintheto studio`.
See [Studio](docs/studio.md) for the supported prompt shapes and limits.

### Showcase demos

Select **Explore demos** on the showcase homepage to find four
workspaces with resettable sample data and browsable blueprints.

- [Northline Spend Desk](docs/showcase.md): route a purchase by amount and track the decision in the register.
- [Hospital Facilities Desk](docs/hospital-facilities.md): report an equipment fault and watch the same work order update the availability board.
- **Service Desk**: find overdue tickets, assign work to a coordinator, and record the resolution.
- **Customer Onboarding**: assign an implementation lead, clear a launch blocker, and record the handoff to Customer Success.

Each app runs from a single JSON blueprint, shared components, and the same runtime.
Small capability examples are available in `apps/` and `examples/` for developers who want to try individual blocks.

Studio includes working starters for purchase approvals, service desk, customer onboarding,
asset register, team resources, church ministry scheduling, hospital facilities, and admin operations. Change the layout independently of the
app's data and workflow. See the [starter gallery](docs/studio.md#starter-gallery-and-app-layouts).

## Documentation and onboarding

- **Author onboarding**: [Author quickstart](docs/getting-started-author.md), [Studio guide](docs/studio.md), [MCP server for VS Code & editors](docs/mcp.md), [app definition v1](docs/app-definition-v1.md), [modular JSON blueprints](docs/modular-blueprints.md), [work surfaces](docs/work-surfaces.md), and [themes](docs/themes.md).
- **Operator onboarding**: [Operator quickstart](docs/getting-started-operator.md), [self-hosting](docs/self-hosting.md), [production container starter kit](examples/self-hosting/README.md), [publish and rollback](docs/releases.md), [runtime versioning & upgrades](docs/runtime-versioning.md), [storage & coordinated workers](docs/storage.md), and [host sessions](docs/host-sessions.md).
- **Integrations & packs**: [Connectors, connections, mapping, delivery & sync](docs/connectors.md), [webhook ERP connector example](examples/webhook-connector/README.md), and [supported compatibility matrix](docs/compatibility.md).
- **Operations & governance**: [Changelog](CHANGELOG.md), [workspace administration](docs/workspace-admin.md), [operations runbook](docs/operations-runbook.md), [operational limits](docs/operational-limits.md), [data & security policy](docs/data-security-policy.md), and [support & issue reporting](docs/support.md).
- **Pilot & launch readiness**: [Pilot charter](docs/pilot-charter.md), [flagship integration spec](docs/pilot-integration-spec.md), [device & accessibility matrix](docs/device-accessibility-matrix.md), and [launch readiness scorecard](docs/launch-readiness-scorecard.md).

## License

Sintheto is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution notices and [CITATION.cff](CITATION.cff) if you would like to cite this project.
