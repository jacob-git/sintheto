# Supported connector and pack compatibility

Sintheto hosts declare capabilities and external connectors explicitly in code before validating or running JSON blueprints. Use [compatibility.mjs](../src/compatibility.mjs) (`compatibilityMatrix` and `diagnoseCompatibility`) to verify installed packs, versions, capabilities, and connector operations on startup or release check.

## Supported combinations

| Pack / Component | Supported versions | Capabilities | Operations / Permissions | Configuration | Data access & isolation | Upgrade & fallback behavior |
| --- | --- | --- | --- | --- | --- | --- |
| Runtime core (`@pallattu/sintheto`) | `0.0.1` (`version: 1` blueprints, `v1` connectors) | Built-in pages, entities, workflows, overview | Declared per pack | Node >= 22, zero third-party runtime deps | Host grants connectors per app via `connectorGrants` | Server-rendered HTML and durable workflow storage always active |
| `mock-catalog` | `1.0.0` | `connector-table` | `demo-catalog.list` (`fixtures:read`) | `registry.installPack(mockCatalogPack, ['fixtures:read'])` or `installCatalogRehearsal(registry)` | Read-only fixture rows; no external network or secrets | Additive 1.x changes preserve block links; fallback prints `"Catalog data is unavailable. Refresh to try again."` |
| `@pallattu/table` | `0.4.0`, `0.5.0` | `table` | Client module (`index.es.js`), no host connector perms | `registerPallattuTable(registry)` | Receives projected workflow keys (`id`, `text`, `state`); editing/export disabled | `0.4.0 -> 0.5.0` preserves `PallattuTable(mount, config)`; fallback HTML table in `[data-table-fallback]` remains visible |
| `@pallattu/charts` | `0.4.0`, `0.5.0` | `chart` | Client module (`index.es.js`), no host connector perms | `registerPallattuChart(registry)` | Receives aggregated `{ state, count }` rows only; no individual records | `0.4.0 -> 0.5.0` preserves `PallattuChart(mount, config)` (`bar`/`line`/`pie`); fallback HTML table rendered by `countsTable()` |
| `@pallattu/deck` | `0.4.0`, `0.5.0` | `dashboard` | Client UMD bundles (`data`, `layout`, `charts`, `table`, `deck`) + `pallattu-deck.css` | `registerPallattuDeck(registry)` with exact matching `@pallattu/*` version | Receives aggregated datasets in view-only mode (`showToolbar: false`, `allowEdit/Export/Share: false`) | All five `@pallattu/*` packages must share one exact version; fallback HTML tables render beneath `[data-deck-mount]` |
| `@pallattu/forms` | `1.4.0` | `pallattu-form` | Client module (`index.es.js`), no host connector perms | `registerPallattuForms(registry)` | Receives declared entity fields and non-archived reference labels; submits through standard POST actions with server validation | `PallattuForm` enhances `[data-form-mount]`; fallback HTML form in `[data-form-fallback]` stays usable without client scripts |

## Diagnosing missing or mismatched dependencies

```js
import { createBuiltinRegistry, diagnoseCompatibility } from '@pallattu/sintheto';

const report = diagnoseCompatibility({
  registry,
  requirements: {
    packs: [{ id: '@pallattu/table', version: '0.5.0' }],
    capabilities: [{ type: 'table', version: '0.5.0' }],
    connectors: [{ name: 'demo-catalog', operations: ['list'] }]
  }
});
// report.ok === false -> report.issues lists missing-pack, version-mismatch, missing-capability, missing-connector, or missing-operation with fallback advice.
```

## Browser and contract verification

- Contract checks in [test/compatibility.test.mjs](../test/compatibility.test.mjs) verify `diagnoseCompatibility` across exact combinations, missing packs, mismatched versions, and unavailable connector operations, and serve the genuine `@pallattu/table`, `@pallattu/charts`, `@pallattu/deck`, `@pallattu/data`, and `@pallattu/layout` `0.5.0` distribution bundles when present locally.
- Form pack tests in [test/forms.test.mjs](../test/forms.test.mjs) verify `pallattu-form` schema generation, local script delivery under strict CSP, fallback HTML persistence, and integration with `@pallattu/forms@1.4.0`.
- Chromium verification against a local server running the real `0.5.0` Pallattu packages confirmed zero console or uncaught page errors across `/requests-table`, `/status-chart`, and `/operations-overview`: `@pallattu/table` enhanced `[data-table-mount]` and hid `[data-table-fallback]`, `@pallattu/charts` rendered a vector `<svg>` chart in `[data-chart-mount]`, and `@pallattu/deck` rendered both chart and status-table widgets in strict view-only mode inside `[data-deck-mount]` with no edit, export, or share toolbar controls.
