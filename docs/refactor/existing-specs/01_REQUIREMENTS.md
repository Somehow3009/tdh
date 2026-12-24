# 01. SYSTEM REQUIREMENTS SPECIFICATION (FR & NFR)

## 1. Functional Requirements (FR)

### FR-001: Hierarchical RBAC & Multi-Tenant Security (7 Roles)
- System MUST enforce 7 distinct roles: `SALES_STAFF`, `SALES_MANAGER`, `TECH_STAFF`, `TECH_MANAGER`, `PRICING_STAFF`, `PRICING_MANAGER`, `EXECUTIVE`.
- System MUST isolate data: `SALES_STAFF` can only view their own created RFQs. `SALES_MANAGER` can view all RFQs within the Sales department, independent of individual reporting-line or assignment fields.
- Only `SALES_STAFF` may create a new quotation. Only the creating Sales Staff user may revise that quotation or record its `WON`/`LOST` outcome. `WON` and `LOST` quotations are final and read-only; no quotation or workflow mutations are allowed afterward. `SALES_MANAGER` may view Sales-department quotations and retains review, assignment, and approval permissions, but cannot edit another user's quotation or record its deal outcome.
- Server-side Data Masking MUST strip `calculated_factory_cost`, `wood_yield_factor`, and `gross_margin_percent` from quotation-level API payloads delivered to `SALES_STAFF` or `SALES_MANAGER`. The Sales Manager dashboard may return only aggregated Sales-department gross-margin and EBIT trends.

### FR-002: Dual-Flow Data Management (Direct vs. Delegated Approval)
- Managers (`TECH_MANAGER`, `PRICING_MANAGER`) MUST have permission to directly create, edit, and activate `Price_Bank` and `Technical_Norms` without approval (`status = ACTIVE`).
- Staff (`TECH_STAFF`, `PRICING_STAFF`) proposals MUST be saved as `DRAFT` or `PENDING_APPROVAL` until reviewed and approved by their respective Manager.

### FR-003: Sales e-Form Portal & Parametric Calculation
- Sales MUST be able to select TDSW product category, structure type (2-layer, 3-layer, Solid), wood species (Ash, Oak, Thermo Pine), sub-frame package (VTP1–VTP6), area (m²), and Sales Multiplier.
- System MUST calculate Factory Cost and Proposed Price instantly (< 1.0s) using active `Price_Bank` and `Technical_Norms`.

### FR-004: Multi-Level Approval Workflow
- The single current approval policy MUST use actual Cost/Price Ratio, Sales Multiplier, and total order value for preview and persisted status.
- `AUTO_APPROVED`: Cost/Price Ratio <= 54.0%, Sales Multiplier >= 1.00, and total order value < 500,000,000 VND.
- `PENDING_SALES_MGR`: Cost/Price Ratio <= 54.0%, Sales Multiplier >= 0.95 and < 1.00, and total order value < 500,000,000 VND.
- `PENDING_EXEC`: Cost/Price Ratio > 54.0%, or Sales Multiplier < 0.95, or total order value >= 500,000,000 VND.

### FR-005: Non-intrusive Workflow Reminders
- The notification center MUST provide neutral reminders when an RFQ needs attention.
- Reminders MUST NOT display a countdown, traffic-light status, overdue wording, or disruptive toast.
- Internal stage deadlines and routing rules remain unchanged.
- Notifications MUST be stored per recipient in SQL Server, deduplicated by source event, and retained after reading or handling; there is no automatic deletion.
- Recipients MUST be able to mark notifications read or handled, and see those changes across devices.

### FR-006: Two-Tier Version Control
- Quotation Versions (`v1.0` .. `v10.0`): Tracked per RFQ as Sales/Customer revises project specs.
- Master Norms / Price Versions (`price_v2026.1`, `norm_v2026.1`): Published by Managers. Existing quotes remain pinned to their creation-time version unless explicitly re-calculated.

### FR-007: Document Export (Form KD-QT01-F03)
- System MUST generate downloadable PDF and Excel quotes conforming to Tran Duc ISO Form KD-QT01-F03.
- Exported documents for Sales MUST NOT contain factory cost or margin breakdowns.

### FR-008: Admin Portals & Executive Dashboard
- Pricing Manager Portal: Manage USD Exchange Rate, raw material prices, VTP packages, Margin Override.
- Technical Manager Portal: Manage wood yield factors, glue norms, paint area factors.
- Executive Dashboard: Real-time Group-level KPIs (Total Quotes, Average Margin %, Pending Approvals).

## 2. Non-Functional Requirements (NFR)

### NFR-001: Performance
- Calculation Engine latency: < 100ms.
- API Response time: < 500ms.
- PDF Export generation: < 2.0s.

### NFR-002: Security
- Passwords hashed using `bcrypt` (salt rounds ≥ 10).
- Authentication via JWT signed tokens with role claims.
- Mandatory Server-Side Data Masking Middleware.

### NFR-003: Reliability & Data Integrity
- Database transaction isolation for quote versioning and status transitions.
- Audit Logging: All price edits, norm edits, and approvals logged with timestamp, user ID, role, and prior/new values.
