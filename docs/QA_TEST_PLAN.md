# TDH Fast Estimation — QA Test Plan

**Scope:** Functional and exploratory audit of the current TDH Fast Estimation web application. The audit focuses on the implemented TDSW quote workflow, authentication/RBAC, data masking, persistence, and desktop/mobile behavior. It does not approve production deployment.

## 1. Application and test environment

- **Frontend:** Next.js 14 App Router, React, TypeScript; Playwright opens the web app at `http://127.0.0.1:3001`.
- **API:** Express/TypeScript API at `http://127.0.0.1:4001` for the audit run. The normal development API port is 4000; the normal Next.js port is 3000.
- **Persistence:** Prisma with SQLite. E2E setup takes a SQLite online backup of the configured local database into a run-specific `.tmp/e2e/` directory. Tests clear quotation/history rows and set QA-only credentials **only in that clone**. No schema push, migration, seed, or write to the source database is performed.
- **Browser coverage:** Chromium desktop (1365×900) and Pixel 7 emulation. Playwright starts its own API and frontend processes with `reuseExistingServer: false`, a separate `.next-qa` build directory, and isolated ports to avoid attaching to or stopping manually run development servers.
- **Diagnostics:** HTML and JSON reports, screenshots on failure, retained traces/video on failure. Selected smoke and business-flow tests also save explicit screenshots under `test-results/e2e/`.
- **Test data:** Existing local seeded roles and active product profiles are copied into the isolated database. The test account password is generated/managed by local E2E setup and is not part of test documentation.

## 2. Critical user journeys

1. **Sales staff quote:** Sign in → open Sales e-Form → select a configured TDSW indoor-flooring profile → enter customer/project and quantity → calculate → verify quote, financial masking, and absence of countdown/overdue UI → save RFQ → verify list/API persistence and page reload.
2. **Role access:** Sign in as Sales Manager, Technical Manager/Staff, Pricing Manager/Staff, Executive, and Admin → open each role’s configured portal → detect browser exceptions and API 5xx responses.
3. **API authorization:** Verify anonymous rejection, Sales catalog masking, Sales denial to Admin users, Technical Staff denial to calculation, and validation of malformed Sales calculation input.
4. **Authentication failure:** Verify login form renders and invalid credentials receive an inline error without a client-side crash.

## 3. Functional, negative, and boundary cases

| ID | Area | Scenario | Expected result | Automation |
|---|---|---|---|---|
| AUTH-01 | Authentication | Open login page | Vietnamese labels and enabled submit button render without page error | `application-smoke.spec.ts` |
| AUTH-02 | Authentication / negative | Submit unknown username and invalid password | API returns 401; inline error appears | `application-smoke.spec.ts` |
| RBAC-01 | API / negative | Read quotations without token | API returns 401 | `api-security.spec.ts` |
| RBAC-02 | API / masking | Sales requests product profile catalog | Profiles are returned; cost, yield, and margin fields are absent | `api-security.spec.ts` |
| RBAC-03 | API / negative | Sales requests Admin user list | API returns 403 | `api-security.spec.ts` |
| RBAC-04 | API / negative | Technical Staff requests Sales calculation | API returns 403 | `api-security.spec.ts` |
| API-01 | Validation / boundary | Sales submits empty calculation body | API returns 400 rather than accepting invalid input | `api-security.spec.ts` |
| ROLE-01…07 | Navigation / RBAC | Each seeded role opens its intended portal | Intended page heading renders; no page exception or API 5xx | `role-portals.spec.ts` |
| SALES-01 | Quote workflow | Sales selects a configured profile and enters quantity 12 m² | Calculation succeeds and returns a calculated base target price | `sales-quotation.spec.ts` |
| SALES-02 | Data masking | Inspect calculation response and rendered Sales page | Factory cost, yield, margin, and detailed cost fields are absent | `sales-quotation.spec.ts` |
| SALES-03 | Persistence | Save the calculated quotation | API returns 201 and an RFQ code; list/search returns it before and after reload | `sales-quotation.spec.ts` |
| UI-01 | Responsive | Open Sales at Pixel 7 viewport | Sales heading visible; document has no horizontal overflow | `application-smoke.spec.ts` |

## 4. API and data integrity checks

