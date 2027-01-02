# 05. API & INTEGRATION SPECIFICATIONS

## 1. REST Endpoints Summary

| Endpoint | Method | Allowed Roles | Description |
| :--- | :--- | :--- | :--- |
| `/api/v1/auth/login` | POST | Public | Authenticate user & return JWT token |
| `/api/v1/rfq/calculate` | POST | `SALES_STAFF`, `SALES_MANAGER` | Calculate instant quote preview |
| `/api/v1/rfq/create` | POST | `SALES_STAFF` | Submit a new quotation for calculation/approval |
| `/api/v1/rfq/list` | GET | All authenticated | List RFQs (Scoped by user/department role) |
| `/api/v1/rfq/approve` | POST | `SALES_MANAGER`, `PRICING_MANAGER`, `EXECUTIVE` | Approve or reject pending RFQs |
| `/api/v1/analytics/dashboard-summary` | GET | `EXECUTIVE`, `SALES_MANAGER`, `PRICING_MANAGER`, `TECH_MANAGER`, `SYSTEM_ADMIN` | Return role-scoped dashboard metrics; Sales Manager data is limited to Sales department, with aggregated margin/EBIT trends only |
| `/api/v1/price-bank` | GET/POST | `PRICING_STAFF`, `PRICING_MANAGER` | View or create Price Bank entries |
| `/api/v1/price-bank/approve`| POST | `PRICING_MANAGER` | Approve pending Price Bank proposals |
| `/api/v1/technical-norms` | GET/POST | `TECH_STAFF`, `TECH_MANAGER` | View or create Technical Norms |
| `/api/v1/technical-norms/approve`| POST | `TECH_MANAGER` | Approve pending Norm proposals |
| `/api/v1/export/pdf` | POST | `SALES_STAFF`, `SALES_MANAGER` | Generate ISO Form KD-QT01-F03 PDF |
| `/api/v1/quotations/notifications` | GET | All authenticated users | Read the recipient's notification history (`cursor` paginates older items) |
| `/api/v1/quotations/notifications/:id/read` | POST | Notification recipient | Mark a notification read |
| `/api/v1/quotations/notifications/:id/handled` | POST | Notification recipient | Mark a notification read and handled |
| `/api/v1/quotations/:id/duplicate-warning/notify-owner` | POST | `SALES_MANAGER` | Send one fixed in-app reminder to the creator of an open auto-approved quotation with a duplicate warning |

Notification responses include `unreadCount`, `totalCount`, and `nextCursor`. Each notification is scoped to its recipient; read and handled timestamps are stored in SQL Server and are not cleared by the API. Notifications are retained and are not automatically deleted.

The server scans and materializes active Sales Manager notifications every 15 seconds, independently of feed requests. The first persisted notice for each event creates a durable `NotificationEmailOutbox` row in the same transaction; the unique event key prevents duplicate emails to the fixed recipient when multiple Manager accounts receive the same event. The outbox worker delivers in the background, records delivery state, and retries SMTP failures with exponential backoff capped at 30 minutes between attempts, so an API response does not wait for SMTP. Retries continue until the SMTP server accepts the message; SMTP acceptance is not proof that the message reached a recipient's Inbox, and a crash after SMTP acceptance but before marking the row sent can cause a duplicate delivery. The current destination is fixed at `khanghh@tranduchomes.com`; `SMTP_USER` is the sender address. Configure `ENABLE_REAL_EMAIL=true`, `SMTP_HOST=smtp.office365.com` (hostname only, no `https://`), `SMTP_PORT=587`, `SMTP_USER`, and `SMTP_PASS` through the Express API server environment or secret manager. Port 587 uses `secure: false` with required STARTTLS. If `ENABLE_REAL_EMAIL` is not `true` or either SMTP credential is missing, the worker pauses and logs `SMTP_NOT_CONFIGURED` with presence booleans and the names of missing settings; secret values are never logged, and queued outbox rows remain pending. With the gate enabled and credentials present, the API starts without waiting for `transporter.verify()` and logs its result asynchronously. The company logo is embedded inline as a base64-encoded MIME attachment referenced by a CID in the HTML body. Do not commit populated environment files. The outbox migration must be applied before deploying this version.

