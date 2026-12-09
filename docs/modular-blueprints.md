# Modular JSON blueprints

Sintheto validates and runs every application as a deterministic version 1 blueprint object. When a single JSON file grows large with many pages, entities, or translations, you can organize the source files into a plain JSON folder layout without changing runtime behavior.

## Folder-per-app layout

Inside an apps directory, Sintheto loads both single-file `*.json` apps and subdirectories that contain `app.json`:

```text
apps/
  northline/
    app.json
    entities/
      suppliers.json
    pages/
      01-home.json
      02-requests.json
      03-register.json
    translations/
      es.json
      fr.json
  _shared/
    address-fields.json
```

How `loadApps` assembles a folder blueprint:

- `app.json`: top-level blueprint fields (`version`, `id`, `title`, optional `access`, `presentation`, `timeZone`).
- `entities/*.json`: loaded in lexicographic filename order and appended to `entities`.
- `pages/*.json`: loaded in lexicographic filename order and appended to `pages`. When filenames do not use leading numeric prefixes (such as `01-`), any page with `id: "home"` (or `home.json`) is placed first.
- `translations/<locale>.json`: loaded per locale and merged into `app.translations[locale]`. Duplicate locales across `app.json` and `translations/` are rejected.
- Any subdirectory without `app.json` (such as `_shared/`) is skipped during top-level app discovery, so shared fragments can live cleanly alongside app directories.

## Local JSON `$ref` includes

Plain JSON objects whose only key is `"$ref"` can point to a relative local `.json` file inside the apps workspace root:

```json
{
  "$ref": "../_shared/standard-fields.json"
}
```

Safety limits:

- Only relative `.json` paths inside the workspace root are permitted.
- Symbolic links, parent-directory escapes outside the root, absolute paths, and URL schemes are rejected.
- Cycles (`A -> B -> A`), recursion deeper than 8 levels, and more than 100 files per app are rejected.
- Managed releases (`sintheto publish`, `sintheto stage`) bundle the resolved definitions into immutable canonical snapshots in `releases.json`.

## Size budgets for multilingual apps

Core structure and translations use separate size caps so localized copy does not crowd out workflow logic:

- Core blueprint structure (`app` excluding valid `translations`): `128 KiB` maximum.
- Each translation locale dictionary: `128 KiB` maximum (`500` entries per locale).
- Combined translations map across all locales: `512 KiB` maximum.

## CLI helpers: `split` and `bundle`

Convert an existing single-file blueprint into a folder-per-app layout:

```sh
npx sintheto split ./apps/northline.json --output ./apps/northline
```

Compile a folder (and any local `$ref` includes) back into one canonical validated JSON file:

```sh
npx sintheto bundle ./apps/northline --output ./dist/northline.json
```

The Node.js API also exports `bundleBlueprint`, `splitBlueprint`, and `loadBlueprintSource` from `@pallattu/sintheto`.

## Slice-level editing in MCP and Studio

- **MCP (`sintheto mcp`)**: use `sintheto_get_workspace_app`, `sintheto_get_blueprint_slice`, and `sintheto_update_blueprint_slice` to inspect or update a single page, entity, metadata section, or locale dictionary by reviewed fingerprint without rewriting the whole app.
- **Studio**: use the **Translations** tab in Studio's structure editor (`/__sintheto/studio/structure?section=translations`) to add locales and edit translated strings cleanly.
