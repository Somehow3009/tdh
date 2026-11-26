# TDH Fast Estimation

Initial TypeScript foundation for the TD Shieldwood estimation platform.

## Local development

Requirements: Node.js 20+ and npm.

1. Install packages with `npm install`.
2. Copy `.env.example` to `.env` and set a local `TDH_SEED_PASSWORD`. The seed script hashes this password with bcrypt (10 rounds) for all seven sample accounts. Keep `.env` private; it is ignored by Git.
3. Generate Prisma Client with `npx prisma generate`.
4. Start Next.js with `npm run dev` and the Express API in a second terminal with `npm run server:dev`.

The local SQLite URL in `.env.example` points to `tdh_quotation.db`. `npm run db:push` changes that file; back it up before schema changes. Run `npm run db:seed` to upsert the sample users, material prices, and technical norms.

## Checks

- `npm run test:costing` — price conversion, rounding, total value, and invalid input checks.
- `npm run server:build` — compile the Express API.
- `npm run build` — production build for the Next.js app.

The current costing service implements proposed-price conversion from a supplied factory cost. The complete parametric factory-cost model and exact five-case benchmark validation need the detailed v2 specification and exact benchmark inputs; the existing repository specification labels several factory-cost values approximate while requiring zero tolerance.

The current Prisma schema targets local SQLite. Production PostgreSQL schema selection and deployment configuration are not set up yet.

## Deployment packaging

The repository does not yet contain a production Dockerfile or deployment manifest. See [docs/DEPLOYMENT_PACKAGE.md](docs/DEPLOYMENT_PACKAGE.md) for the runtime/development file boundary, required environment values, and remaining production decisions. The current schema targets SQLite, so do not package the local database for a shared production deployment.

## Private source data

Source workbooks, catalogs, BOQs, PDFs, and CSV exports are intentionally excluded from Git. They may contain internal pricing or customer/project information. The application does not need the original files at runtime after their data has been imported into the database, but workbook import and source-workbook tests do need them.

- Place the four R1 costing workbooks in a private local folder and set `COSTING_WORKBOOKS_DIR` to that folder before running `npm run db:import-costing-workbooks` or workbook tests.
- Set `PRICE_BANK_XLSX_PATH` to the local `Ma vat tu + Don gia.xlsx` file before running `npm run db:import-price-bank`.
- Several workbook tests currently expect the original source files in the project root. Obtain the approved source files separately before running those tests; do not add the files to Git to make CI pass.

Local `.cursor/`, `.kilo/`, and `.mcp.json` files are also excluded. They configure developer-specific editor or MCP integrations and are not required to build or run the deployed application. `.vscode/settings.json` is retained because it contains shared editor settings.
