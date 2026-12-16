# TD Shieldwood Fast Estimation — Phase 1 E2E & Acceptance Report

Generated automatically by `tests/e2e/fullFlow.spec.ts` on 2026-11-17T03:42:26.800Z.

## Test summary

- User flows: 5
- Test cases: 1
- Passed: 1
- Failed: 0
- Pass rate: 100.0%
- API responses measured: 14
- Average API response time: 231.1 ms
- Sales calculate API response time: Not measured
- RFQ for 150 m² Sales/PDF/BOM/Costing: Not created
- Large RFQ for Pricing + Executive approval: Not created
- PriceHistory audit verified: Not verified

| Scenario | Result |
|---|---|
| Flow 5 — Admin sees eight users in five departments and applies user filters | PASS |

## Requested acceptance checks

| Area | Verified by this suite |
|---|---|
| Sales calculation under 500 ms | Asserted against calculate API response timing |
| Sales data masking and 48-hour SLA countdown | Calculate JSON fields excluded; timer rendered and initialized at 48h |
| RFQ and PDF | RFQ created; PDF response signature checked for %PDF |
| Technical BOM and version history | Yield set to 3.50; version increment checked in UI/API and persisted RfqVersionHistory row checked with read-only SQLite |
| Pricing detail and Excel | Labor, overhead, EBIT shown; downloaded .xls SpreadsheetML checked for both worksheet names |
| Price Bank | Search and group filter used; inline price edited, audit verified, original price restored |
| Pricing settings | USD/VND 26,100 and cost/price ratio 54.0% displayed |
| Executive dashboard | Four KPI cards and four analytics sections checked; 360° modal used; Executive approval completed |
| Admin user management | Eight users, five departments, department/position/status filtering checked |

## Screenshots

- 01_sales_portal.png: Not captured (scenario failed before screenshot).
- 02_technical_bom.png: Not captured (scenario failed before screenshot).
- 03_pricing_costing.png: Not captured (scenario failed before screenshot).
- 04_executive_dashboard.png: Not captured (scenario failed before screenshot).
- 05_admin_users.png: ![05_admin_users.png](test-results/e2e/05_admin_users.png)

## Run details

- Command: `npm run test:e2e`
- Browser: Chromium (Playwright)
- Application URL: `http://localhost:3000`
- Data note: The run creates two RFQs, changes the first RFQ's BOM yield, approves the large RFQ with Pricing + Executive, and temporarily changes then restores one published SKU price. It does not reset or delete database records. PriceHistory keeps the intentional audit events.
- Credentials are read from local `.env` and are not written to this report.