The reusable `sendEventNotification(subject, htmlContent, toEmail?, attachments?)` helper lives in `src/server/services/notificationEmail.ts`. RFQ event handlers should continue to persist notifications and enqueue mail transactionally; they must not call SMTP with `await` inside the request path or bypass the outbox. The background worker calls the helper and catches delivery failures to schedule retries. Use direct fire-and-forget only for non-critical events that do not require durable retry.

The duplicate-reminder endpoint is limited to Sales Managers and auto-approved quotations that are not market-closed as `WIN` or `LOST`. It sends one fixed in-app reminder to the quotation creator, stores the manager actor ID, and is idempotent for that quotation/comparison pair. It does not send an email to the creator or modify approval/deal status.

### Sales pricing source of truth

The Sales UI loads selectable profiles and product specifications from `GET /api/v1/quotations/product-profiles`. Product specifications and their active `ProductSpecificationCostingProfile` links are read from SQL Server; the runtime endpoint does not parse Excel or use the static mock JSON as catalog or price data. Workbook parsing is restricted to the dry-run/import workflow and tests.

Runtime quote calculation consumes active `ProductCostingProfile` rows and SQL-backed specification mappings. The Excel parser in `src/server/services/costingWorkbook.ts` is used by import tooling and tests only; quotation routes do not import it. `sourceWorkbook`, worksheet, and row fields are retained as audit provenance and do not select runtime pricing logic.

This runtime boundary does not mean the Excel migration is complete: `scripts/import-costing-workbooks.ts` and its reviewed eligibility manifest currently cover only the first three of the four approved 3012 costing workbooks, and installation-material sheets are not represented in the costing-profile import. Do not describe the full Excel source set as migrated until those records are modeled, reviewed, and verified in SQL.

`POST /api/v1/quotations/calculate` resolves a TDSW selection by exact SQL product code, category, thickness, finished width, selected length, finishing option, active mapping, and profile version. Surface is optional and is not a pricing key; if supplied, it must be a catalog value for the selected product code and exact dimensions, regardless of selected treatment. All valid surface choices share the same exact costing mapping. Product application is not a Sales input or a pricing requirement. A missing price match returns `UNCONFIGURED`; multiple active profiles return `AMBIGUOUS_PROFILE`. No workbook, nearest-profile, demo-price, or frontend-supplied price fallback is used. `POST /api/v1/quotations/create` recalculates through the same SQL path and saves the specification source/version, costing profile/version, selected dimensions, and calculated price as a quotation snapshot. The legacy `/api/products/calculate` and `/api/rfq/calculate` PriceBank calculator routes return `410 Gone`; Sales pricing must use the quotation endpoints.

`npm run db:import-product-specifications` is a read-only dry-run by default. Apply requires the reviewed workbook SHA-256 and active distinct System Admin/Technical Manager/Pricing Manager identities. Normally it also requires a verified backup reference and the approved `DTHPortal_PricingDev` target. The explicit `--approved-company-target-no-backup` fast-track is restricted to `tdhportalvm/DTHPortal` and must only be used with explicit operator authorization; it was used for the authorized 2026-12-30 deployment.

The Sales Manager quotation list and dashboard aggregates include all quotations created in the Sales department, regardless of `assignedManagerId` or each Sales user's `managerId`. Quotation-level financial details remain masked for Sales Manager.

Quotation revisions and `WON`/`LOST` deal updates are creator-only mutations: the API accepts them from the Sales Staff user who created the quotation and rejects Sales Manager attempts to change another user's quotation. Sales Manager retains department-wide read access and the separately assigned approval workflow.

Recording a `WON` or `LOST` outcome closes the active workflow stage and marks the quotation complete. The `POST /api/v1/quotations/:id/revise` endpoint and other quotation mutation endpoints return HTTP 409 for either final status. Read endpoints and authorized PDF export remain available. Rejecting an approval sets `REJECTED`, closes its active stage/SLA, and does not set the commercial `LOST` outcome; no extra action is needed when no revision is required.

