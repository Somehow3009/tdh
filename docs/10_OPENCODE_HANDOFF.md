# 10. OPENCODE & AI CODING AGENT HANDOFF INSTRUCTIONS

## 1. Execution Order for AI Coding Agent
1. Read `00_PROJECT_BRIEF.md` and `01_REQUIREMENTS.md` to understand context.
2. Initialize project repository using Next.js 14 + Express/Node.js + Prisma ORM.
3. Use the reviewed SQL Server migration under `prisma/migrations/` for the isolated test database. Do not apply the legacy PostgreSQL DDL in `04_DATA_MODEL.md`.
4. Implement `02_BUSINESS_LOGIC.md` costing formulas and write unit tests in `08_TESTING_AND_ACCEPTANCE.md`.
5. Implement Server-side Data Masking middleware from `03_SYSTEM_ARCHITECTURE.md`.
6. Implement API Endpoints from `05_API_AND_INTEGRATIONS.md`.
7. Build Frontend UI components specified in `06_UI_UX_SPECIFICATION.md`.

## 2. Non-Negotiable Rules
- **NEVER** expose factory costs or gross margins to Sales roles in API responses or UI.
- **ALWAYS** round proposed prices per m² to the nearest 5,000 VND.
- **ALWAYS** maintain audit logs when updating prices or technical norms.
