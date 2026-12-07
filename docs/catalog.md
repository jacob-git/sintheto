# Installed capability catalog

Export the vocabulary on the runtime that will run the app, not a list of
everything Sintheto could theoretically support:

```sh
node src/cli.mjs catalog --mock-catalog > sintheto-catalog.json
node src/cli.mjs validate ./draft-apps --mock-catalog
```

A running local server also returns its own catalog at
`GET /__sintheto/catalog`. Use the exact same pack flags for export, validation,
and serving. Disabled capabilities, connector functions, assets, and app data
are not exported.

- `capabilities` lists installed types, schema references, provider versions,
  support for actions and nesting, and examples where provided. Examples are
  blocks, not complete apps. References to an entity, route, workflow, or
  selection require the corresponding declarations in the blueprint.
- `schema` is JSON Schema for the app shape, with its block choices scoped to
  the runtime's registry. The real validator checks cross-references and
  rules beyond that schema.
- `connectors` declares enabled operation names, input types and choices,
  output fields, and permissions. `limits` lists general validation limits.

An embedded host can set `catalog: { summary, schema, example, provider,
version }` when registering a capability. Metadata is descriptive; it does not
change the validator or grant permissions. A registered capability without
a schema is marked `runtime-only`; an authoring tool should not invent fields
for it. An embedded host can call `validate(app, registry)` with the same registry
it gives `createAppServer` for the authoritative validation result.

See [supported connector and pack compatibility](compatibility.md) for supported pack versions, permissions, upgrade rules, fallbacks, and diagnostic checks (`diagnoseCompatibility`).