Quotation create and revision requests may include `customerNotes` and `items[].notes` (up to 500 characters each). These are customer-facing text, preserved in the quotation snapshot and shown in quotation details and exported PDFs; they do not participate in pricing.

Quotation mutations keep `approvalStatus` separate from market `dealStatus`. Deal updates use `POST /api/v1/quotations/:id/deal` with `status: "PENDING" | "WIN" | "LOST"`; only the Sales Staff creator may update it, and `LOST` requires a reason. Changes are confirmed by the client and recorded in `RfqStatusLog`. `WIN` and `LOST` are final.

Quotation requests may provide `items[].lineDiscountPercent`, `orderDiscountPercent`, `quotationFeesVnd`, `discountReason`, `vatRate`, `internalNotes`, customer-facing notes, `salesTerms`, `paymentTermsReason`, and `salesTermsPresetId`. The UI displays a business multiplier ratio (`1.00` is system price; `0.90` is 10% lower; `1.10` is 10% higher), while the legacy `lineDiscountPercent` and `orderDiscountPercent` fields carry a percentage adjustment: `0` means system price, positive values lower the price, and negative values raise it. The mapping is `adjustment = (1 - multiplier) * 100`; the API rejects adjustments of 100% or more because they would make the quoted price zero or negative. Any adjustment other than zero requires `discountReason`. Any line-level reduction requires Sales Manager review even when other factors offset it; Executive triggers retain precedence. `quotationFeesVnd` is one non-negative, manually entered VND amount; it is not split into calculated fee categories and does not change item unit prices. The order adjustment applies to item subtotals plus this fee before VAT, and the resulting pre-VAT total (including fees) is used for approval thresholds. Internal notes are excluded from customer PDF/Excel exports and hidden from unauthorized roles. Sales Manager approval may include `discountChanges` containing the order adjustment, each item's ID and line adjustment, and the reason; the server recalculates totals and routes the adjusted quotation to Executive when required.

Sales commercial-term templates are managed through `GET/POST /api/v1/quotations/terms-presets`, `PUT/DELETE /api/v1/quotations/terms-presets/:id`, and `POST /api/v1/quotations/terms-presets/:id/prefer`. Templates store reusable commercial clause text and validity, not payment percentages. The advance and remaining payment percentages are set per quotation; `deposit2Percent` is derived as `100 - deposit1Percent` and no third installment is accepted. The list response includes `preferredPresetId` and `isPreferred`; template ownership is restricted to the authenticated Sales user. A template referenced by a saved quotation cannot be deleted. New and revised quotations always include the payment clause; `salesTerms.paymentTermsEnabled: false` is ignored. An advance below 50% requires `paymentTermsReason` and a Sales Manager review, unless a higher-priority approval route applies. Existing quotation snapshots retain their saved terms until revised.

On quotation creation, the server compares normalized customer names with prior quotations that are not closed as `WIN` or `LOST`, using a similarity threshold of 85%. It then matches distinct items using exact product codes where available and fuzzy item-code/description similarity of at least 85%; if dimensions are available on both items, all dimensions must match exactly. At least 80% item coverage from one prior quotation is required. The match, including a per-item comparison list (`itemMatches`) with unmatched rows, is stored as `duplicateWarning` in the internal snapshot and creates a priority notification for the responsible Sales Manager. The warning itself does not alter approval routing; if no active Sales Manager can receive it, creation returns HTTP 409 rather than losing the alert.

## 2. Database ID Format

Database primary keys and foreign keys are SQL Server `BIGINT`. The API returns these values as decimal strings (for example, `"9223372036854775807"`), and clients must keep them as strings rather than converting them to JavaScript `Number`. Route parameters and ID fields sent in request bodies should also use decimal strings.

## 3. Sample Response Payload (Data Masking Demonstrated)

### 3.1 Request from `SALES_STAFF` or `SALES_MANAGER`
```json
{
  "rfq_code": "TDSW-2026-0008",
  "customer_name": "Sunrise Sportsgear Project",
  "product_category": "Flooring",
  "spec_type": "2_LAYER",
  "area_sqm": 150.0,
  "proposed_price_vnd": 1310000,
  "total_order_value": 196500000,
  "quote_version": "v1.0",
  "approval_status": "AUTO_APPROVED",
  "sla_status": "GREEN"
}
```
*(Notice `calculated_factory_cost` and `gross_margin_percent` are completely stripped).*

