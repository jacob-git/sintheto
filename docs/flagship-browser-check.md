# Flagship browser acceptance

Checked on December 6, 2026 with headless Chromium 158.0.8127.0
on Linux at 1280 × 720 and at 390 × 844 with a mobile/touch viewport.
Both runs opened a fresh local showcase with synthetic records.
This verifies Chromium at two sizes, not a physical phone, Safari,
zoom or screen-reader behavior.

| Area | Browser result |
| --- | --- |
| Northline intake | Skip link lands after navigation. A negative amount returns focus to the invalid field and preserves the other entries. Correcting the amount opens the newly created record and focuses its heading. |
| Northline review | Escalated request appears above standard work. Keyboard search and the first-result link reach the request. At both widths the first page shows 24 compact decision choices and no open reason fields. Keyboard activation opens a decision; an invalid reason reopens only that decision, retains confirmation, and focuses the reason field. After approval, focus returns to the filters. |
| Northline register | Desktop uses a table and phone width uses cards. Decisions retain reasons and dates. The walkthrough reconciles to 26 purchases, 14 pending, 4 escalated, and $22,005 approved. |
| Facilities equipment board | Search stays visible. Secondary filters and sorting are keyboard-expandable, with a count of applied choices. A search preserves those choices; clearing them preserves the search. At 390 × 844 the equipment card fits without scrolling. |
| Facilities workflow | The search form finds only TC-104. Reporting a fault puts it on hold; a duplicate puts focus on Equipment. The chair stays on hold through triage, repair, and release review. Confirming the return by keyboard makes it Available, and the work order remains in the register. |
| Layout and design | Captures were checked for hierarchy, visible focus, readable labels, mobile cards, and horizontal page overflow. The current scope passes. The work below tracks density and real-device coverage rather than treating viewport checks as full design approval. |

Remaining work: **SIN-311** (P1 before pilot) covers physical phones, other browsers, and
assistive technology. **SIN-017b** tracks real overdue work; escalated
purchases in this showcase are not a substitute for a deadline.

## Reproduce and capture screenshots

The browser-only packages are installed into a temporary folder, not
Sintheto's manifest, lockfile, or runtime. The checked browser artifact
below is for Linux. From the project checkout:

```sh
driver=$(mktemp -d)
npm --prefix "$driver" install --no-audit --no-fund playwright@1.65.2 @sparticuz/chromium@158.0.0
node scripts/check-flagships-browser.mjs "$PWD" "$driver/evidence" "$driver"
```

The script starts and stops its own loopback showcase for each width and
writes PNGs of the overview, recovery, review queue, empty state, register,
record history, and Facilities board before and after return. It does not
publish or expose the demo. See the [showcase walkthrough](showcase.md) for
the same actions without browser automation.

## Keyboard and a second language

On December 7, 2026, Chromium 131.0.6778.0 completed the Volunteer Signups
workflow at 1280 × 720 in the default theme and 390 × 844 in the Midnight theme.
Using only keyboard navigation and input: follow the Spanish skip link, submit
a blank name, recover focus at the invalid field with its translated error,
then submit, confirm, and check in a fictional volunteer. An English browser
session saw the same record and final status. Neither viewport overflowed; the
mobile-width capture showed a visible focus ring and readable help text. This
does not cover Safari, physical touch interaction, or screen readers.

```sh
driver=$(mktemp -d)
npm --prefix "$driver" install --no-audit --no-fund playwright@1.49.1 @sparticuz/chromium@131.0.1
node scripts/check-keyboard-locales-browser.mjs "$driver/evidence" "$driver" desktop
node scripts/check-keyboard-locales-browser.mjs "$driver/evidence" "$driver" phone
```

## Error and permission recovery

On December 7, 2026, Chromium 131.0.6778.0 passed at 1280 × 850 and 390 × 844.
An old record link in either flagship returned a 404 with a link to its queue.
A denied Admin Operations visit returned a 403 and linked to the app directory,
without exposing links into Admin Operations. A Northline fixture saved an intake
record, then raised a simulated storage failure. The 500 page told the user to
check before submitting again; its queue link revealed exactly one saved record.
Each recovery page fit without horizontal scrolling. The skip link and visible
keyboard focus led to the recovery link in both viewports.

Run `node --test test/problem-recovery.test.mjs` to reproduce the unconfirmed
save and to check that missing and inaccessible records return the same response.
The cases use only in-memory fictional records.

## Confirming a saved change

On December 7, 2026, Chromium 131.0.6778.0 passed the full flagship walkthrough
at 1280 × 720 and 390 × 844. Northline intake confirmed the save beside the
new request's heading. Facilities confirmed it on the new work-order row.
In both queues, a decision that removed the last matching row kept the
current filters and moved keyboard focus back to the controls. The focused
controls referenced the confirmation, and the empty state remained visible.
Invalid input and the duplicate-fault conflict did not show success.
Reloading a saved record did not repeat the confirmation.

The workflow still uses native page navigation. A short-lived, single-use
browser pointer shows the confirmation only after a saved action and only
where the current reader can see the affected record. The status is not
stored in the blueprint or carried in a shared link. With cookies disabled
or after runtime restart, the record and history remain the source of truth.
These checks do not establish assistive-technology announcements or mobile
Safari behavior.

To rerun these checks with the Chromium 131 driver, use separate invocations
for the two viewports:

```sh
driver=$(mktemp -d)
npm --prefix "$driver" install --no-audit --no-fund playwright@1.49.1 @sparticuz/chromium@131.0.1
node scripts/check-flagships-browser.mjs "$PWD" "$driver/evidence" "$driver" desktop
node scripts/check-flagships-browser.mjs "$PWD" "$driver/evidence" "$driver" phone
```

## Northline in Spanish

On December 7, 2026, Chromium 131.0.6778.0 passed at 1280 × 720 and 390 × 844.
An `es-MX` browser negotiated the Spanish dictionary and opened the intake
from the localized dashboard. An invalid amount kept the submitted fields
and focused the translated error. A fictional purchase for 25,000.75 USD
entered priority review. The browser confirmed an approval with a Spanish
reason, kept the active filter when the row disappeared, and found the
purchase again in the register. An English browser showed the same URL,
approved status, amount, deadline instant, and original decision reason.
The long Spanish request title wrapped without horizontal page overflow.

```sh
driver=$(mktemp -d)
npm --prefix "$driver" install --no-audit --no-fund playwright@1.49.1 @sparticuz/chromium@131.0.1
node scripts/check-northline-spanish-browser.mjs "$driver/evidence" "$driver" desktop
node scripts/check-northline-spanish-browser.mjs "$driver/evidence" "$driver" phone
```
