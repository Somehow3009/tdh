# 08. TESTING & ACCEPTANCE MATRIX

## 1. Benchmark Test Cases (TDSW Products)

| Case ID | Product Specs | Inputs | Expected Factory Cost | Expected Customer Price | Tolerance |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-001** | Oak 2-Layer Flooring | 13x100x600mm, Poplar Core, 150 m² | ~709,000 VND/m² | 1,310,000 VND/m² | 0% (Exact) |
| **TC-002** | Ash 2-Layer Flooring | 12x100x1200mm, Thermo Core, 150 m² | ~628,000 VND/m² | 1,160,000 VND/m² | 0% (Exact) |
| **TC-003** | Ash 2-Layer Flooring (R1) | 18x115x1200mm, `Ván nền H4`, 150 m² | 611,000 VND/m² | 1,142,000 VND/m² (unfinished) | 0% (Exact) |
| **TC-004** | Solid Ash Thermo Flooring | 12x90x1200mm, Solid Ash, 150 m² | ~765,000 VND/m² | 1,420,000 VND/m² | 0% (Exact) |
| **TC-005** | Decking Outdoor + VTP1 | 27mm Thermo Pine + VTP1 Frame | Per Price Bank EXW | EXW Price + VTP1 | 0% (Exact) |

## 2. Security Data Masking Acceptance Criteria
- **Pass Condition:** Inspection of HTTP network responses for `SALES_STAFF` and `SALES_MANAGER` roles reveals ZERO instances of `calculated_factory_cost`, `wood_yield_factor`, or `gross_margin_percent`.

## 3. R1 Oak Length and Price Regression
These values are the unfinished prices parsed from `2- Van san trong nha_R1.xlsx` and must remain paired with their source row codes. In particular, `1.2.1`–`1.2.3` are three lengths of 18×115 mm Oak, not three configurations of one length.

| Source row | Expected dimensions (mm) | Expected price (VND/m²) |
| :--- | :--- | ---: |
| 1.2.1 | 18×115×1200 | 1,316,000 |
| 1.2.2 | 18×115×1500 | 1,389,000 |
| 1.2.3 | 18×115×1800 | 1,426,000 |
| 1.2.4 | 18×145×1200 | 1,342,000 |
| 1.2.5 | 18×145×1500 | 1,415,000 |
| 1.2.6 | 18×145×1800 | 1,523,000 |

TC-001, TC-002, TC-004, and TC-005 are retained as legacy benchmark cases; validate their specifications and prices against the corresponding current source workbook before treating them as current catalog acceptance values.

## 4. Workbook Dimension and Sales Catalog Guardrails
- Formula results in `Dài/m2` must remain source/audit metadata and must never populate physical `lengthMm`; blank or formula-derived catalog length stays `NULL`.
- A literal physical flooring length (for example, 1200 mm) must remain available even when the worksheet header is `Dài/m2`.
- Legacy workbook profiles remain readable for existing RFQs and revisions, but are not selectable or creatable in new automatically priced Sales quotations.
- Workbook import without `--apply` must not write database rows and must show per-record changes; apply requires a backup reference and active System Admin/Pricing Manager identities, plus Technical Manager approval for profile changes.
- Applied profile changes must include before/after fields, source location, import batch, backup reference, actor, and both approver identities in `ProductCostingProfileAudit`.

## 5. Notification Persistence Acceptance
- A notification created for one recipient is not visible to another recipient.
- Re-reading the notification feed does not create duplicate rows for the same recipient and source event.
- Marking a notification read or handled persists across sessions/devices; handled notifications remain available in full history.
- The feed can paginate older notifications and does not automatically delete notification records.

## 6. Quotation History and Read-Only Acceptance
- History tables default to 10 rows, offer 10/20/50 rows per page, and use no height-limited vertical table scrolling.
- Quotation history fits desktop content width without horizontal scrolling; at narrow viewport widths, only the table container scrolls horizontally. Money, dates, quantities, statuses, and action buttons remain aligned.
- Sales may save and revise general and per-item customer notes; the notes reappear in saved details and the customer PDF without changing calculated prices.
- Customer-facing quotation tables render quantity and unit separately, displaying workbook codes `M2` and `M` as `m²` and `m`; current 1,000 mm GLT profiles use whole-number quantities in meters.
- `WON` and `LOST` quotations expose view/history and authorized PDF actions but no mutation action. Revision and other mutation APIs return HTTP 409 for either final status.
- Sales quote details use a wide desktop dialog, display all line items, and keep monetary values on one line.
- Multi-item discount totals apply line discounts first, then order discount, then VAT (0%, 8%, or 10%); positive discounts require a reason. Sales Manager edits are audited and re-evaluated for Executive routing.
- Per-line discount fields accept 0.1% increments and reject values with finer precision through the API. Sales inputs and Sales Manager approval controls use the same precision.
- A Sales user can create/edit personal two-stage payment-split presets, designate one preferred preset, and cannot delete a preset already referenced by a saved quotation. The official five-clause order is preserved in PDF/Excel; only clause 3 can be omitted. Verify 50/50 default, complementary second installment, no third installment, and omission of clause 3 from exports when disabled.
- An advance below 40% with clause 3 enabled requires a reason and routes an otherwise auto-approved quotation to Sales Manager; 40% does not add that route. Verify this for single-item, multi-item, and revision flows, and verify that other approval triggers remain in force.
- Sales Manager and Executive approval details show each item's base price, line discount percent and amount, discounted line total, then the order-discount percent and amount, VAT, and payable total. The discount reason is visible; factory cost/margin masking for Sales Manager remains intact.
- Duplicate matching normalizes Vietnamese accents and punctuation, tolerates small customer/item text variations at 85% similarity, requires at least 80% distinct-item coverage, and does not fuzzy-match items whose known dimensions differ. Alerts go to the responsible active Sales Manager and do not alter approval routing.
- Internal notes remain available only to authorized internal roles and never appear in customer PDF/Excel files. `approvalStatus` remains an internal approval state while `dealStatus` reports `PENDING`, `WIN`, or `LOST`; market outcome updates do not overwrite approval state.
- In Sales selectors, exactly one eligible option—including thickness, width, and length—is selected by default; a still-valid manual choice is preserved, and zero or multiple choices remain unresolved. A sole supported finishing option may be selected only after exact standard dimensions are resolved. Product-name/dimension conflicts must not be silently overridden.
- Customer PDF and Excel exports include the TD ShieldWood logo and exact-code-matched product imagery from the specification workbook. Unmatched or ambiguous product codes must not receive guessed images.
- Customer exports accept VND, USD, AUD, and CAD. USD uses the quotation's Pricing-managed VND/USD rate; AUD/CAD use the quotation's saved Sales-entered VND-per-unit rate and reject missing/non-positive rates.
- CIF delivery charges are entered in VND, rendered as separate export lines, converted to the selected presentation currency, included in the exported VAT/payable total, and excluded from product unit prices and approval routing.
- Customer Excel export is available alongside PDF preview/download. Customer-facing outputs contain no internal notes, factory costs, or margin values.
