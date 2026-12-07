# Northline Spend Desk

Run **`npm run showcase`** and open the printed local address. Choose
**Open Studio** to build an app, or **Explore demos** and choose
**Northline Spend Desk**. The showcase also runs
[Hospital Facilities Desk](hospital-facilities.md), Service Desk, and Customer
Onboarding, each with its own sample data and blueprint viewer. The smaller
examples in `apps/` and `examples/` can be run separately as capability references.

The demo cards show who each app is for, what it does, and the names of
its first screens. The title opens the seeded demo. **View blueprint** opens
its JSON walkthrough. **Start from this template** opens setup for a separate
Studio copy without changing the current draft. **Browse all Studio
templates** opens the full catalog; the one-page JSON and capability
definitions are in the separate **Developer reference** section.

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

On **Spend overview**, choose **View records** under any metric. Approved
spend opens only approved purchases; Awaiting a decision opens both review
statuses; Requests in register includes all statuses. The Facilities overview
uses the same interaction for its work orders.

Before submitting anything, the review queue should show two pages. Search
for a title that does not exist to check the empty results state. To see a
seeded decision with a timestamp and reason, open **Duplicate dock
maintenance visit** in the register. Restart the showcase to restore the
starting counts and remove any purchases you submitted.

To see the difference between priority and lateness, open **Review queue**
and choose **Overdue** in the Deadline filter. **Spare barcode scanners for
inbound** is a late standard review. **Rugged tablets for the night shift**
is both late and in escalated review. **Replace two warehouse lift batteries**
is in escalated review because of its cost, but is not yet due. Clear the
filter to see it again. New purchases are due 72 elapsed hours after
submission; the sample due dates are set relative to the showcase start.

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
