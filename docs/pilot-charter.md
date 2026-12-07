# Pilot charter and observation log

**Status:** Draft template prepared from verified flagship capabilities (`apps/northline.json`); awaits confirmation and sign-off from prospective external users (`SIN-801`, `SIN-802`, `SIN-505e`).

## 1. First customer profile and workflow (`SIN-801`)

| Role | Who they are | Main job in Sintheto |
| --- | --- | --- |
| App builder | Operations lead or systems generalist | Picks a starter (Northline Spend Desk), adapts thresholds/labels in Studio, validates data mappings, exports clean JSON blueprints |
| Daily submitters | Team leads and staff requesting spend | Submit purchase requests with supplier, team, and amount, and track approval status |
| Daily reviewers | Finance and department approvers | Review queued and escalated requests in priority order and record approval decisions |
| Accountable operator | `finance-ops` / `workspace-admin` | Approves managed releases, manages scoped external connections, handles incident alerts and restores |

- **Manual workflow replaced:** ad-hoc email threads and spreadsheet trackers for team purchase approvals (`$0` to `$10,000+`), manually copied into accounting after approval.
- **Pilot scope (in):** Northline Spend Desk intake, threshold-based standard vs. escalated review, 48-hour SLA priority queue, CSV import/export (when enabled), scoped external PO handoff (`docs/pilot-integration-spec.md`), and managed release rollback.
- **Explicitly deferred ("can wait"):** native mobile apps (`SIN-306`), multi-tenant SaaS hosting (`SIN-508`), custom `.sintheto` syntax (`SIN-601`), and third-party marketplace packs (`SIN-602`).

### Prospective customer sign-off (`SIN-801` gate)

- [ ] Pilot customer organization and champion named.
- [ ] Prospective builder and daily users confirm email/spreadsheet spend tracking is an active pain point.
- [ ] Agreed pilot success targets signed off below.
- [ ] Deferred requirements list accepted for initial pilot window.

## 2. Pilot observation log (`SIN-802` gate)

Record at least 3 external sessions from starter selection through repeat daily work:

| Session / Participant | Starter & customization | Released? | Tasks completed during normal work | Elapsed time | Help needed / blockers | Follow-up backlog priority change |
| --- | --- | --- | --- | --- | --- | --- |
| Pending pilot run 1 | Northline Spend Desk | Pending | Submit, standard approve, escalated review | Pending | Pending | Pending |
| Pending pilot run 2 | Pending | Pending | Pending | Pending | Pending | Pending |
| Pending pilot run 3 | Pending | Pending | Pending | Pending | Pending | Pending |

## 3. Pilot workload targets and saturation check (`SIN-505e` gate)

Use `node scripts/benchmark-limits.mjs` and `node scripts/benchmark-mixed.mjs` against the numbers agreed with the pilot customer:

| Metric | Local verified baseline | Agreed pilot target | Observed pilot saturation point | Status |
| --- | --- | --- | --- | --- |
| Paginated workflow read latency | `4.06 ms` p95 (1,000 rows, `pageSize: 25`) | TBD with pilot | TBD | Pending |
| Concurrent team users & requests | Baseline measured at 4 to 16 concurrency | TBD with pilot | TBD | Pending |
| Worker scan lag (due timers) | `13.35 ms` (500 due timers) | TBD with pilot | TBD | Pending |
| CSV batch preview and import | `2.58 ms` preview, `2.48 ms` commit (500 rows) | TBD with pilot | TBD | Pending |
| Recovery time (backup + restore) | `< 10 ms` snapshot ops on 1.5k synthetic rows; `<= 30 min` RTO target | TBD with pilot | TBD | Pending |
