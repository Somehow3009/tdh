# 06. UI/UX DESIGN SPECIFICATIONS

## 1. Portal Interfaces Overview
1. **Sales e-Form Portal:** Clean, single-page form for quick input. Features an instant price calculation card, version history drawer, and one-click PDF export.
2. **Giám đốc Điều hành và Kinh doanh Dashboard (`SALES_MANAGER`):** Departmental view listing all Sales Staff quotes and the discount approval queue.
3. **Technical Manager Portal (Anh Dũng):** Table editor for wood yield factors, glue norms, paint factors. Includes "Draft vs Active" status toggle and "Direct Publish" button.
4. **Pricing Manager Portal (Chị Mai):** Master Material Catalog editor (200+ SKUs), USD exchange rate input, Margin Override controls, Staff Proposal Review queue.
5. **Bảng điều khiển Tổng Giám đốc (`EXECUTIVE`):** Thẻ phân tích tài chính cấp cao (tổng giá trị pipeline, biên lợi nhuận gộp trung bình, hồ sơ ngoại lệ cần duyệt).

## 2. Non-intrusive Workflow Reminders
- Do not show SLA countdowns, traffic-light badges, or overdue warnings in the user interface.
- Create reminders from meaningful workflow events that need attention, not elapsed time or deadlines.
- Show a brief toast only for actionable, high-priority events; keep informational updates in the notification center.
- Preserve existing deadline, stage ownership, and workflow behavior in the backend. The reminder presentation does not change approval or escalation rules.
- Persist notification content and per-recipient read/handled state in SQL Server. The center supports unread and full-history views, pagination, and opening the related RFQ; reading or handling never deletes the record.

## 3. Shared Enterprise Design System
- Use TranDuc orange as the primary action color: `#F47920`, hover `#D96512`, active `#C2560B`. Its soft background and border are `#FFF7ED` and `#FDBA74`.
- Use slate `#1E293B` as the dark secondary accent, with the shared neutral palette: page `#F8FAFC`, surface `#FFFFFF`, subtle surface `#F1F5F9`, border `#E2E8F0`, primary text `#0F172A`, secondary text `#475569`, and muted text `#64748B`.
- Use positive, warning, and danger semantic colors consistently for approval and RFQ statuses. Do not use the primary brand color to imply a workflow status.
- Render money, quantities, dimensions, multipliers, and percentages with tabular numerals.
- Use Vietnamese business terminology consistently in visible UI; label quotations as **báo giá** rather than RFQ. Keep API routes, database fields, and internal identifiers unchanged.
- Use meaningful icons for compact action buttons and provide a tooltip and accessible label for every icon-only action.
- Compact large monetary values in tỷ on dashboards and analytics. Clicking a compact amount reveals the exact VND amount and its Vietnamese words.
- Refresh actions use an icon and visibly indicate loading and completion; show loading feedback while dashboard and history data are fetched.
- Display the TranDuc homes logo on a light surface with its original aspect ratio, `object-contain`, accessible alt text, and a text fallback if the image cannot load.
- Use a profile-symbol avatar fallback until user-managed avatar images are available.
- Keep terminology consistent across UI and documentation: **Tổng Giám đốc**, **Giám đốc Điều hành và Kinh doanh**, **Quản lý Kỹ thuật**, and **Quản lý Báo giá**.

## 4. Shared Application Shell and Page Layout
- Authenticated business pages use the shared `AppShell`; it supplies the role label, breadcrumb, responsive navigation, user identity, and sign-out control.
- Breadcrumbs reflect the active workspace section and role; dashboard refresh and last-updated controls stay compact, while quotation-list refresh remains in the list toolbar.
- Navigation items are filtered by the current role/department. This is presentation only; existing `RoleGate` authorization remains authoritative and unchanged.
- Desktop navigation can collapse to icon labels; mobile navigation opens as a drawer. Both retain the TranDuc homes brand.
- Center page content in a maximum width of 1440px with consistent responsive padding. Page-specific headings retain an `h1`, one-line description, and any relevant page actions or status.
- Data tables use the page's vertical scroll rather than a height-limited inner table; retain horizontal overflow only when a narrow viewport requires it. Paginated lists default to 10 rows and expose 10/20/50-row choices consistently.
- Keep dates, statuses, quantities, and monetary values on one line with tabular numerals. Descriptive names may truncate with a title tooltip; they must not force numeric columns to wrap.
- Quotation history uses a compact summary table that fits desktop content width, shows quantities per item in multi-item quotations, and keeps horizontal scrolling for narrow responsive viewports only. Use concise status badges without a duplicate stage line; the full status remains available by tooltip.
- Use the same shell for Executive, Sales, Pricing, Technical, and administrative workspaces. Keep page-level live refresh in its existing feature component.

