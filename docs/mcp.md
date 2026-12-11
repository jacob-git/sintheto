# Sintheto MCP server (`sintheto mcp`)

Use Sintheto's built-in Model Context Protocol (MCP) server to build, validate, diff, rehearse, preview, and save v1 JSON blueprints directly from VS Code Copilot Chat, Cursor, Claude Code, or other MCP-compatible assistants using your existing editor subscription with zero separate API keys.

## Quick setup in VS Code (Copilot Chat)

Add `.vscode/mcp.json` to your project so VS Code starts Sintheto's MCP server over standard input and output.

If you installed a trusted Sintheto tarball or package into this workspace, point the editor at that local install. This does not fetch anything from npm:

```json
{
  "servers": {
    "sintheto": {
      "command": "node",
      "args": ["./node_modules/@pallattu/sintheto/src/cli.mjs", "mcp", "--apps-dir", "./apps"]
    }
  }
}
```

If you are developing inside a local Sintheto repository checkout:

```json
{
  "servers": {
    "sintheto": {
      "command": "node",
      "args": ["src/cli.mjs", "mcp", "--apps-dir", "./apps"]
    }
  }
}
```

This repository also ships `.vscode/mcp.json` and `.vscode/settings.json` so VS Code enables Copilot Chat MCP tooling and `docs/app-v1.schema.json` schema validation/autocomplete for `apps/*.json` and `examples/templates/*.json` automatically.

Omit `--apps-dir ./apps` if you want strictly read-only blueprint exploration, validation, workflow rehearsal, and temporary loopback previews without saving files to disk.

### Other MCP clients (Claude Code, Cursor, Claude Desktop)

Register the same stdio command with your client's MCP configuration:

```sh
node src/cli.mjs mcp --apps-dir ./apps
```

Optional pack flags (`--mock-catalog`, `--pallattu-table`, `--pallattu-charts`, `--pallattu-deck`, `--pallattu-forms`) can be appended so the MCP catalog and validator recognize installed optional packs.

## Tools

| Tool | Read-only | Purpose |
| --- | --- | --- |
| `sintheto_get_catalog` | Yes | Return installed capabilities, field contracts, connectors, themes, and the v1 schema. |
| `sintheto_list_starters` | Yes | List built-in starter blueprints, audiences, jobs, capabilities, and fixture presets. |
| `sintheto_get_starter` | Yes | Fetch a starter blueprint's manifest, validated JSON definition, fingerprint, and optional sample/blank fixtures. |
| `sintheto_validate_blueprint` | Yes | Validate a candidate blueprint against the active catalog and optionally check edit compatibility and diff against a baseline. |
| `sintheto_diff_blueprint` | Yes | Validate two blueprints and report structural changes plus whether a data migration is required. |
| `sintheto_rehearse_workflow` | Yes | Run isolated workflow intake rule tests using auto-planned threshold boundary cases or explicit numeric test cases. |
| `sintheto_preview_blueprint` | No | Start or hot-update an isolated loopback (`127.0.0.1`) preview server (`url` and `appUrl`), or stop it (`stop: true`). |
| `sintheto_list_workspace_apps` | Yes | List validated single-file and folder-per-app blueprints currently stored in `--apps-dir`. |
| `sintheto_get_workspace_app` | Yes | Inspect summary, layout (`file` or `folder`), fingerprint, and optional full definition for an app in `--apps-dir`. |
| `sintheto_get_blueprint_slice` | Yes | Read one slice (`meta`, `page`, `entity`, `workflow`, or `translations`) without fetching the full JSON. |
| `sintheto_update_blueprint_slice` | No | Update or remove a single slice by reviewed fingerprint, keeping folder-per-app files modular. |
| `sintheto_save_blueprint` | No | Create `<id>.json` inside `--apps-dir`, or replace that exact reviewed single-file revision using `expectedFingerprint`. |

## Resources and prompts

- **Resources (`resources/read`)**:
  - `sintheto://catalog`: Live capability catalog JSON from the active registry.
  - `sintheto://starters`: Declarative manifests for all shipped starters.
  - `sintheto://schema/app-v1`: JSON Schema for version 1 blueprints ([app-v1.schema.json](app-v1.schema.json)).
- **Prompts (`prompts/get`)**:
  - `create-sintheto-app` (`goal` required, `starter` optional)
  - `remix-sintheto-app` (`change` required, `starter` or `appId` optional)

## Safety boundaries

- **Read-only by default**: Without `--apps-dir`, `sintheto_save_blueprint` refuses to write to the filesystem.
- **No path traversal or symlink writes**: When `--apps-dir` is configured, targets must be regular `<app-id>.json` files or folder-per-app entries (`<app-id>/app.json`) inside the real directory; symbolic links and oversized structures (> 128 KiB core structure or > 512 KiB translations) are rejected, and writes use temporary files with atomic rename.
- **Create-only unless explicitly reviewed**: With no `expectedFingerprint`, save refuses an existing app ID. To replace, read the workspace JSON, validate and review the diff, and pass the fingerprint of that exact baseline. `sintheto_list_workspace_apps`, the validation summary, and the save response expose fingerprints. If another edit wins, reload and review the new diff. Never just refresh the fingerprint and replay a stale edit.
- **Migration guard on overwrite**: A schema or state change that requires migration needs both the reviewed fingerprint and explicit `allowMigration: true`. Saving a blueprint does not migrate any records. App and protected workflow access changes are not allowed through this tool.
- **Workspace ownership**: Use a host-controlled local directory. MCP saves use a per-app lock and recheck the file before replacement. Other editors do not share this lock, so stop direct editing during a reviewed replacement. If a crash leaves `.<app-id>.mcp-save.lock`, check that no MCP instance still owns it before removing it.
- **Editor data handling**: The MCP process opens only the local preview, but the editor or its model service may receive the blueprint context you give it. Use invented data for pilot exercises.
- **Loopback-only previews**: `sintheto_preview_blueprint` binds exclusively to `127.0.0.1` with in-memory preview storage and shuts down automatically when the MCP stdio stream closes.
