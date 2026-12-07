# Hospital Facilities Desk

Run `npx @pallattu/sintheto showcase`, open the printed local address, and select
**Hospital Facilities Desk**. The showcase seeds five pieces of fictional
equipment and three work orders, then resets when restarted. To edit the
same [JSON blueprint](../apps/hospital-facilities.json), choose the starter
in Studio instead. A normal `serve` does not seed sample records. It serves equipment operations only, not patient care
or equipment certification. Do not enter patient data.

## Try an equipment fault

1. On **Equipment availability**, look up `TC-104`. It starts Available.
2. In **Repair queue**, report a synthetic fault for that chair. The board
   immediately moves it to On hold. A second open report against the same
   equipment is rejected.
3. In **Repair queue**, move it from Reported to Triaged, then In repair, then
   Awaiting release review. It remains On hold through each state.
4. Confirm the review and choose **Returned to service**. The board shows the
   chair as Available again and **Work order register** retains the completed
   repair record. No separate asset status is updated.
5. On a phone-width preview the equipment board uses cards. The same search,
   availability filter, and record links work at both widths.

Available means there is no open repair recorded in the demonstration. It
does not attest to real-world equipment safety, execute inspections, send
notifications, or authorize anyone to use equipment. The preview has no
authenticated roles and resets when the draft changes. Export contains only
the blueprint, not the equipment or repair sample records.

## Reusable capabilities

- `referenceFields` gives a workflow a validated, typed link to an entity in
  its app. References are displayed as related record labels in the queue
  and history rather than raw IDs.
- The release rule requires the equipment record to still exist. If an
  incomplete restore leaves the work order without its equipment, the
  queue and history say **Unavailable record** and return to service is
  blocked. The work order and its original reference remain intact.
- `exclusiveActive` names a required reference field and the states that count
  as active. A second active record for that reference is rejected. This v1
  policy supports manual transitions and not automatic timers.
- An entity list's `availability` uses that same policy to derive a column and
  filter. On-hold status is inferred from an active work order, never written
  separately to the asset record.
