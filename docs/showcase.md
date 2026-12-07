# Northline Spend Desk

Run **`npx @pallattu/sintheto showcase`** and open the printed local address. Choose
**Open Studio** to build an app, or **Explore demos** to browse the four
featured walkthroughs (**Northline Spend Desk**,
[Hospital Facilities Desk](hospital-facilities.md), **Service Desk**, and
**Customer Onboarding**), each showing who it serves, what it does, a
**View blueprint** link, and **Customize in Studio** to preview and turn it
into a working draft. The smaller examples in `apps/` and `examples/` appear
under **Reference examples** when serving the full `apps/` directory.

Northline is a fictional procurement workspace with 24 fictional purchases,
four live indicators, a request queue, a purchase register, and individual
records. The sample data and all changes are in memory. Restart to reset.
Studio drafts and their records are separate from the running demos.
Open a purchase in the register to see the decision reason and timestamp.
The demo runs without authentication. It records decisions locally and
cannot send messages or make purchases.

## Walk through a meaningful task

1. Start at **Spend overview**. It should show **24** purchases, **14**
   awaiting a decision, **4** escalated, and **$17,005.00** approved.
2. Open **Request a purchase**. Submit a synthetic purchase for $4,999 using
   a valid department and fictional supplier. Try a negative amount first:
   the error should appear at the amount field without clearing the other
   inputs. After correcting it, the record page opens in standard review.
3. Submit another for $5,000. In **Review queue**, it appears above standard
   requests. Search by title or jump to the first result. Enter a decision
   reason, confirm the decision, and approve it; it leaves the default queue.
4. Open **Purchase register** and select that row. Verify the status, supplier,
   department, amount, and recorded decision. The overview's approved total
   should increase to **$22,005.00**. Decline the $4,999 request with a
   reason; the final overview should show **26** purchases, **14** pending
   and **4** escalated.
5. At a phone width the shared workspace rail becomes top navigation and the
   purchase register switches from a table to record cards.

Before submitting anything, the review queue should show two pages. Search
for a title that does not exist to check the empty results state. Pending
purchases also carry a 48-hour review deadline relative to when the
showcase starts. Use the **Deadline** filter (**Overdue**) to isolate the
6 overdue requests (2 escalated and 4 standard) from purchases that are
only escalated by cost (`$5,000` or more). To see a seeded decision with a
timestamp and reason, open **Duplicate dock maintenance visit** in the
register; closed purchases retain their due date without an overdue badge.
Restart the showcase to restore the starting counts and remove any
purchases you submitted.

The app is described by [one JSON blueprint](../apps/northline.json). It uses
a shared workspace shell, overview metrics, typed workflow fields, validation
rules, and reusable register and detail blocks. There is no Northline-specific
renderer or client application. The separate synthetic fixture file is used
only by `showcase`; regular `serve` does not auto-seed applications.

## Inspect the blueprint

Choose **View blueprint** on the Northline card in **Explore the demos**. Under
**Workflows**, select **If Estimated cost is at least $5,000** to jump to the
condition in the JSON. The indented actions show which status each branch
selects. **Copy JSON** and **Download JSON** give you the blueprint without
sample records. Import the downloaded file using **Import a blueprint file**
in [Studio](studio.md).

Embedded hosts can pass `sharedBlueprints: [sampleDefinition]` to
`createAppServer` to opt individual sample definitions into the viewer.
The running definition must match the shared definition and the visitor must
have read access to the app.

## Definition options used here

- `presentation: "workspace"` is an opt-in app shell for multi-page tools.
- `operations-overview` points to a workflow in the app. Links reference normal
  pages. Metrics count records or sum a declared numeric field, optionally
  filtered to specific states and formatted as USD, EUR, or GBP.
- Workflow `textFields` accept either bounded text or an explicit set of
  choices. The server validates values even if the browser's form is bypassed.
- `records` and `record` can declare `columns` referencing text or numeric
  workflow fields. Existing apps without columns keep their minimal display.
