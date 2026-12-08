# Author onboarding: from gallery to runnable app

This guide walks a new author through building, customizing, mapping, and fixing an app blueprint without writing per-app source code.

## 1. Start Studio from the gallery

Install Sintheto (`npm install @pallattu/sintheto`) or run Studio directly with Node.js 22+:

```sh
npx @pallattu/sintheto showcase
```

Open the printed local URL (or `http://127.0.0.1:3000/__sintheto/studio` directly via `npx sintheto studio`).

1. Browse **Featured flagship walkthroughs** or **More operational and reference starters** in the gallery.
2. Select **Preview starter** to inspect its read-only desktop and phone preview and delivery contract without creating a draft.
3. Choose **Use starter with sample data** (or **Start blank (your own data)**) to open a working copy in Studio.

## 2. Edit pages, rules, and external data mappings

- **Visual structure editor**: select **Edit structure** (`/__sintheto/studio/structure`) to edit pages, entity fields, forms, workflow states, escalation rules, or decisions, then open **Preview app** to verify your changes against isolated preview data.
- **Map external records (when needed)**: select **Data mapping** (`/__sintheto/studio/mapping`) to inspect declared connector source fields alongside destination entity fields, test type conversions and duplicate policies against sample JSON records, and reconcile rejected or duplicate rows before publishing.
- **Export your blueprint**: choose **Export blueprint** to download a single portable JSON file containing zero sample records, credentials, or generated source code.

## 3. Run or validate your exported blueprint

Validate the exported JSON locally before committing it or handing it to an operator:

```sh
npx sintheto validate ./draft-apps
npx sintheto preview ./draft-apps/my-app.json
```

## 4. Diagnose and fix a common validation failure

**Symptom:** Importing a JSON blueprint into Studio (or running `validate`) fails with a structural or link error, for example `unknown key` or `must refer to an entity in this app`.

1. Open the **Review pending import** link shown on the Studio alert banner (`/__sintheto/studio/repair`).
2. Read the exact failing blueprint path and suggested fix (such as restoring a missing title, replacing an unavailable capability block, or updating a broken page/entity target ID).
3. Apply the repair directly on the form and confirm Studio activates the validated blueprint without losing your surrounding pages.
4. For more authoring options (offline prompts, optional Bring-Your-Own-Model setup, portable AI handoffs, and the zero-key [MCP server for VS Code & editors](mcp.md)), see the [Studio guide](studio.md) and [app definition reference](app-definition-v1.md).
