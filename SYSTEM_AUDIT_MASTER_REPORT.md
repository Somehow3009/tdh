# Fast Estimation — AS-IS Master Report

**Audit type:** read-only repository/database assessment  
**Scope:** current worktree + connected SQL Server `DTHPortal`  
**Restrictions honored:** no source-code edits, no schema/data changes, no imports/seeds, no RFQ create/revise, no notification/email, no commit/push.

## 1. Executive summary

System is a Next.js 14 frontend plus separately run Express/TypeScript API, using Prisma against SQL Server. The Sales frontend calls `/api/v1/quotations/*` through Next rewrite. Main current runtime pricing uses exact SQL mapping to a stored workbook profile baseline; it does not recalculate the original workbook at each request.

Two concrete coverage gaps were found:

- Workbook parser tests accept **128** profile variants for the three approved 1225 workbooks, while SQL has **86** `workbook_3012` profiles: 84 from the indoor-flooring workbook, 2 from outdoor-wall, and 0 from indoor-wall. The **42-row difference** needs source-row reconciliation before any import decision.
- SQL contains **44 ACTIVE** product specifications, but **27** have no ACTIVE costing mapping. Overall: 49 specifications, 94 ACTIVE mappings.

SQL constraints are enabled/trusted; no orphan mappings or duplicate exact mapping keys were found. The order-discount CHECK physically allows signed adjustments below 100%, but the matching migration file has no successful `_prisma_migrations` record. A selected offline suite exposed one approval-policy test mismatch.

## 2. Repository and verification boundary

- Branch: `feature/phase1-safety-import-prep`.
- The initial worktree was extensively dirty. This report was added in the allowed audit locations; existing pending changes were preserved.
- Findings apply to the current workspace, not a known deployed commit. `DTHPortal` environment designation (test vs production) and backup state were not verifiable.
- Browser page showed Sales UI content, then localhost requests failed with connection refused; direct localhost health attempt timed out. **No live application workflow was verified.**
- The connected SQL database was queried using `SELECT` only and disconnected after audit. No quotation/test data was inserted.

## 3. Current architecture

```text
Browser → Next.js App Router → Next rewrite /api/* → Express routes
        → service/resolver → Prisma Client → SQL Server DTHPortal
```

`next.config.mjs` defaults `API_ORIGIN` to `http://localhost:4000`; `package.json` has separate `dev` and `server:dev` processes. `src/server/index.ts` mounts auth, masters, executive, quotations, analytics and admin-user routers. There is no `src/app/api` route tree.

Current Sales calls:

```text
GET  /api/v1/quotations/product-profiles
POST /api/v1/quotations/calculate
POST /api/v1/quotations/create
POST /api/v1/quotations/:id/revise
```

Profile and spec options are resolved from SQL. The workbook parser is used by import/test, not normal runtime lookup. Multiple pricing implementations remain: workbook baseline, BOM canonical engine, and a legacy PriceCalculationEngine; legacy catalog calculate/submit routes return 410.

## 4. Database overview

`DTHPortal` has 22 tables, 22 PKs, 38 FKs, 9 unique constraints, 4 standalone unique indexes. No FK/CHECK is disabled or untrusted in the inspected catalog. Full counts are in [03_DATABASE_AS_IS.md](./docs/system-audit/03_DATABASE_AS_IS.md).

Current row counts for key tables:

| Table | Rows | Table | Rows |
|---|---:|---|---:|
| ProductCostingProfile | 606 | PriceBank | 3,461 |
| ProductSpecification | 49 | ProductSpecificationCostingProfile | 94 |
| RfqQuotation | 35 | RfqBomItem | 37 |
| RfqCostBreakdown | 35 | RfqVersionHistory | 36 |
| RfqStatusLog | 68 | RfqNotification | 100 |
| SalesTermsPreset | 1 | SystemSetting | 11 |

No orphaned mappings, mappings pointing to inactive targets, or duplicate exact active matching keys were found. 27 ACTIVE specifications have no ACTIVE mapping.

Physical `RfqQuotation_orderDiscountPercent_ck` definition is `[orderDiscountPercent] < 100`; negative values are allowed. `_prisma_migrations` has 15 rows (14 succeeded, 1 rolled back); `20261231000000_fix_order_discount_percent_check` exists on disk but is not recorded as applied. No migration was run.

## 5. Excel/master-data coverage

The three 1225 workbooks and specification workbook were found and SHA-256 hashed. The spec workbook hash `4c444f891bc92aa7813ba69559315747d3ccf3da2319f65f7927558ada7807e3` exactly matches all 49 SQL ProductSpecification rows. Sheets and hash results are in [04_EXCEL_MASTER_DATA_COVERAGE.md](./docs/system-audit/04_EXCEL_MASTER_DATA_COVERAGE.md).

