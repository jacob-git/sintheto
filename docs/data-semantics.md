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

## Dates, times and deadlines

An entity date is a Gregorian calendar label written `YYYY-MM-DD` (years
1000 through 9999), not an instant. Impossible dates are rejected.
Entity time is `HH:mm` in 24-hour notation, with no implied offset or time
zone. Forms, stored values and CSV keep those literal representations. A
local date and time are not enough to resolve a real instant through a
daylight-saving transition.

Workflow deadlines are different: the runtime persists the UTC instant
computed from its configured elapsed duration. No local recurring
schedule is implied by a date or time field.

## Still open

An exact money field needs declared scale, currency, overflow behavior and
a rounding rule. A recurring local schedule needs a time zone and explicit
handling of skipped and repeated local times. Calculated fields and report
totals need a shared evaluator and an explicit policy for missing values.
These are not implied by existing v1 field types.
