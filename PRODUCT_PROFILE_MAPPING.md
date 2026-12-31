# Phase 1 — Product Profile Mapping

## Import mapping

The 1225 costing sheets have an extra product-code column compared with older layouts. The parser reads the source row/code, product code, product name, thickness, width, length or yield, and unit from their 1225-specific columns, then preserves source workbook/sheet/row and calculation/BOM source details in the imported profile. See [costingWorkbook.ts](src/server/services/costingWorkbook.ts#L303) and [costingWorkbook.ts](src/server/services/costingWorkbook.ts#L434).

The profile record contains the product category/name, structure, species, finish, dimensions, unit, baseline cost/price and currency/FX, source details, BOM/calculation JSON, and `profileVersion`. Price rows are separate `PriceBank` entries with material code/name, unit, price/currency, group, source workbook/sheet/cell, and price version.

## Keys and relationships

| Data | Import key/version | Selection or relationship |
|---|---|---|
| Costing profile | `(profileCode, profileVersion)` | Sales/API selects the active exact profile by requested dimensions, finish, and other selections. |
| Material price | `(materialCode, priceVersion)` | Imported independently to `PriceBank`; it is not automatically substituted into the workbook-profile quote formula. |
| Sales catalog mapping | `bomJson.catalogProductCode` → `SalesProductCatalog.salesSku` | Dry-run matched all 38 distinct codes to active catalog rows. |
| Source identity | workbook + worksheet + source row/cell | Kept for traceability and review. |

The 1225 profile and price version is `workbook_3012`. Repeated product codes are expected: all 38 source catalog codes map to multiple profile variants. A product code by itself must not select a price.

## Example: `INT_04.1`

The 1225 flooring workbook parses six profiles for `INT_04.1`, product `Sàn Engineer Ash`: 18×115 mm at lengths 1200, 1500, and 1800 mm, with both `NONE` and `FINISHED` variants. The profile also carries the source unit (`M2`) and version (`workbook_3012`). Tests verify that the 1200 mm finished and unfinished selections resolve to their own profiles and that no nearby length is substituted; see [costingWorkbook.test.ts](src/server/tests/costingWorkbook.test.ts#L97).

## Sales UI source and remaining mapping check

The Sales UI loads selectable costing profiles and specifications from API responses, not from `tdswFrontendMockSpecifications.json`. The specification endpoint uses `getTdswProductSpecifications()`, which parses a separate specification workbook under `docs/qa` ([tdswProductSpecifications.ts](src/server/services/tdswProductSpecifications.ts#L59), [quotations.ts](src/server/routes/quotations.ts#L1334), [page.tsx](src/app/sales/page.tsx#L2129)).

Therefore, the 38 successful catalog-code matches do not by themselves prove that every displayed specification/finish option maps to exactly one 1225 costing profile. Before a real rollout, compare the selected Sales specification’s product code, dimensions, finish and unit to the active profile returned by the API in an isolated test database. If any selection maps to zero or multiple profiles, keep it unavailable for automatic pricing and route it to manual review; do not select a nearest profile.

## Schema additions

No new schema or migration was added for this phase. The importer can place the profile/BOM snapshot in `ProductCostingProfile` and separate source prices in `PriceBank`. Whether normalized material, BOM-line, product-variant, price-version, or import-batch tables are needed is not a Phase 1 prerequisite and should be decided only if later requirements need relational querying, approvals, or version lifecycle features that the current JSON/source fields cannot support.

## Phase 2 validation addendum

The Excel-derived mapping validation covers all 128 profiles and found 128 unique exact tuples of product code, thickness, width, length, finish, and `workbook_3012` version, with zero ambiguous or invalid cases. The full results and the 44 profiles without physical `lengthMm` are in [PROFILE_MAPPING_VALIDATION.md](PROFILE_MAPPING_VALIDATION.md). Unique mapping inside the parsed costing profiles does not prove that every distinct Sales specification or finish selection has an exact live API match; the UI-to-API-to-profile acceptance check remains pending.