- Verify HTTP status and role boundaries for auth, profile catalog, quotation calculation, and Admin-user routes.
- Verify the Sales catalog and calculate responses omit protected financial/BOM attributes.
- Verify the created RFQ can be queried by its returned RFQ code, then remains queryable after browser reload.
- Keep all API mutations inside the per-run cloned SQLite database. The source database is checked for integrity and file metadata before/after the audit.
- Unit regression suite covers costing, profile/workbook parsing, approval helpers, masking, exports, feasibility, and user provisioning; E2E does not substitute for service-level tests.

## 5. UI, exploratory, and regression scope

- Check login labels, invalid-login feedback, Sales form selector readiness, calculation result, neutral notification-center reminders (without disruptive toast), RFQ save, page reload, browser exceptions, and API 5xx responses.
- Check one common mobile Sales viewport for horizontal overflow; desktop screens use Chromium at 1365×900.
- Smoke-test role portal entry points. These checks establish access/navigation only; they do not fully validate every manager action or every portal’s data accuracy.
- Regression: run the complete server unit suite, the configured `npm run test:e2e` suite, and `npm run build` after any application fix.

## 6. Not yet covered end-to-end

Prioritize these before production sign-off:

1. **P1 — Approval and lifecycle:** Sales Manager approval/rejection, Executive exception approval, revision/re-approval, deal WON/LOST, SLA stage handoff, notification recipient/deep-link, and audit/version history.
2. **P1 — Technical workflow:** BOM inspection/edit/save, recalculation, technical financial masking across all endpoints, and handoff to Pricing.
3. **P1 — Pricing workflow:** financial override, price bank inline edit/import/export, audit history, approval thresholds, and downstream Sales notification.
4. **P1 — Document export:** PDF and spreadsheet preview/download, approval watermark, multi-item/VAT totals, and file integrity/layout.
5. **P2 — Sales edge cases:** required fields, invalid/zero/negative quantities, quantity/price boundaries, duplicate submissions, custom dimensions/out-of-spec handling, multi-item totals, VAT 8%/10%, and customer/project persistence.
6. **P2 — Responsive/operational:** deeper keyboard/accessibility checks, other supported viewports/browsers, slow/offline API behavior, and performance under realistic catalog volume.

The legacy `tests/e2e/fullFlow.spec.ts` is not in the active Playwright `testDir`; it contains mutating workflows against SQLite and must not be run against the source database. Any future use requires a verified isolated test DB first.

## 7. Risk-based priorities

| Priority | Risk | Reason |
|---|---|---|
| P0 | Source database contamination or secret exposure | Audit automation must never rewrite operational SQLite data or print local credentials. |
| P1 | Incorrect quotation totals or approval routing | Financial and approval errors directly affect customer offers and authority controls. |
| P1 | Financial data leakage across roles | Cost, margin, and BOM data have role-specific visibility requirements. |
| P1 | Lost/duplicated RFQs or broken handoffs | Persistence, revisions, notifications, and SLA transitions are operationally critical. |
| P2 | Incorrect PDF/Excel output | Exported documents are customer-facing and may be treated as approved offers. |
| P2 | UI overflow, selector confusion, or unusable form states | These can prevent Sales from completing a quote even when APIs are healthy. |
| P3 | Visual polish and low-impact copy issues | Important for adoption, but lower risk than correctness and access control. |

## 8. Execution result for this audit

- Playwright full suite: **14 passed, 10 intentionally skipped, 0 failed, 0 flaky** across Chromium desktop and Pixel 7 mobile projects. The end-to-end quotation flow, API authorization, and seven role-portal checks run once on desktop; mobile runs login and responsive smoke checks. The single desktop responsive check is skipped because the mobile project covers that viewport check.
- Sales quote evidence capture was also re-run separately after adjusting the screenshot capture: **1 passed**.
- Server unit tests: **76 passed, 0 failed, 0 skipped** (`npx tsx --test` over `src/server/tests/*.test.ts`).
- `npx tsc --noEmit`: **passed**.
- Production build: **passed** (`npm run build`), including type validation and static generation of 14 pages.
- Source database: read-only `PRAGMA integrity_check` returned `ok`; file size (**6,987,776 bytes**) and last-write timestamp (**2026-11-20T07:30:25.670136Z**) were unchanged after E2E. E2E used and removed its isolated database copy.
- Test harness cleanup: no listener remained on isolated ports 3001/4001 and no temporary E2E credentials remained.
- Result details and evidence are in [`QA_BUG_REPORT.md`](./QA_BUG_REPORT.md).