## 5. Sales and Executive Workspaces
- Put quote creation and quotation history in the Sales Staff sidebar; label staff history “Báo giá của tôi”. The `SALES_MANAGER` sidebar contains overview and quotation history only; this role cannot create new quotations.
- In quotation history, only the Sales Staff user who created a quotation can revise it or record its `WON`/`LOST` outcome. Sales Manager can view all Sales-department quotations and use assigned approval/workflow actions, but must not see edit or deal-outcome controls for staff quotations.
- A `WON` or `LOST` quotation is read-only: show view/history and authorized PDF actions only; do not show revision or other mutation actions. The Sales quote-detail dialog should use the available desktop width and keep its item table horizontally scrollable on narrow screens.
- The `SALES_MANAGER` default is an overview of all Sales-department quotations, independent of reporting-line or assignment fields, with KPIs and charts before detailed approval and team data. Show aggregated Sales-department gross-margin and EBIT trends, but keep per-quotation factory costs and margins masked.
- Keep the Sales quote form visible by default when its sidebar destination is selected. On desktop, use a 7/5 split: customer/product configuration on the left and a sticky quote summary, multiplier, VAT, and submit actions on the right.
- Keep Sales input in a one-way reading order: customer/project, product and quote items, finishing, then quote summary and submission. Do not use CSS ordering to contradict the DOM/tab order.
- Use concise Vietnamese sentence-case labels and a consistent type scale. Section headings should not use decorative step numbers; reserve numbering for actual ordered items. Keep short numeric/select controls compact, while customer, project, and product-search fields retain room for meaningful text.
- Render selected Sales options in primary text color and placeholders in muted text. Replace instructional paragraphs with concise labels and keyboard-accessible tooltips where clarification is needed.
- Mark required Sales form fields with `*` and explain the marker once; leave optional fields unmarked without adding “không bắt buộc” to their labels.
- Preserve the existing profile-selection rules, API requests, calculations, permissions, and quote lifecycle; layout changes must not infer or replace customer specifications.
- Executive dashboard uses sidebar navigation for overview, analytics/ranking, and quotation list. Show key KPIs and charts before approval queues or tables; place analysis and refresh icon actions inside the quotation-list panel. Prefer stable charts without overlapping or transient labels.

## 6. Dialog and Modal Behavior
- Use a consistent dialog surface with a visible title, separated content/actions where applicable, `role="dialog"` (or `alertdialog` for confirmations), `aria-modal="true"`, and an accessible name.
- Escape closes only the topmost active dialog. A backdrop click closes a dialog only where that is safe and already supported; forms containing unsaved input must not be dismissed accidentally.
- Keep explicit close/cancel actions. Do not alter confirmation semantics or API actions while standardizing presentation.

