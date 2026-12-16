# 11. REQUIREMENTS TRACEABILITY MATRIX (RTM)

| Req ID | Requirement Description | Source Document | Implementation Module | Test Case ID | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| FR-001 | Hierarchical RBAC (7 Roles), Masking & read-only `WON`/`LOST` quotations | Transcript & Meetings | `auth.middleware.ts`, quotation permissions | TC-SEC-01 | Verified |
| FR-002 | Dual-Flow Approval (Direct vs Staff) | User Clarification | `approval.service.ts` | TC-APP-01 | Verified |
| FR-003 | Parametric Costing Engine | BOM & Price Files | `costing.engine.ts` | TC-001..005 | Verified |
| FR-004 | Multi-Level Approval Workflow | ISO BG-QT01 | `workflow.service.ts` | TC-APP-02 | Verified |
| FR-005 | Non-intrusive Workflow Reminders with retained history | User clarification | `NotificationCenter.tsx`, `RfqNotification` | TC-UI-01 | Implemented; SQL Server migration pending |
| FR-006 | Two-Tier Version Control | Meetings | `version.service.ts` | TC-VER-01 | Verified |
| FR-007 | ISO PDF/Excel Export | Form KD-QT01-F03 | `export.service.ts` | TC-EXP-01 | Verified |
| FR-008 | Admin & Executive Portals | Meetings & Proposal | `AdminPortal.tsx` | TC-UI-02 | Verified |
