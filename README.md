# TDH Fast Estimation

Initial TypeScript foundation for the TD Shieldwood estimation platform.

## Local development

Requirements: Node.js 20+ and npm.

1. Configure `.env` with a SQL Server **test** database connection based on `.env.example`. Keep credentials private; `.env` is ignored by Git.
2. Install packages with `npm ci` and generate Prisma Client with `npx prisma generate`.
3. Start Next.js with `npm run dev` and the Express API in a second terminal with `npm run server:dev`.

The Prisma schema now targets SQL Server. The schema and verified SQLite backup have been migrated into the isolated `DTHPortal` test database, with row counts, content hashes, CHECK constraints, and foreign-key references verified. Production backup/restore testing and application acceptance are still pending. Do not run `npm run db:push`, `npm run db:seed`, or import scripts against a shared or production database.

## Checks

- `npm run test:costing` — price conversion, rounding, total value, and invalid input checks.
- `npm run server:build` — compile the Express API.
- `npm run build` — production build for the Next.js app.

The current costing service implements proposed-price conversion from a supplied factory cost. The complete parametric factory-cost model and exact five-case benchmark validation need the detailed v2 specification and exact benchmark inputs; the existing repository specification labels several factory-cost values approximate while requiring zero tolerance.

The approved database target is Microsoft SQL Server. Migration and import are verified on the test database only; this source is not yet a deployable MSSQL package.

## Deployment packaging

The repository does not yet contain a production Dockerfile or deployment manifest. See [docs/DEPLOYMENT_PACKAGE.md](docs/DEPLOYMENT_PACKAGE.md) for the runtime/development file boundary, required environment values, and remaining production decisions. Do not package the local SQLite database for a shared deployment.

## Private source data

Source workbooks, catalogs, BOQs, PDFs, and CSV exports are intentionally kept outside the repository because they may contain internal pricing or customer/project information. The local copies for this workspace are stored in the sibling folder `../tdh-fast-estimation-local-data/`; the application does not need them at runtime after import, but workbook import and source-workbook tests do need them.

- Put costing source workbooks in `../tdh-fast-estimation-local-data/source-workbooks/`. `COSTING_WORKBOOKS_DIR` can override this default.
- The Price Bank workbook is expected at `../tdh-fast-estimation-local-data/source-workbooks/Ma vat tu + Don gia.xlsx`; `PRICE_BANK_XLSX_PATH` or the import command's first argument can override it.
- If the private data folder is missing, obtain the approved source files separately before running workbook tests or import commands; do not add them to Git to make CI pass.

Local `.cursor/`, `.kilo/`, and `.mcp.json` files are also excluded. They configure developer-specific editor or MCP integrations and are not required to build or run the deployed application. `.vscode/settings.json` is retained because it contains shared editor settings.
