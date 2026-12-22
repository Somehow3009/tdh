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

Notification responses include `unreadCount`, `totalCount`, and `nextCursor`. Each notification is scoped to its recipient; read and handled timestamps are stored in SQL Server and are not cleared by the API. Notifications are retained and are not automatically deleted.

The Sales Manager quotation list and dashboard aggregates include all quotations created in the Sales department, regardless of `assignedManagerId` or each Sales user's `managerId`. Quotation-level financial details remain masked for Sales Manager.

Quotation revisions and `WON`/`LOST` deal updates are creator-only mutations: the API accepts them from the Sales Staff user who created the quotation and rejects Sales Manager attempts to change another user's quotation. Sales Manager retains department-wide read access and the separately assigned approval workflow.

Recording a `WON` or `LOST` outcome closes the active workflow stage and marks the quotation complete. The `POST /api/v1/quotations/:id/revise` endpoint and other quotation mutation endpoints return HTTP 409 for either final status. Read endpoints and authorized PDF export remain available.

Quotation create and revision requests may include `customerNotes` and `items[].notes` (up to 500 characters each). These are customer-facing text, preserved in the quotation snapshot and shown in quotation details and exported PDFs; they do not participate in pricing.

Quotation mutations keep `approvalStatus` separate from market `dealStatus`. Deal updates use `POST /api/v1/quotations/:id/deal` with `status: "PENDING" | "WIN" | "LOST"`; only the Sales Staff creator may update it, and `LOST` requires a reason. Changes are confirmed by the client and recorded in `RfqStatusLog`. `WIN` and `LOST` are final.

Quotation requests may provide `items[].lineDiscountPercent`, `orderDiscountPercent`, `discountReason`, `vatRate`, `internalNotes`, customer-facing notes, `salesTerms`, `paymentTermsReason`, and `salesTermsPresetId`. Any positive line/order discount without a `discountReason` is rejected. Internal notes are excluded from customer PDF/Excel exports and hidden from unauthorized roles. Sales Manager approval may include `discountChanges` containing an order discount, each item's ID and line discount, and the discount reason; the server recalculates totals and routes the adjusted quotation to Executive when required.

Sales terms presets are managed through `GET/POST /api/v1/quotations/terms-presets`, `PUT/DELETE /api/v1/quotations/terms-presets/:id`, and `POST /api/v1/quotations/terms-presets/:id/prefer`. Presets store only the two-stage payment split; all other commercial clauses are fixed to the five clauses in `docs/qa/BAANG BAO GIA.pdf`. The list response includes `preferredPresetId` and `isPreferred`; preset ownership is restricted to the authenticated Sales user. A preset referenced by a saved quotation cannot be deleted. Sales quotation requests may select `SYSTEM_DEFAULT`, a personal payment-split preset ID, or `CUSTOM` for a quotation-only split. `salesTerms.paymentTermsEnabled` controls whether clause 3 is included; when enabled, `deposit2Percent` is derived as `100 - deposit1Percent` and no third installment is accepted. An advance below 40% requires `paymentTermsReason` and a Sales Manager review, unless a higher-priority approval route applies. The selected terms, optional-clause state, and payment reason remain pinned in the quotation snapshot.

On quotation creation, the server compares normalized customer names with prior quotations using a similarity threshold of 85%. It then matches distinct items using exact product codes where available and fuzzy item-code/description similarity of at least 85%; if dimensions are available on both items, all dimensions must match exactly. At least 80% item coverage from one prior quotation is required. The match is stored as `duplicateWarning` in the internal snapshot and creates a priority notification for the responsible Sales Manager. The warning itself does not alter approval routing; if no active Sales Manager can receive it, creation returns HTTP 409 rather than losing the alert.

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

Delivery fees are entered and stored in VND, shown as separate lines in customer PDF/Excel, and do not alter product unit prices or approval thresholds. The selected VAT rate still applies to the resulting quote total. Internal notes, factory costs, and margins are never passed to customer export services.

The customer export endpoints are `GET /api/v1/quotations/:id/export-pdf` and `GET /api/v1/quotations/:id/export-xlsx`. Without a `currency` query parameter they use the saved presentation settings. Product imagery and the logo are loaded from `docs/qa/2026_Bang quy cách TD SHIELDWOOD.xlsx`; images are associated by an exact product code in the workbook, and ambiguous/unmatched codes are not guessed.
