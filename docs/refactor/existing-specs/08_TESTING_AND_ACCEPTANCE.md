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
- The server scans and materializes active Sales Manager notifications every 15 seconds, independently of feed requests; the first notice for each event atomically creates one outbox row per fixed recipient, even if multiple Manager accounts receive that event. Verify the API does not wait for SMTP verification or delivery, successful messages transition to `SENT`, SMTP failures transition to `RETRY` with a future attempt time, and retries eventually mark the row `SENT`. Delivery is at-least-once: a process crash after SMTP acceptance but before the sent-state update can cause a duplicate; an SMTP acceptance does not prove Inbox delivery. Errors must not remove the in-app notification or block quotation workflow.
- For an open auto-approved quotation with a duplicate warning, Sales Manager can send one fixed in-app reminder to its creator. Verify the action records the manager actor, duplicate clicks do not create duplicate notices, the creator opens the quotation details from the notice, and approval/deal status remains unchanged. This reminder is not emailed to the creator.
- Marking a notification read or handled persists across sessions/devices; handled notifications remain available in full history.
- The feed can paginate older notifications and does not automatically delete notification records.

## 6. Quotation History and Read-Only Acceptance
- History tables default to 10 rows, offer 10/20/50 rows per page, and use no height-limited vertical table scrolling.
- Quotation history fits desktop content width without horizontal scrolling; at narrow viewport widths, only the table container scrolls horizontally. Money, dates, quantities, statuses, and action buttons remain aligned.
- Sales may save and revise general and per-item customer notes; the notes reappear in saved details and the customer PDF without changing calculated prices.
- Customer-facing quotation tables render quantity and unit separately, displaying workbook codes `M2` and `M` as `m²` and `m`; current 1,000 mm GLT profiles use whole-number quantities in meters.
- `WON` and `LOST` quotations expose view/history and authorized PDF actions but no mutation action. Revision and other mutation APIs return HTTP 409 for either final status.
- Sales quote details use a wide desktop dialog, display all line items, and keep monetary values on one line.
- Multi-item totals apply each item's business multiplier first, then the order multiplier, then VAT (0%, 8%, or 10%). A `1.00` multiplier preserves system price; `0.90` lowers it by 10%, and `1.10` raises it by 10%. Any factor other than `1.00` requires a reason. Sales Manager edits are audited and re-evaluated for Executive routing.
- A line multiplier below `1.00` requires Sales Manager review even when a markup on another line or an order-level adjustment offsets it; Executive triggers still take precedence.
- Approval explanations use the unrounded effective multiplier and name only actual routing triggers. Verify exact `1.00` does not independently require approval, `0.9999` is shown precisely as below `1.00`, and Executive reasons identify the applicable Cost/Price, multiplier, or pre-VAT order-value threshold rather than treating any non-`1.00` factor as an Executive trigger.
- After Sales calculates a quote, the quick-preview table shows each item’s system base price, editable business multiplier, signed price difference, final unit and line totals, and separate quantity and unit columns. Item and whole-order factors default to `1.00`; changing either updates the line/order totals, VAT, and payable total in that order. Each input shows “Giá gốc”, “Giảm …%”, or “Tăng …%” directly below it. Exact zero is shown as zero, not negative zero.
- Customer-market presentation is optional and defaults to Vietnam/VND for each new quotation. Selecting the US, Canada, or Australia changes customer-facing currency to USD, CAD, or AUD respectively; it does not change internal costing or automatically open delivery-fee inputs. The separate internal display-currency control must not be confused with the customer quote market.
- Entering or editing a discount reason must not invalidate the calculated price or leave the submit action disabled. Only pricing inputs may trigger automatic price refresh; cancelled refreshes must not leave the form in a busy state.
- The initial quotation form does not prompt Sales to configure commercial terms. The collapsed control appears after product items and permits selecting a reusable commercial-term template; payment percentages remain specific to the quotation, with a 50/50 default. Clause 3 is always included; Sales only opens the control to change the agreed advance percentage.
- Per-line factor fields display ratios and accept 0.001 increments (0.1 percentage point); the API rejects adjustments with finer precision. Sales inputs and Sales Manager approval controls use the same precision and show the same explanatory labels. Verify factors below, at, and above `1.00`, including a positive selling price and a correctly signed difference.
- A Sales user can create/edit personal commercial-term templates, designate one preferred template, and cannot delete a template already referenced by a saved quotation. Templates may set clause text/validity but do not set payment percentages. The official five-clause order is preserved in PDF/Excel and clause 3 cannot be disabled for new/revised quotations, including by legacy API input; historical snapshots retain their saved terms. Verify 50/50 default, complementary second installment, and no third installment.
- An advance below 50% always requires a reason and routes an otherwise auto-approved quotation to Sales Manager; 50% does not add that route. Verify this for single-item, multi-item, and revision flows, and verify that other approval triggers remain in force.
- Sales Manager and Executive approval details show a compact summary, applicable approval triggers/reasons, then each item's base price, business multiplier and signed difference, final line total, followed by the order multiplier and signed difference, VAT, and payable total. Sales Manager can edit factors in those price rows; the price-adjustment reason is visible when applicable, and factory cost/margin masking remains intact.
- Sales Manager detail clearly marks Sales-entered values, system-calculated/read-only values, editable factor inputs, and the reason field. A duplicate warning shows the compared quotation, customer-name similarity, matched-item coverage, and each matched/unmatched item side by side; it does not imply that duplicate detection changed the approval route.
- Duplicate matching normalizes Vietnamese accents and punctuation, tolerates small customer/item text variations at 85% similarity, requires at least 80% distinct-item coverage, does not compare quotations whose market outcome is `WIN` or `LOST`, and does not fuzzy-match items whose known dimensions differ. Alerts go to the responsible active Sales Manager and do not alter approval routing.
- Internal notes remain available only to authorized internal roles, are collapsed unless populated on an edited quotation, and never appear in customer PDF/Excel files. `approvalStatus` remains an internal approval state while `dealStatus` reports `PENDING`, `WIN`, or `LOST`; market outcome updates do not overwrite approval state.
- Rejecting an approval sets `REJECTED`, closes the active workflow stage/SLA, and requires no further action when no revision is needed; it must not be represented as a commercial `LOST` outcome.
- In Sales selectors, exactly one eligible option—including thickness, width, and length—is selected by default; a still-valid manual choice is preserved, and zero or multiple choices remain unresolved. A sole supported finishing option may be selected only after exact standard dimensions are resolved. Product-name/dimension conflicts must not be silently overridden.
- Customer PDF includes both bundled TranDuc Homes and TD Shieldwood logos; PDF and Excel prefer exact bundled catalog-code imagery and use the first representative asset for a known indoor/outdoor product family when an older or custom line lacks a mapped code. Product image assets must load without the specification workbook being present at runtime. Do not guess an image for a family without a bundled mapping.
- A multi-item PDF resolves legacy/missing line product codes through the saved profile's BOM catalog code before looking up its representative group image, so existing quotations with older snapshots can still include bundled product imagery.
- Customer exports accept VND, USD, AUD, and CAD. USD uses the quotation's Pricing-managed VND/USD rate; AUD/CAD use the quotation's saved Sales-entered VND-per-unit rate and reject missing/non-positive rates.
- CIF delivery charges are entered in VND, converted to the selected presentation currency, included in the exported VAT/payable total, and excluded from product unit prices and approval routing. PDF groups all applicable fees under one “Phụ phí (tạm tính)” row; Excel keeps the fee categories separate.
- Customer Excel export is available alongside PDF preview/download. Customer-facing outputs contain no internal notes, factory costs, or margin values.
- Customer PDF is A4 portrait and follows the official form header and footer, product code/profile image/description, dimensions, finish, quantity/unit, final unit price, line total, five clauses, website `www.tranduchomes.com` in the footer, and page number at the bottom-right on every page. Material total, estimated fees, pre-VAT total, VAT, and payable total appear as bordered table rows. It does not show system base prices or per-item/order factor breakdowns; its totals still reflect the factors. Excel retains the detailed base-price and factor breakdown. Verify both outputs apply item factors before the order factor, then fees and VAT.
- Clarifying tooltips in Sales, Sales Manager, and Executive quote flows appear on hover and keyboard focus; they explain market/currency, approval, discount, and KPI terms without requiring long helper paragraphs.
- PWA manifest and icons load successfully, and the service worker caches only same-origin static Next assets, icons, and the manifest. Verify it never caches/intercepts API, authenticated responses, or navigation documents; offline quotation entry is not supported.
- Selecting an indoor or outdoor group displays its bundled `INT_` or `OUT_` image gallery in the Sales form and additional-item dialog before profile/dimension selection; it does not require a matching database row or catalog code. Item thumbnails use the first image in the group. Images are illustrative, and unsupported groups show a missing-image message.
- TDSW categories display m², while decking tile codes `OUT_11`–`OUT_15` display Vỉ and reject fractional quantities in the main and additional-item forms. Length guidance matches only Thermo D/S outdoor wall, outdoor decking, and Engineer indoor flooring; blank-width guidance never infers stock width.
- Coastal/harsh-environment VTP suggestions highlight VTP2/VTP4/VTP6 (Inox 304); standard suggestions highlight VTP1/VTP3/VTP5 (galvanized). Suggestions do not select a package or change the chosen package when the environment toggle changes.
- Commercial quotes retain the 1× line multiplier; Mockup quotes apply the existing line multiplier at 2×, add the sample-cost deduction note, and follow existing approval routing. Reopening a Mockup revision restores the base multiplier and does not append duplicate notes or reapply 2×.
- A current successful calculation enables “Xem bản thảo PDF (Form 1)”. Verify the authenticated draft endpoint returns a `BẢN THẢO`-watermarked customer PDF with the current item prices, currency, VAT, validity, selected terms, payment percentage and available defaults, and creates no quotation record. Existing quotation export and approval routes remain unchanged.
- Sales form cards clearly group customer/project, TDSW configuration, finishing/paint/VTP, and payment terms/market (VND/USD/CAD/AUD); all existing selectors and calculation behaviors remain usable at narrow widths.