Price lookup is available for linked active profiles, but current SQL has only 86 of 128 parser-tested 1225 profiles. Dynamic recomputation of every workbook formula from normalized SQL records is **not proven**. Stored BOM/calculation JSON and baseline price fields preserve useful source data, but no cell-level/full formula replay was performed.

## 6. Pricing assessment

Canonical BOM code uses:

```text
base target = direct material / cost-price ratio
labor       = base target × labor rate (default 7.5%; unfinished path 6%)
overhead    = base target × 3.5%
factory     = direct material + labor + overhead
price       = direct material / ratio × multiplier, nearest 5,000 VND
```

However, Sales multi-item runtime uses `calculateWorkbookProfileQuote` from stored workbook baseline; baseline mode multiplies price and rounds to whole VND. Order totals then apply line adjustments, order adjustment, fees, and VAT with whole-VND rounding. This differs from the old nearest-5,000 requirement. Example from SQL-backed baseline: 1,665,000 × 1.05 = 1,748,250 VND, not nearest 5,000.

UI default order factor is 1.05, mapped to `orderDiscountPercent = -5`; the database CHECK allows it. The UI wording implies Sales can issue at factor ≥1.05, but server still applies cost/price, Executive order-value, line-adjustment and payment routing rules. Correct business meaning/approval of 1.05 remains unverified.

## 7. Frontend and backend

Sales UI contains standard/custom product selection, multiple lines, quantities/units, finish/treatment, commercial factors/reason, terms/payment, market/currency, fee and VAT controls. It loads reference data from SQL endpoints, has refresh/error handling, disables submit while busy, and sends an idempotency key. A browser render was observed but not live-validated because localhost requests failed.

API validation and workflow are largely route/service based, with Prisma transactions for quote create/revise and snapshots. `idempotencyKey` is an in-memory process map with 60-second TTL, not durable across API restarts/instances. P2003 logs carry metadata and request key but transaction step is generalized.

Authentication uses bcrypt/JWT and current-user status checks; Sales/Technical masks remove cost/margin fields. No credential, customer, or quote content was included in this report.

## 8. Workflow and roles

Code supports System Admin, Sales Staff, Team Lead, Sales Director, Technical Staff/Manager, Pricing Staff/Manager, Executive and Executive Approver. `SALES_MANAGER` normalizes to `SALES_DIRECTOR`. SQL also has legacy/inactive role rows; the runtime role set is not identical to the original seven-role docs.

Create/revise, approval/rejection, Technical BOM work, manager pricing and notification/outbox paths exist in code. Their full live journey was not executed. SQL has 100 in-app notifications and 87 outbox rows, all marked SENT; delivery to recipient inbox was not confirmed.

## 9. Tests and reliability

- `npm run test:pricing-api-mock`: **14/14 PASS** (mock database, ephemeral local API).
- Selected offline unit tests: **73/74 PASS**.
- Failure: `src/server/tests/approvalPolicy.test.ts:65` expects Sales Staff not to need a Team Lead; implementation returns true and quote creation requires a valid active manager assignment. Product owner must clarify intended routing.
- No live SQL integration, Playwright E2E, quote creation, PDF/email send, or production build was run.
- VS Code Problems reports `baseUrl` deprecation at `tsconfig.json:25`; no build/typecheck was executed.

## 10. Critical findings and proposed order

1. Reconcile 42 absent workbook profiles and 27 unmapped ACTIVE specs; do not auto-import.
2. Approve canonical pricing source and rounding rule; compare representative golden values.
3. Decide Sales Team Lead routing and align implementation/tests/docs.
4. Verify database environment and backup, then have DBA reconcile physical constraint with migration history.
5. Repeat health and integration validation in an isolated environment with email/notifications disabled or mocked.
6. Evaluate durable idempotency if restarts or multiple API instances are supported.

Detailed risks/roadmap: [13_RISKS_AND_TECHNICAL_DEBT.md](./docs/system-audit/13_RISKS_AND_TECHNICAL_DEBT.md), [14_RECOMMENDED_ROADMAP.md](./docs/system-audit/14_RECOMMENDED_ROADMAP.md).

## 11. Open questions / decisions required

- Is connected `DTHPortal` production, a shared test database, or another environment? Where is its verified backup?
- Which 42 1225 profile variants are intentionally excluded, and are the remaining two workbooks incomplete imports?
- Should all ACTIVE specs require an active price mapping, or can they remain active-but-unpriced?
- Is the current quote engine supposed to preserve Excel baseline prices or recompute BOM from current PriceBank/TechnicalNorm?
- Which rounding rule is authoritative for customer unit prices and totals?
- Does 1.05 represent an approved system default or merely a UI convenience?
- Which Sales role should receive first approval for Sales Staff submissions?
- What evidence constitutes business approval for ratios, FX, VAT and approval thresholds?

## 12. Component reports

See [docs/system-audit/](./docs/system-audit/) for the 15 detailed reports; the evidence/query index is [15_EVIDENCE_INDEX.md](./docs/system-audit/15_EVIDENCE_INDEX.md).
