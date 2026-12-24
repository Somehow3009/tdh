# Deployment package boundary

This document separates source-controlled project files from files that belong in a production runtime package. It is not a deployment approval or a Docker image definition.

## Current deployment status

- There is no `Dockerfile`, Compose file, or production deployment workflow yet. `.dockerignore` only trims a future Docker build context; it does not create or deploy an image.
- The application is two Node.js processes: Next.js (`npm run start`) and the Express API (`npm run server:start`, default port `4000`). The Next.js server proxy uses `API_ORIGIN` to reach the API.
- Microsoft SQL Server is the approved database target. Schema and data migration have been applied and verified on the isolated `DTHPortal` test database. Production restore testing and application acceptance are incomplete; do not treat this source as production-ready.
- No production TLS termination, reverse proxy, process supervisor, monitoring, or backup automation is configured in this repository.

## Keep in Git, exclude from the production image

These files remain valuable for development, testing, review, or future operations, but are not required in the application runtime image:

| Category | Examples | Reason |
|---|---|---|
| Development and QA | `e2e/`, `tests/`, `playwright.config.ts`, `playwright-report/`, `test-results/`, `coverage/` | Browser automation and test artifacts are not application runtime. |
| Data-import and audit tools | `scripts/`, `prisma/seed.ts` | One-time/admin operations; must be run deliberately against an approved database, not on application startup. |
| Private source data | Workbooks, catalogs, BOQs, PDFs, CSVs | Sensitive source material; after approved import, runtime should use database records rather than original files. |
| Local state | `.env`, SQLite files and backups, `.tmp/`, `.tmp_prisma_*/` | Machine-specific secrets, databases, and test copies. |
| Editor/agent configuration | `.cursor/`, `.kilo/`, `.vscode/`, `.mcp.json` | Developer-specific tooling. |
| Legacy prototype | `../tdh-fast-estimation-local-data/legacy/python-prototype/` | Local archive of early Python files; not the current Next.js/Express application. |
| Project/QA documentation | `docs/`, audit reports, test matrices | Keep in source control for maintainers and acceptance reviewers; omit from the runtime image. |

Git ignores private datasets and local state. The tracked acceptance matrix is maintained at `docs/qa/TDH_MVP_Test_Matrix.xlsx`.

## Inputs needed to build and run

Keep these application inputs available to the build process:

- `package.json` and `package-lock.json` for a reproducible install.
- `src/app/`, `src/server/`, `src/shared/`, `next.config.mjs`, and the TypeScript/Tailwind/PostCSS configuration used by the build.
- `prisma/schema.prisma` to generate the Prisma client.
- Any application assets under `public/`, if present.
- Keep `public/product-images/` in both the Next.js and API runtime package; quotation exports and the authenticated product-image endpoint read the bundled assets from this directory.
- Build outputs generated in a controlled build stage: `.next/` for Next.js and `dist/` for the API.
- Production dependencies and generated Prisma client. Development dependencies such as Playwright and `tsx` should not be needed by the running services.

Both services must be started and supervised. `npm run start` starts only Next.js; `npm run server:start` starts only the API. Do not start `db:seed`, `db:push`, or workbook import commands automatically in production.

## Environment and data requirements

- `DATABASE_URL`: use a SQL Server connection string for a disposable test database while migration work is in progress. Inject credentials through the host's secret store; never point the application at `master` or an unapproved production database.
- Enum-like values are `String` columns in Prisma because the SQL Server connector does not support Prisma enums. Application constants and SQL Server `CHECK` constraints enforce the allowed values; preserve those checks manually in future migrations.
- For the isolated test database only, apply the initial migration with `npx prisma migrate deploy`, then run `npm run db:import-sqlite-mssql -- --dry-run` followed by `npm run db:import-sqlite-mssql`. The importer reads the verified backup in read-only mode, refuses a non-test or non-empty target, and verifies row counts and content hashes in one transaction. Later, `npm run db:import-sqlite-mssql -- --verify-only` performs a read-only content check. Run import only after network access is confirmed and the target database is approved.
- `JWT_SECRET`: inject a unique, high-entropy production secret through the hosting platform's secret store. Never copy a local `.env` into an image or source control.
- `API_PORT`: API listen port; defaults to `4000`.
- `API_ORIGIN`: address of the API as reachable from the Next.js server process. `http://localhost:4000` is only suitable when both processes share the same network namespace.
- `TDH_SEED_PASSWORD`: development/seed-only. Do not configure it for normal production runtime and do not seed sample accounts into production.
- `TDH_PDF_FONT_PATH`: optional path to a TTF font when PDF output needs explicit Vietnamese glyph support; include an approved font asset in the image only if this is enabled.
- `PRICE_BANK_XLSX_PATH`, `COSTING_WORKBOOKS_DIR`: import/test-only paths; do not ship source workbooks in the runtime image.

`.env.example` is a local template, not a production configuration. Set each production value in the deployment environment after the database and network topology have been approved.

## Before producing a deployable artifact

1. Complete and review SQL Server backup/restore, production migration, and concurrency procedures; the isolated test migration/import has been verified.
2. Add a reviewed production container/process configuration for both services, health checks, SQL Server connection management, and graceful shutdown.
3. Configure TLS/reverse proxy, secret injection, logging, monitoring, and backup retention in the target environment.
4. Build from the lockfile in CI, run relevant tests against an isolated database, and verify the produced artifact without local files.
5. Complete role-by-role acceptance and restore testing before inviting the team.
