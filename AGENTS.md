# Project Instructions — TDH Fast Estimation

## 1. Project Context

This repository contains the TDH Fast Estimation project.

The project documentation is maintained in the `docs/` directory.
Read the relevant documentation before making implementation decisions.

## 2. Documentation

Read these files before implementing significant changes:

- `docs/00_PROJECT_BRIEF.md`
- `docs/01_REQUIREMENTS.md`
- `docs/02_BUSINESS_LOGIC.md`
- `docs/03_SYSTEM_ARCHITECTURE.md`
- `docs/04_DATA_MODEL.md`
- `docs/05_API_AND_INTEGRATIONS.md`
- `docs/06_UI_UX_SPECIFICATION.md`
- `docs/07_IMPLEMENTATION_PLAN.md`
- `docs/08_TESTING_AND_ACCEPTANCE.md`
- `docs/09_RISKS_AND_OPEN_QUESTIONS.md`
- `docs/10_OPENCODE_HANDOFF.md`
- `docs/11_REQUIREMENTS_TRACEABILITY.md`

Use the actual filenames listed above.

## 3. Repository Safety

- Inspect the existing repository before modifying files.
- Check `git status` before making changes.
- Preserve existing functionality unless a change is explicitly required.
- Do not delete or overwrite project files without justification.
- Do not delete, recreate, reset, or overwrite the existing database.
- Do not expose credentials, API keys, or secrets.
- Never commit secrets or `.env` files.
- Do not run database migrations or destructive commands without approval.
- Do not deploy to production without explicit approval.

## 4. Implementation Workflow

For each task:

1. Identify the relevant requirements and business rules.
2. Inspect the existing implementation and its dependencies.
3. Describe the proposed changes before major architectural modifications.
4. Implement the smallest coherent change.
5. Run relevant tests and checks.
6. Review the resulting diff.
7. Report changed files, test results, remaining issues, and assumptions.

Do not claim that a test passed unless it was actually executed successfully.

## 5. Handling Uncertainty

- Do not invent business rules, API contracts, or database fields.
- Distinguish confirmed requirements from assumptions.
- Ask for clarification when a missing decision could materially affect the architecture, data integrity, or business behavior.
- If the documentation conflicts with the repository, report the conflict before making risky changes.

## 6. Existing Project Files

The local Python prototype files are archived outside the repository at
`../tdh-fast-estimation-local-data/legacy/python-prototype/`. They are not part
of the current Next.js/Express application. Preserve them unless explicitly
asked to remove them.

- `tdh_quotation.db`

Inspect these files before proposing changes to the application structure.

Preserve the existing database and verify its backup status before any operation that could modify its data.

## 7. Definition of Done

A task is complete only when:

- The requested behavior is implemented.
- Relevant tests have been run where possible.
- No unrelated files have been modified unnecessarily.
- Important limitations and unresolved issues are documented.
- The result is summarized clearly for the user.
