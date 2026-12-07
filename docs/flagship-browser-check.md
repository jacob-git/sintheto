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
assistive technology. **SIN-017b** added 48-hour review deadlines and seeded
overdue vs. on-track fixtures to Northline (verified in the showcase and
fixture reconciliation tests). **SIN-304** extended Chromium keyboard-only and
bilingual checks (`Tab`, `Enter`, `Space`, arrow keys, zero mouse clicks) across
Northline metric drill-down, intake error focus recovery, compact decision
approvals, Facilities `Filters & sort` disclosure and repair queue, Spanish
Northline at `1280 × 720` and `390 × 844` (wrapped labels, localized currency,
zero overflow), and Spanish Volunteer Signups.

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
