# 00. PROJECT BRIEF — AI-POWERED FAST ESTIMATION PLATFORM (PHASE 1 - TD SHIELDWOOD)

## 1. Executive Summary
- **Project Name:** AI-Powered Fast Estimation Platform (Phase 1 — TD Shieldwood Focus)
- **Organization:** Tran Duc Group (Tập đoàn Trần Đức - TDH)
- **Primary Goal:** Reduce quote turnaround time from **3–10 days** down to **1–3 minutes** for Sales with a controlled accuracy margin of **≤ ±10%**.
- **Phase 1 Scope:** 100% focused on **TD Shieldwood (TDSW)** products (Flooring 2-layer, 3-layer, Solid, Wall/Ceiling Indoor, Decking Outdoor, and Sub-frame packages VTP1–VTP6).
- **Core Strategy:** Service-Driven Architecture aligned with Tran Duc's Enterprise Agentic OS roadmap, built for seamless integration into Base.vn / ERP and future ESG Carbon Footprint tracking.

## 2. Key Business Objectives & SLA
- **Speed:** Instant parametric costing (< 1.0s) & PDF/Excel quote generation (< 2.0s).
- **SLA Traffic Light Timer:**
  - 🟢 **Green:** > 24 hours remaining
  - 🟡 **Yellow:** < 12 hours remaining
  - 🔴 **Red:** 0 hours (Overdue)
- **Multi-Output Security (Data Masking):** Sales receives customer-facing quotes (Form KD-QT01-F03) with **100% hidden factory costs, raw material prices, and 35% Gross Margin**.

## 3. Departmental Hierarchy & Governance Model (7 Roles)
To support real-world organizational hierarchy, delegation, and multi-level approvals:
1. **Sales Staff (`SALES_STAFF`):** Creates RFQs, views masked customer prices, manages personal RFQs, requests discount approval if Sales Multiplier < 1.0.
2. **Sales Manager (`SALES_MANAGER`):** Views all Sales Staff RFQs, reassigns RFQs, approves discounts within threshold (e.g. up to 5% discount or Margin ≥ 32%), creates RFQs directly.
3. **Technical Staff (`TECH_STAFF`):** Drafts technical norms, yield factors, glue/paint norms (`norm_v2026.x` draft).
4. **Technical Manager - Anh Dũng (`TECH_MANAGER`):** Approves staff drafts OR directly creates & publishes official active `Technical_Norms`.
5. **Pricing Staff (`PRICING_STAFF`):** Enters raw material prices, chemical/glue prices, USD exchange rates into draft `Price_Bank`.
6. **Pricing Manager - Chị Mai (`PRICING_MANAGER`):** Approves staff drafts OR directly creates & publishes official active `Price_Bank`, holds Margin Override authority.
7. **Executive - Sếp Hiếu (`EXECUTIVE_HIEU`):** Group-level Executive Dashboard, approves high-level exceptions (Margin < 30% or large project quotes).

## 4. Dual-Flow Action Mechanism
- **Direct Action (Trưởng phòng tự làm):** Managers can bypass draft steps and directly publish active data (`status = ACTIVE`).
- **Delegation & Approval (Nhân viên làm - Trưởng phòng duyệt):** Staff create drafts (`status = PENDING_APPROVAL`), Managers review diffs and approve/publish (`status = ACTIVE`).
