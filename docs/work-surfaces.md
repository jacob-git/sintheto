# Shared work surfaces and states

All Sintheto apps render through the same responsive CSS and HTML surface primitives so desktop and phone users experience consistent controls, navigation, and recovery states without app-specific frontend code.

## Surface behaviors by screen width

- **Dashboards (`operations-overview`)**: Hero actions stack at narrow widths and display up to six metric cards (`1–2` columns on phones, auto-fit grid on desktop). When a metric declares `"page"`, the whole card acts as an accessible link to the target page, pre-applying a matching workflow state filter (`?workflow.state=<state>` or `?workflow.state=*`), derived availability filter (`?board.availability=held`), or unassigned reference filter (`?list.filter-<field>=__unassigned`).
- **Queues and registers (`workflow`, `records`)**: Desktop queues show full metadata and action panels cleanly inside a single-column card feed with filter and deadline pickers. Registers (`records` with `columns`) render a responsive table on wide screens (`> 650px`) and automatically switch to stacked cards on phones (`<= 650px`) with the same links and status badges.
- **Entity tables and browse/detail (`entity-list`, `browse-detail`)**: Desktop split views keep a bordered table alongside the record detail panel (`break-word` cell wrapping with `nowrap` action columns) and collapse secondary filters/sorting when `compactFilters: true` is set. On narrow screens (`<= 650px`), tables become card lists and selecting a record transitions between list and detail views cleanly. Boolean fields display as `Yes` / `No`.
- **Forms and record timelines (`workflow-intake`, `form`, `entity-form`, `record`)**: Intake and entity forms adapt from multi-column grids to single-column stacks on narrow widths. Workflow detail routes display `record-facts`, optional due deadlines, and the reverse-chronological history timeline.

## Interactive states

- **Empty states**: Empty collections and zero-result filter queries render a bordered `.empty-state` panel explaining why no rows appear and keeping filter controls accessible.
- **Validation errors**: Invalid form or decision submissions respond with HTTP `422`, preserve entered field values, open any affected `compactDecisions` disclosure, mark the field with `aria-invalid="true"`, and return focus to the invalid control or error banner.
- **Revision conflicts**: Concurrent edits to entities or stale workflow decisions respond with HTTP `409`, never overwrite newer saved data, show current vs. unsaved values or the current workflow state, and offer a fresh editor or review link.
- **Permission states**: Protected workflows (`access`) filter queues and metrics before pagination, replace restricted intake controls with a read-only/review-only notice, and enforce role and self-review rules with HTTP `403` on the server.
- **Success states**: Successful submissions and updates respond with HTTP `303` Post/Redirect/Get, returning to the filtered queue, new record detail page, or `#workflow-<id>.<recordId>` focus target.
