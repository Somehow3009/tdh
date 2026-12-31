# Phase 1 — Safety Fix Report

## Scope

Implemented the pricing-safety changes without changing the pricing formulas, applying workbook data, running migrations, or writing to the database.

## Changes

- The Sales screen no longer turns an `UNCONFIGURED` response into a calculated quote. It displays **“Chưa có dữ liệu tính giá”** and offers the existing manual-review action. See [page.tsx](src/app/sales/page.tsx#L2955) and [page.tsx](src/app/sales/page.tsx#L4251).
- Product specifications are loaded from the API response rather than the old frontend mock specification JSON. The specification service reads the current specification workbook under `docs/qa`; this is separate from the three 1225 costing workbooks. See [page.tsx](src/app/sales/page.tsx#L2129) and [tdswProductSpecifications.ts](src/server/services/tdswProductSpecifications.ts#L59).
- Workbook profile selection requires an exact dimension and finish match. An ambiguous duplicate exact match or a missing match returns no profile; no nearby dimension is substituted. Custom-spec resolution also requires exact dimensions and selections despite the helper’s historical `findClosest...` name. See [costingWorkbook.ts](src/server/services/costingWorkbook.ts#L61) and [quotations.ts](src/server/routes/quotations.ts#L3162).
- The multi-item calculate route also selects with the exact profile helper and verifies that the profile catalog code matches the chosen specification code. Missing dimensions or finish data produce an unconfigured/error response rather than a nearby-profile price. See [quotations.ts](src/server/routes/quotations.ts#L3450) and [quotations.ts](src/server/routes/quotations.ts#L3477).
- The calculate and create paths validate active profile data and the profile unit. Create recalculates on the server and will not save a commercial quotation if required price/cost data is unavailable. See [quotations.ts](src/server/routes/quotations.ts#L3259) and [quotations.ts](src/server/routes/quotations.ts#L3792).
- A manual-review request is stored with `UNCONFIGURED`, `calculated: false`, zero internal price fields, and a “no automatic price” snapshot note. The API rejects `allowProductionFallback: true` for that request. It is not marked `CALCULATED`. See [quotations.ts](src/server/routes/quotations.ts#L4043) and [quotations.ts](src/server/routes/quotations.ts#L4080).
- Demo calculation remains disabled for new commercial quotations (`newQuotationDemoMode = false`). The separate demo save path is local/demo-only; the server quotation API does not emit a demo price as a calculated commercial quote. See [page.tsx](src/app/sales/page.tsx#L1626) and [page.tsx](src/app/sales/page.tsx#L3116).

## Regression protection

The costing workbook tests cover exact-dimension matching, rejection of nearby/ambiguous profiles, correct 1225 product/dimension/unit parsing, distinct finished and unfinished selections, workbook version, cost/price source values, and whole-VND rounding. No business formula was changed.

One remaining identifier named `fallbackProfileCode` is used only by duplicate-RFQ detection when reconstructing a legacy quotation’s item identity ([quotations.ts](src/server/routes/quotations.ts#L455), [duplicateQuotationMatcher.ts](src/server/services/duplicateQuotationMatcher.ts#L133)). It is not used to select a costing profile or calculate a price.

## Validation

- `npm run test:costing-workbooks` — **PASS**, 16 tests.
- `npm run server:build` — **PASS**.
- `npm run build` — **PASS**, including Next.js type checks.
- Importer run — **DRY_RUN only**; no rows written.

## Limitation

The end-to-end path through imported database profiles, the live calculate API, and browser UI has not been exercised because importing/applying data was explicitly prohibited. The validation plan documents the safe test sequence for an isolated test database.
