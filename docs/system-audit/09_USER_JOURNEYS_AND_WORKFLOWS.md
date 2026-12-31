# 09 — User journeys và workflow

## Role set hiện tại

Source recognizes `SYSTEM_ADMIN`, `SALES_STAFF`, `SALES_TEAM_LEAD`, `SALES_DIRECTOR`, `TECH_STAFF`, `TECH_MANAGER`, `PRICING_STAFF`, `PRICING_MANAGER`, `EXECUTIVE`, `EXECUTIVE_APPROVER`. `SALES_MANAGER` is normalized to `SALES_DIRECTOR`. SQL has 22 accounts and legacy/inactive role rows; role counts are in Evidence Index. Business role ownership/approval is not inferred from labels.

## Create quote — implemented in code, not live-tested

Sales chooses SQL-loaded spec/profile/mapping → client submits price calculation → server exact-resolves profile and recalculates totals → create validates user/terms/assignee → `$transaction` writes quotation, BOM, cost breakdown, status log, version snapshot, notification and discount audit as applicable → response is masked by role. A request may instead create manual-review RFQ when data is unconfigured; it stores no computed quote price and routes to Technical.

## Approval/rejection/revision

- Sales request is evaluated for price/cost/value/payment triggers. Assigned Team Lead/Sales Director or Executive queue depends on actor/route.
- Technical BOM completion/recalculation and Pricing/Executive actions have dedicated route handlers.
- Approval and market `dealStatus` are distinct; reject sets approval status `REJECTED`, not a commercial `LOST`.
- Revision is creator-only, requires revision reason, validates exact profile again, advances quote version and snapshots within transaction. Final/locked status blocks revision.
- Read-only and report/export routes remain separate.

## Master data and notifications

Pricing endpoints create/edit/approve PriceBank and update settings; Technical endpoints manage norms; imports use explicit scripts and safeguards. In-app notification rows are SQL-persisted; email uses an outbox worker and retries. SQL had 100 notification rows and 87 outbox rows, all `SENT`; mailbox delivery was not independently verified.

## Workflow completeness

| Flow | Status |
|---|---|
| Sales create/calculate/revise, exact spec select | Implemented in code; live unverified |
| Technical manual-review/BOM work | Partially implemented; no live journey run |
| Pricing/Executive approval and rejection | Implemented handlers/UI; live unverified |
| Master-data update/import | Code exists; not run (prohibited by audit scope) |
| Email delivery | Outbox code/state exists; delivery/reachability not verified |
| Product with no price | `UNCONFIGURED`/manual review path exists |
| SLA reminders | Code/config exists; real elapsed SLA workflow not tested |

**Conflict:** create route requires active Team Lead assignment for `SALES_STAFF`; `salesSubmissionNeedsTeamLead` returns true, but one unit test expects false. Clarify the intended approval chain before considering this path verified.
