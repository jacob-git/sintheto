# Data semantics across the app model

Sintheto enforces one deterministic set of rules across forms, stored records, overview metrics, calculated fields, and CSV imports and exports so numbers, money, schedules, defaults, and missing values stay consistent everywhere an app renders.

## Currency precision and totals

- Entity `number` fields and workflow `numberFields` can declare `"currency": "USD" | "EUR" | "GBP"`.
- Currency inputs and CSV imports enforce the currency's two-decimal scale (`0.01`) and reject inputs with extra fractional digits (for example `12.345`) with a field error instead of silently dropping cents.
- Arithmetic across currency totals (`operations-overview` metrics and numeric `computed` fields) converts values to integer minor units (`roundDecimal` half-away-from-zero to 2 places) before summing or subtracting, eliminating binary floating-point drift (so `0.10 + 0.20` totals `0.30`).

## Local schedules and time zones

- Calendar `date` fields store timezone-free ISO dates (`YYYY-MM-DD`, years `1000` to `9999`) validated against real calendar months and leap years (for example `2024-02-29` is valid while `2026-02-29` and `1900-02-29` are rejected), and display without shifting days across time zones.
- Local `time` fields store 24-hour wall-clock times (`HH:mm`, `00:00` to `23:59`, no timezone).
- Workflow timestamps, record histories, and deadlines always persist in UTC epoch/ISO form. An app can set optional top-level `"timeZone"` (any valid IANA time zone such as `"America/Chicago"`) so rendered timestamps and deadlines format in the organization's local zone with an explicit zone label across winter and summer DST transitions.

## Defaults and missing values

- Declared `default` values apply on creation and CSV import when a form submission omits the field, or when an existing optional/defaulted field is blank on creation.
- Missing optional fields are omitted from stored `record.values` (never coerced to `0`, `false`, or empty strings).
- Aggregations (`operations-overview` metrics) skip missing values cleanly, while numeric calculated fields return missing (`undefined`) whenever any required input operand is missing or division by zero occurs.

## Declarative calculated fields

Each entity can declare up to 12 read-only `computed` fields (`id`, `label`, `op`, `fields`, optional `currency`, `precision`, `separator`):

- `add`, `subtract`, `multiply`, `divide`: combine declared `number` fields (`subtract` and `divide` take 2 inputs; division by zero produces a blank missing result) with deterministic half-away-from-zero rounding.
- `concat`: joins non-empty scalar fields using `separator` (default `' · '`), skipping missing parts cleanly.

Computed fields are derived at render, sort, overview aggregation, and `?includeComputed=1` CSV export time. They are never stored in `row.values`, never shown as editable form inputs, and rejected if supplied in CSV imports.