## 7. Sales Product Selectors
- Product structure, core/backing, finish, and standard dimensions must come from the selected active costing profile and its matched catalog row; do not infer a flooring layer count from thickness alone.
- For the R1 indoor-flooring catalog, Ash and Oak 18 mm engineered flooring are **2-layer** products. The catalog description identifies the 3 mm face veneer and 12 mm Radiata Pine backing; the costing BOM may label that backing as `Ván nền H4`.
- Treat formula-derived `Dài/m2` values as material yield, not physical product length. Populate `lengthMm` only from a literal physical dimension in the source/catalog row; if that field is blank or formula-derived, keep it `NULL` and show pricing by the profile unit (for example, m²). Preserve the source value and formula metadata for audit.
- Match costing rows to catalog entries by their source row code, not by product name alone. If several profiles share a size, distinguish them by their actual core, thermal treatment, and source/catalog code. Different lengths are separate size choices, not same-size configuration variants.
- Keep legacy workbook profiles available to calculate and revise existing RFQs, but offer only the current R1, GLT, and CLT profiles when creating a new Sales quotation.
- Determine the primary and additional-item quantity input from the selected profile: square-meter profiles use **Diện tích (m²)**; current GLT profiles with a 1,000 mm length and `M` unit use a whole-number quantity in meters. Quote item tables display the numeric quantity separately from its unit (for example, `4` and `m`); do not display it as a hard-coded segment expression or calculate it as area.
- Keep the general customer note collapsed by default because it is optional and uncommon; expand it when the user requests it or when editing a quotation that already has a note.
- Display source workbook units `M2` and `M` as `m²` and `m` respectively, without changing the source values used for price calculations.
- Align the customer-type selector to the customer-name field width. Provide a general customer note and a separate customer note for each quotation item; show both in the quotation preview, saved detail, and customer PDF.
- Keep optional internal notes separate from customer notes; display them only to Sales Staff, Sales Manager, and Technical roles, never in customer exports. Require a discount reason whenever a line or order discount is positive. Provide a Sales sidebar destination for reviewing the five official BẢNG BÁO GIÁ clauses and managing personal two-stage payment-split presets. Keep clauses 1, 2, 4, and 5 fixed; on the e-form, allow only clause 3 to be included/omitted, with a default 50/50 split, reusable personal splits, and a quotation-only custom split. The second installment is always the remaining balance before delivery. An advance below 40% requires a reason and Sales Manager approval; 40% or more does not need payment-specific manager approval. Keep line-item discount inputs at one decimal place (0.1% increments).
- Show internal approval status and market deal status as separate values. Sales Staff may track an approved quotation through `PENDING`, `WIN`, or `LOST`; confirming `LOST` requires a reason. `WIN` and `LOST` quotations are read-only.
- Product labels must use the selected profile's actual thickness × width × length so a stale size embedded in a workbook product name cannot contradict the selected dimensions.
- Sales selection order is product family → face wood → structure → optional backing/core → optional construction variant → Thermo (when more than one exists) → thickness → width → length → finish → quantity. Changing an upstream choice recalculates dependent options, clears selections that are no longer valid, and automatically selects a sole remaining option.
- For dependent selectors, use the only eligible option after the current filters when exactly one remains; preserve a selected value while it remains eligible, and leave the field unresolved when none or multiple remain. This also applies to standard thickness, width, and length selectors. A sole custom finish system may be selected only after the product configuration is filtered; a sole finishing option may be selected only after the exact standard dimensions are resolved. Custom dimensions remain manually entered by Sales.
- Do not auto-select a VTP package while multiple packages are offered. VTP choices must remain explicit until a product-family mapping is confirmed.
- Use the same ordered selectors for the primary product and every additional quote item. The additional-item dialog must not bind a costing profile until the exact dimensions and finishing option match; its save action stays disabled until the item is fully configured.
- When multiple dimension options remain, leave them unselected until Sales chooses from the customer's confirmed specification. Auto-select a dimension only when filtering the selected product configuration leaves exactly one literal profile value; never infer dimensions from a product name. A product reference/name that says 1200 mm while the specification says 1800 mm is still a customer-side conflict that Sales must resolve.
- Require a finish choice before price calculation. If that finish is not configured for the selected exact dimensions, show an explicit unavailable message and do not quote a different length as a fallback.
- Keep the customer-facing display currency separate from costing currency: VND/USD remain internal; USD uses the Pricing-managed rate, while Sales enters AUD/CAD VND-per-unit exchange rates per quotation.
- Group Incoterm, destination port, freight, insurance, and other export charges in the quotation summary. Enter delivery charges in VND, show their converted values as separate quote lines, and clarify they do not alter product unit prices or approval thresholds.
- Show fixed company clauses as read-only on the e-form; show the selected two-stage payment split separately. Personal presets may change only the split and must never rewrite the company clauses.
- Provide both PDF preview and customer-facing Excel download from the authorized quotation export dialog. Exported product images must be matched to exact workbook product codes; do not infer images from product names.
