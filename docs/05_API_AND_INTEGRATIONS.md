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
