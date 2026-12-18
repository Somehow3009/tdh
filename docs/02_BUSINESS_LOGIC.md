# 02. BUSINESS LOGIC & COSTING ALGORITHMS

## 1. Core Parametric Costing Engine Formulas

### 1.1 Factory Cost Calculation (Giá Vốn Xưởng)
$$\text{Factory Cost per m}^2 = C_{\text{wood}} + C_{\text{glue}} + C_{\text{paint}} + C_{\text{vtp}} + C_{\text{thermo}} + C_{\text{H3}} + C_{\text{pack}} + C_{\text{labor}} + C_{\text{overhead}}$$

Where:
- $C_{\text{wood}} = (\text{Thickness (m)} \times \text{Wood Yield Factor}) \times \text{Raw Wood Price (VND/m}^3\text{)}$
  - Veneer face (3mm): Yield Factor = **3.20**
  - Thermo Pine Core (10mm): Yield Factor = **1.50**
  - Solid Ash (12mm/18mm): Yield Factor = **2.00**
  - Poplar Plywood Core (9mm): Yield Factor = **1.03**
- $C_{\text{glue}} = \text{Glue Norm (kg/m}^2\text{)} \times \text{Glue Price (VND/kg)}$
  - EPI 1922 Glue: Norm = **0.33 kg/m²** @ 32,300 VND/kg
  - PRF Glue: Norm = **10–13 kg/m³** @ 229,500 VND/kg
- $C_{\text{labor}} = 7.5\% \times (C_{\text{wood}} + C_{\text{glue}} + C_{\text{paint}})$
- $C_{\text{overhead}} = 3.5\% \times (C_{\text{wood}} + C_{\text{glue}} + C_{\text{paint}})$

### 1.2 Proposed Customer Price (Giá Bán Đề Xuất)
$$\text{Proposed Price per m}^2 = \left( \frac{\text{Factory Cost per m}^2}{0.540} \right) \times \text{Sales Multiplier}$$

- **Financial Ratios:** Cost/Price Ratio = **54.0%**, Gross Margin = **35.0%**, EBIT = **18.0%**.
- **Rounding Rule:** Price per m² is rounded to the nearest **5,000 VND**.
- **Total Order Value:** $\text{Total Value} = \text{Proposed Price per m}^2 \times \text{Area (m}^2\text{)}$. For multi-item quotations, this is the sum of item subtotals.
- **Approval threshold:** Compare total order value before VAT with the configured Executive threshold. VAT is calculated and shown separately; it does not change the approval level.

### 1.3 GLT Quantity for Current Profiles
- Current selectable GLT profiles have a physical length of 1,000 mm and a price unit of `M`. Sales enters a whole-number quantity in meters, not an area in m²; for these current profiles, that value is numerically equal to the count of 1 m segments.
- For these profiles, 1 segment equals 1 linear meter, so the subtotal remains `unit price per meter × quantity in meters`; for example, a quantity of 5 m corresponds to five current segments.
- This equivalence applies only to the current 1,000 mm GLT profiles. A different length must not reuse the piece-count interpretation without an explicit unit and conversion rule.
- The current R1 customer price sheets use `M2`; display this as `m²`. The GLT customer price sheet uses `M`; display this as `m`. Keep source units unchanged for calculations and audit.

### 1.4 Customer-Facing Quotation Notes
- Sales may add one general note for the whole quotation and a separate note for each item. Both are customer-facing and are included in the quotation detail and PDF.
- Notes are optional, limited to 500 characters each, and must not affect price calculation or approval thresholds.

## 2. Multi-Level Approval Business Rules

| Trigger Condition | Required Approver | Action / Status |
| :--- | :--- | :--- |
| Cost/Price <= 54%, multiplier >= 1.00, and order value before VAT < 500M VND | None | AUTO_APPROVED |
| Cost/Price <= 54%, multiplier >= 0.95 and < 1.00, and order value before VAT < 500M VND | Sales Manager | PENDING_SALES_MGR |
| Cost/Price > 54%, multiplier < 0.95, or order value before VAT >= 500M VND | Executive | PENDING_EXEC |
| Staff submits Price / Norm update | Respective Manager | PENDING_APPROVAL |
| Manager updates Price / Norm directly | Self (Direct Publish) | ACTIVE |

## 3. End-to-End Workflow Diagram
```

[Sales Staff creates RFQ] ──► [System calculates Cost & Price]
                                         │
                   ┌─────────────────────┴─────────────────────┐
                   ▼                                           ▼
      [Multiplier = 1.0 (Standard)]              [Multiplier < 1.0 (Discount)]
                   │                                           │
          [Auto-Approved]                             [Submit to Sales Manager]
                   │                                           │
                   │                                ┌──────────┴──────────┐
                   │                                ▼                     ▼
                   │                            [Approved]           [Rejected]
                   │                                │                     │
                   └────────────────────────────────┼─────────────────────┘
                                                    ▼
                                     [Export Quote Form KD-QT01-F03]
```


## 4. Approval Policy and Stage Status (Current Application Policy)

The current application uses one approval decision based on Cost/Price, Sales Multiplier, and total order value before VAT:

| Condition | Persisted approval status |
|---|---|
| Cost/Price <= 54%, multiplier >= 1.00, and order value before VAT < 500,000,000 VND | `AUTO_APPROVED` |
| Cost/Price <= 54%, multiplier >= 0.95 and < 1.00, and order value before VAT < 500,000,000 VND | `PENDING_SALES_MGR` |
| Cost/Price > 54%, multiplier < 0.95, or order value before VAT >= 500,000,000 VND | `PENDING_EXEC` |

When the BOM and costing are ready, an RFQ requiring Sales Manager approval is handed directly to Sales, just as an Executive exception is handed directly to Executive. RFQs that need Technical/BOM review start in Technical; Technical completion hands them to Pricing, where the approval policy is recalculated before routing to Sales Manager or Executive. The existing `AUTO_APPROVED` route is unchanged. A `PENDING_SALES_MGR` approval status alone does not mean that Sales Manager action is available while an earlier stage is active; the approval queue, action controls, and notification are available only when the current stage is `SALES`. The older dual-approval status `PENDING_PRICING_AND_EXEC` remains supported for existing RFQs, but new policy decisions do not assign it.

Quotation ownership is preserved for downstream changes: only the Sales Staff user who created a quotation may revise it or record its `WON`/`LOST` outcome. Sales Managers can view the whole Sales department and use their assigned review/approval workflow, but cannot revise another user's quotation or change its deal outcome.

Recording a `WON` or `LOST` outcome closes the active workflow stage and marks the quotation complete. It is then final and read-only: no revision, re-pricing, approval, stage, SLA, or lock-state mutations are allowed; role-authorized detail, version-history, and PDF viewing remain available.
