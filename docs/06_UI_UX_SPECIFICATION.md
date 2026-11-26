# 06. UI/UX DESIGN SPECIFICATIONS

## 1. Portal Interfaces Overview
1. **Sales e-Form Portal:** Clean, single-page form for quick input. Features SLA Traffic Light Badge, instant price calculation card, version history drawer, and one-click PDF export.
2. **Sales Manager Dashboard:** Departmental view listing all Sales Staff quotes, discount approval queue, team SLA compliance stats.
3. **Technical Manager Portal (Anh Dũng):** Table editor for wood yield factors, glue norms, paint factors. Includes "Draft vs Active" status toggle and "Direct Publish" button.
4. **Pricing Manager Portal (Chị Mai):** Master Material Catalog editor (200+ SKUs), USD exchange rate input, Margin Override controls, Staff Proposal Review queue.
5. **Executive Dashboard (Sếp Hiếu):** High-level financial analytics cards (Total Pipeline Value, Average Gross Margin %, Exception Approvals).

## 2. SLA Traffic Light Badge Component
- **Green Badge (🟢):** Remaining Time > 24 Hours. Styling: `bg-emerald-100 text-emerald-800 border-emerald-300`.
- **Yellow Badge (🟡):** Remaining Time < 12 Hours. Styling: `bg-amber-100 text-amber-800 border-amber-300`.
- **Red Badge (🔴):** Remaining Time = 0 Hours / Overdue. Styling: `bg-rose-100 text-rose-800 border-rose-300 animate-pulse`.
