# Price Bank Administration

## Material workbook import

The local source workbook is `Ma vat tu + Don gia.xlsx`. The importer reads the first worksheet and accepts the columns `Mã vật tư`, `Tên vật tư`, `Đơn vị tính`, and `Đơn giá`. `npm run db:import-price-bank` imports the file using Prisma upserts keyed by material code and price version. An alternate path can be passed as the first command argument or through `PRICE_BANK_XLSX_PATH`.

Rows with a code and name but a missing unit or unit price are retained as `DRAFT` with the missing value stored as `NULL`; they are never eligible for Sales costing. Complete rows are stored as `ACTIVE`, the existing system status used for published prices. Invalid codes/names and duplicate codes in one workbook stop parsing rather than silently choosing a row. The source import version defaults to `price_v2026.1` and can be changed with `PRICE_BANK_IMPORT_VERSION`.

Material groups are assigned using the SKU prefix and item-name keywords (`WOOD`, `PLYWOOD`, `GLUE`, `PAINT`, `HARDWARE_VTP`, `PACKAGING`, `OTHER`). They are an initial catalog classification and can be corrected by a Pricing Manager.

## Pricing API

- `GET /api/v1/masters/prices`: search by code/name, filter by material group and status, and paginate with `page`/`limit`.
- `POST /api/v1/masters/prices`: add a material; Pricing Staff creates a draft and Pricing Managers publish immediately.
- `PATCH /api/v1/masters/prices/:id`: edit a row; only Pricing Managers can publish or edit another user's row. Price and unit changes append `PriceHistory`.
- `GET /api/v1/masters/prices/:id/history`: read the audit trail.
- `GET /api/v1/masters/prices/export.xlsx`: download the full catalog.
- `POST /api/v1/masters/prices/import.xlsx`: Pricing Manager only; accepts one `.xlsx` file up to 10 MB.
- `GET/PUT /api/v1/masters/settings`: manage USD/VND, cost/price ratio, and default packaging/VTP fee. The default VTP fee is used only when an RFQ selects a frame package and no active `VTP-001` price is available.

## Local import result (2026-10-30)

The source workbook contains 1,894 unique material codes. The import published 1,885 complete rows and retained 9 rows with missing unit or price as drafts. The local SQLite database was backed up and checked before schema sync and import.
