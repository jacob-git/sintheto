# Data value semantics in v1

## Missing and supplied values

An absent or whitespace-only entity form field and an empty CSV cell are
the same. At write time, use the declared default when one exists. With no
default, reject a required field and omit an optional field from the stored
values. A missing CSV column follows the same rule. A supplied zero or
false is a value, not a request for a default. An optional field without a
default can be cleared by submitting it blank. A blank field with a default
restores that default instead. Changing a definition's default does not
rewrite existing records.

Workflow intake fields do not have defaults in v1. Blank optional values
are absent, and an absent number does not satisfy a numeric rule, including
equality with zero. A reference uses an active target record's ID, not its
display label.

## Decimal input and display

Entity forms, CSV imports, workflow intake and Studio rule thresholds use
the same decimal grammar. Examples include `0`, `-.5`, `12.75` and `1e3`.
The parser rejects hexadecimal, locale-dependent separators and nonfinite
results. A negative zero is stored as zero, matching JSON and CSV.

A v1 number is a JavaScript binary floating-point value, not an exact
currency amount. Do not use it for decimal financial arithmetic. If a
definition uses integer minor units (for example, cents), the unit is a
convention the app must make explicit and the arithmetic must stay in
the safe integer range. The generic number field does not enforce either
constraint. Localized display is for people; a display-rounded number is
not the value to use in a rule or re-import.

## Exact money

Declare an entity field such as:

```json
{ "id": "price", "label": "Price", "type": "money", "currency": "USD", "scale": 2, "default": "0.00" }
```

The currency is a three-letter uppercase code chosen by the app author.
Scale is explicit, from 0 to 4. Forms accept plain decimal amounts with
up to 18 whole digits and no more than the declared number of decimal
places. They pad a shorter fraction, normalize negative zero, and reject
extra precision rather than rounding. Defaults and JSON records use
strings with exactly the declared scale, so `19.99` is stored as
`"19.99"` rather than a binary floating-point number.

Declare `"moneyTotals": ["price"]` on an entity list that displays that
column. It adds all matching active rows, not just the displayed page,
using integer minor units. Each column has its own currency and scale.
Totals skip missing amounts without treating them as zero, and show an
unavailable total if a stored amount is invalid. Money columns can be
sorted numerically. Currency conversion, tax calculation, and a general
formula editor are not provided by this field type.

Money CSV cells carry the currency, for example `USD 19.99`. Import
rejects a missing or different code rather than silently exchanging or
relabeling an amount. CSV does not replace a full snapshot. Managed
release preflight rejects retyping or changing the currency or scale of
a populated money field. Use a new field and an explicit migration plan
rather than reinterpreting existing amounts.

## Dates, times and deadlines

An entity date is a Gregorian calendar label written `YYYY-MM-DD` (years
1000 through 9999), not an instant. Impossible dates are rejected.
Entity time is `HH:mm` in 24-hour notation, with no implied offset or time
zone. Forms, stored values and CSV keep those literal representations. A
local date and time are not enough to resolve a real instant through a
daylight-saving transition.

Workflow deadlines resolve to a UTC instant at submission. They can use
elapsed hours or the next specified calendar day and clock time in a
named zone, such as 5 p.m. tomorrow in America/Chicago. The calendar date
is taken in that zone, not from the server or browser. A skipped time is
rejected; a repeated time is rejected unless the definition chooses its
earlier or later occurrence. Once recorded, the deadline does not change
when the definition or host zone rules change. Escalation still measures
elapsed hours after the stored instant. See the
[deadline definition](app-definition-v1.md#workflow-deadlines).

## Calculated numbers

A calculated number is derived when a record is shown, not saved separately.
It supports two stored number operands on the same record and one basic
arithmetic operation. There are no literal expressions, calls, chains,
cross-record references, defaults, or unique keys for calculated fields.
HTTP forms and CSV imports cannot supply the result. Portable CSV exports
omit it, so a round trip recomputes the result from the stored inputs.
Changing a formula changes the view of existing records without rewriting
them. Use a new field ID when changing a stored field into a calculation.

Zero (including normalized negative zero) is a value. Missing fields,
invalid operands, division by zero and nonfinite results remain blank.
A list total sums only the available results across the filtered active
records and reports how many matched when some results are blank. It shows
no calculated values when none are available, and an unavailable total if
the sum overflows. Ordinary numbers and these totals use binary
floating-point with no decimal rounding during calculation. Use the exact
money field for persisted currency amounts and exact totals; these numeric
formulas do not accept money operands.

## Not covered in v1

One-time workflow deadlines do not provide recurrence, business-day
calendars, or time zones on entity fields. The calculation contract does
not provide financial formulas, aggregation across entities, or a general
expression language.