### 3.2 Request from `PRICING_MANAGER` or `EXECUTIVE`
```json
{
  "rfq_code": "TDSW-2026-0008",
  "customer_name": "Sunrise Sportsgear Project",
  "product_category": "Flooring",
  "spec_type": "2_LAYER",
  "area_sqm": 150.0,
  "calculated_factory_cost": 709120,
  "proposed_price_vnd": 1310000,
  "gross_margin_percent": 35.0,
  "ebit_percent": 18.0,
  "total_order_value": 196500000,
  "quote_version": "v1.0",
  "approval_status": "AUTO_APPROVED",
  "sla_status": "GREEN"
}
```

## 4. Customer-Facing Currency and Delivery Settings

Sales quotation create/revision requests may include `quotationExportPresentation`:

```json
{
  "currency": "AUD",
  "exchangeRateVndPerUnit": 20500,
  "incoterm": "CIF Incoterms 2020",
  "destinationPort": "Vancouver, Canada",
  "freightVnd": 12000000,
  "insuranceVnd": 2500000,
  "otherCifFeesVnd": 0
}
```

`currency` accepts `VND`, `USD`, `AUD`, or `CAD`. VND/USD remain the internal pricing currencies; the server reads the USD/VND rate from the Pricing-managed `USD_VND_RATE` setting and pins it in the quotation snapshot at create/revision time. Clients cannot supply or override that rate. AUD/CAD rates are Sales-entered for that quotation only, in VND per one foreign-currency unit. The settings are stored in the existing quotation snapshot metadata; no database migration is needed. A missing USD rate or missing saved AUD/CAD rate prevents that currency export rather than using a guessed fallback.

The current Sales form accepts one manually entered `quotationFeesVnd` amount in VND. Incoterm and destination-port text are display-only and do not calculate or infer fees. The order multiplier applies to products plus this fee before VAT; the fee does not alter item unit prices, but its adjusted contribution is included in the pre-VAT approval value. PDF and Excel show one “Phụ phí (tạm tính)” line. Legacy saved category amounts are consolidated into that line when exported. Internal notes, factory costs, and margins are never passed to customer export services.

The legacy fee fields in `quotationExportPresentation` remain readable for saved quotations and integrations; the current Sales form uses `quotationFeesVnd` as one consolidated manual amount.

The customer export endpoints are `GET /api/v1/quotations/:id/export-pdf` and `GET /api/v1/quotations/:id/export-xlsx`. Without a `currency` query parameter they use the saved presentation settings. The TranDuc Homes logo, TD Shieldwood logo, and product reference images are bundled under `public/product-images/`; the company logo is sourced from `https://tranduchomes.com/wp-content/uploads/2023/05/Logo_TDH_315.png`, and the product images were extracted from `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx`. Runtime exports use these source-controlled assets and do not read external URLs or the workbook. Product images are mapped by catalog code for retrieval but are illustrative representatives of their product groups, not depictions of exact dimensions or configurations; legacy item snapshots resolve their saved profile's BOM catalog code before lookup, and unmatched codes are not guessed.

The Sales UI selects the bundled illustrative image group from the chosen product category and the `INT_`/`OUT_` source asset families. This gallery is independent of costing profiles and database catalog codes. The authenticated `GET /api/v1/quotations/product-profile-image?code=<catalog-product-code>` endpoint remains available for code-based integrations and returns a bundled image mapped to that catalog code, or `404` when no image is mapped.

Excel preserves each line's system base price, business multiplier and signed price difference, and final unit/line totals. The PDF follows the official form's compact columns and shows final unit price and line total, without exposing the system base price or price-adjustment breakdown. Its summary reflects all factors in the material total, then shows estimated fees, pre-VAT total, VAT, and payable total. Both formats show thickness (mm), width (mm), and length (m), converting stored length in millimeters only for display.
