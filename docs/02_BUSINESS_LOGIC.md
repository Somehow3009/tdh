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

### 1.3 Quotation Discounts, VAT, and Deal Status
- Line subtotal = rounded quoted unit price after line discount × quantity. The line discount is applied before the order discount.
- Pre-tax total = sum of line subtotals after line discounts, then apply the order-level discount once.
- Payable total = discounted pre-tax total × (1 + VAT). VAT choices are 0%, 8% (default), and 10%.
- Any positive line or order discount requires a Sales-provided `discountReason`. Sales Manager discount edits are saved in the version history and discount audit; if the revised price requires Executive review, route it to Executive instead of approving it.
- The customer quotation uses the five clauses in `docs/qa/BAANG BAO GIA.pdf`. Clauses 1, 2, 4, and 5 are fixed; only clause 3 (payment conditions) may be omitted per quotation. The standard payment schedule has two stages: advance at contract signing and the remaining amount before delivery. The second percentage is always `100% - advance`; a third payment stage is not supported.
- An advance of 40% or more does not require separate Sales Manager approval under the payment rule. An advance below 40% requires a Sales Manager review and a distinct `paymentTermsReason`; this does not bypass other Cost/Price, discount, or order-value approval rules.
- Internal approval is stored in `approvalStatus`. Market outcome is stored separately in `dealStatus`: `PENDING`, `WIN`, or `LOST`. A newly approved quotation starts at `PENDING`; `LOST` requires `lostReason`. Deal changes are confirmed and recorded in the status log. `WIN` and `LOST` are final.
- Before saving an RFQ, normalize customer names (case, accents, and punctuation) and compare them with prior quotations using the greater of normalized edit-distance and token-Dice similarity. Candidate customer similarity must be at least 85%. Match distinct quotation items using exact product codes where available, with fuzzy item-code/description similarity of at least 85%; when both items provide all three dimensions, dimensions must match exactly. If at least 80% of the new quotation's distinct items match one prior quotation, persist a duplicate-warning flag and send a priority notification to the responsible Sales Manager. The warning does not change approval routing; if no active Sales Manager can receive it, return HTTP 409 rather than silently dropping the alert.
- Line-item discounts use increments of 0.1 percentage point (one decimal place), consistently enforced by Sales inputs and the quotation API. Order-level discounts retain their existing precision.

### 1.4 Standard Commercial Terms and Payment Approval
- Use the five numbered terms from the official quotation form in customer-facing PDF and Excel outputs. Quote validity remains 30 days in the document header and is not appended to the delivery clause.
- Personal term presets store a reusable two-stage payment split only. They cannot change company clauses. The e-form defaults to 50% / 50%; Sales may select another saved split, enter a custom advance percentage, or omit clause 3 for that quotation.
- If clause 3 is included and the advance is below 40%, require a separate reason and route an otherwise auto-approved quotation to `PENDING_SALES_MGR`. Preserve higher-priority Executive/technical routes and require the reason even when another approval trigger already exists.

### 1.5 GLT Quantity for Current Profiles
- Current selectable GLT profiles have a physical length of 1,000 mm and a price unit of `M`. Sales enters a whole-number quantity in meters, not an area in m²; for these current profiles, that value is numerically equal to the count of 1 m segments.
- For these profiles, 1 segment equals 1 linear meter, so the subtotal remains `unit price per meter × quantity in meters`; for example, a quantity of 5 m corresponds to five current segments.
- This equivalence applies only to the current 1,000 mm GLT profiles. A different length must not reuse the piece-count interpretation without an explicit unit and conversion rule.
- The current R1 customer price sheets use `M2`; display this as `m²`. The GLT customer price sheet uses `M`; display this as `m`. Keep source units unchanged for calculations and audit.

### 1.6 Customer-Facing Quotation Notes
- Sales may add one general note for the whole quotation and a separate note for each item. Both are customer-facing and are included in the quotation detail and PDF.
- Notes are optional, limited to 500 characters each, and must not affect price calculation or approval thresholds.
- Internal notes are stored separately and are restricted to Sales Staff, Sales Manager, and Technical roles. They must never appear in customer-facing PDF or Excel exports.

## 2. Multi-Level Approval Business Rules

| Trigger Condition | Required Approver | Action / Status |
| :--- | :--- | :--- |
| Cost/Price <= 54%, multiplier >= 1.00, and order value before VAT < 500M VND | None | AUTO_APPROVED |
| Cost/Price <= 54%, multiplier >= 0.95 and < 1.00, and order value before VAT < 500M VND | Sales Manager | PENDING_SALES_MGR |
| Cost/Price > 54%, multiplier < 0.95, or order value before VAT >= 500M VND | Executive | PENDING_EXEC |
| Payment clause included and advance < 40% | Sales Manager | PENDING_SALES_MGR (unless another approval route takes precedence) |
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

The current application uses one approval decision based on Cost/Price, Sales Multiplier, total order value before VAT, and (when clause 3 is included) the advance-payment threshold:

| Condition | Persisted approval status |
|---|---|
| Cost/Price <= 54%, multiplier >= 1.00, and order value before VAT < 500,000,000 VND | `AUTO_APPROVED` |
| Cost/Price <= 54%, multiplier >= 0.95 and < 1.00, and order value before VAT < 500,000,000 VND | `PENDING_SALES_MGR` |
| Cost/Price > 54%, multiplier < 0.95, or order value before VAT >= 500,000,000 VND | `PENDING_EXEC` |
| Clause 3 included and advance below 40% | `PENDING_SALES_MGR`, unless the pricing policy already requires Executive approval |

An advance of 40% or more creates no payment-specific Sales Manager trigger. When the BOM and costing are ready, an RFQ requiring Sales Manager approval is handed directly to Sales, just as an Executive exception is handed directly to Executive. RFQs that need Technical/BOM review start in Technical; Technical completion hands them to Pricing, where the approval policy and payment threshold are both evaluated before routing. A `PENDING_SALES_MGR` approval status alone does not mean that Sales Manager action is available while an earlier stage is active; the approval queue, action controls, and notification are available only when the current stage is `SALES`. The older dual-approval status `PENDING_PRICING_AND_EXEC` remains supported for existing RFQs, but new policy decisions do not assign it.

Quotation ownership is preserved for downstream changes: only the Sales Staff user who created a quotation may revise it or record its `WON`/`LOST` outcome. Sales Managers can view the whole Sales department and use their assigned review/approval workflow, but cannot revise another user's quotation or change its deal outcome.

Recording a `WON` or `LOST` outcome closes the active workflow stage and marks the quotation complete. It is then final and read-only: no revision, re-pricing, approval, stage, SLA, or lock-state mutations are allowed; role-authorized detail, version-history, and PDF viewing remain available.
