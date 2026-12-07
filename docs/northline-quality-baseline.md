# Northline Spend Desk quality baseline

Northline is Sintheto's first flagship walkthrough. A requester should be able to enter and track a purchase. A reviewer should be able to find the right request and record a decision. The person running the demo should be able to reconcile the overview and start a fresh session with the same sample records.

The names below describe the jobs people do in the walkthrough. The demo runs locally with a shared view and synthetic records. Authenticated roles, release history, and real purchasing integrations belong to the pilot scope in the [product backlog](../BACKLOG.md).

## Historical baseline setup

This section records the six-record browser baseline before the intake split
and fixture update. For the current 24-record fixture and expected totals,
use the [showcase walkthrough](showcase.md).

1. Start `npx @pallattu/sintheto showcase`. Open the printed homepage, choose **Explore demos**, and select **Open Northline**.
2. Confirm the starting overview shows **6** requests, **3** awaiting a decision, **1** escalated, and **$3,615.00** approved. For a fresh run, restart the showcase process.
3. Use **Facilities** and **Example Supply Co.** for both purchases. Submit **QA · Storage crates** at **$4,999** and **QA · Inventory scanners** at **$5,000**. Try **−$5** for the crates first to exercise error recovery.
4. Approve the scanners and decline the crates. The two decisions should leave **8** requests, **3** awaiting a decision, **1** escalated, and **$8,615.00** approved. The approved total rises by exactly $5,000.

## Tasks and historical browser observations

The browser walkthrough used the in-app browser at **1280 × 720** and **390 × 844**. The desktop overview and phone-width register were visually inspected. Browser sizing covered layout behavior. Real phones, screen readers, and a full keyboard-only walkthrough are part of the later quality gate.

| Job | Task | Expected outcome | Original observation |
| --- | --- | --- | --- |
| Requester | Find Northline from the homepage and start a purchase. | A first-time visitor can tell what the demo does, recognize the sample data, and identify where to start a request. | The seeded overview shows all four metrics on the first desktop screen. **Start or review a request** leads to a shared intake and review page, so the same entry point serves two different jobs. |
| Requester | Submit an invalid amount, correct it, and submit both valid requests. | The amount error appears at the field, the other values stay filled, and focus moves to the error or field. A corrected submission shows where the request went. | The invalid amount opens a separate **422** page with the error and an **All apps** link. Browser Back restored all four inputs in this session. On resubmission, $4,999 entered **Standard review** and $5,000 entered **Escalated review**. Both appeared at the bottom of the same list. |
| Reviewer | Find the scanners among open work and approve them, then decline the crates. | Pending requests are easy to find by title or state. Each action identifies the affected purchase and provides a clear confirmation and outcome. | The queue displayed eight mixed rows after the two submissions, with five pairs of identically named **Approved** and **Declined** buttons. The reviewer had to scan the list. Trying to approve before confirming focused the checkbox. After confirmation, both decisions appeared in the register. |
| Requester | Return to both purchases and understand the decisions. | The register links to a stable record that shows status, department, supplier, amount, and decision history. The record explains the outcome in context. | The two purchases appeared as the newest register rows with the expected statuses. The detail page showed **Approved**, title, department, supplier, and amount for the scanners. Decision reason, timestamp, and timeline are missing. |
| Requester | Open the register on a phone-width screen, read the scanner record, and return. | The layout fits the viewport, exposes the same record facts, and gives the user a clear route back. | At 390 px, the register switched to cards and had no horizontal page scroll. The scanner card opened its full detail. The top navigation and browser Back both offered a return to the register. The mobile navigation hides **All apps**. |
| Keyboard user | Skip repeated navigation to reach the current page's work. | Activating **Skip to content** moves focus past the workspace navigation. The next Tab reaches an action in the content. | The link focused `main-content`, which contains the navigation rail. The next Tab focused **Spend overview** in the rail. |
| Demo operator | Reconcile the overview and start a fresh run. | The totals match the approved records. A fresh process shows the six fixtures and clears synthetic walkthrough entries. | The overview reached **8 / 3 / 1 / $8,615.00** after both decisions. A separate fresh showcase process restored **6 / 3 / 1 / $3,615.00**. Neither walkthrough entry appeared in its register. |

## Order to close the gaps

1. **SIN-310 · Recover from input errors and fix keyboard focus.** Start with the negative-amount case. Preserve the entered values, attach the message to the amount field, and focus the recovery point. Move the skip target beyond the app navigation. Repeat the walkthrough using the keyboard and check the focus after a successful submit or decision.
2. **SIN-309 · Make active review work findable.** Build the shared queue pattern with search and status filters. Verify that a reviewer can find the scanner request in a populated queue and locate it again after taking an action. Use SIN-308 to carry the same hierarchy and controls across desktop and phone.
3. **SIN-216, then SIN-016 · Explain what happened to each request.** Add named actions and record the reason and time of each decision. Apply the shared capabilities to Northline's intake, review queue, and register. Verify that a requester can revisit a decision and an operator can trace the overview total back to the approved purchases. Actor identity and audit enforcement follow in SIN-502 and SIN-504.
4. **SIN-017a / SIN-017b · Use fixtures that exercise a full operating day and review deadlines.** The showcase now includes dated pending, escalated, and closed work, 48-hour review deadlines on pending requests with seeded work on both sides of the deadline, a searchable empty-results state, and fixed totals.
5. **SIN-009 · Run the full flagship browser gate.** Repeat the tasks with the richer fixtures and capture the overview, queue, input error, and phone detail. Record browsers, viewport sizes, and what passed. Include a keyboard-only run and empty states. Track the broader device and assistive-technology checks in SIN-311.

The [showcase walkthrough](showcase.md) is the short path for demonstrating the current app. The [showcase test](../test/showcase.test.mjs) covers routing, confirmation, and the approved total through HTTP. Use the browser tasks above to judge the experience around those results.
