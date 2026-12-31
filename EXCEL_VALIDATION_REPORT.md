# Phase 2 — Excel Validation Report

## Scope and evidence

The read-only validator [validate-master-data-1225.ts](scripts/validate-master-data-1225.ts) reads only the three named workbooks from `docs/refactor/newdocs/`, invokes the 1225 parser in [costingWorkbook.ts](src/server/services/costingWorkbook.ts), checks source cells/formulas, and writes the generated [GOLDEN_TEST_CASES.json](GOLDEN_TEST_CASES.json). It does not write to the database or modify source workbooks.

| Workbook | SHA-256 | Profiles | Price rows |
|---|---|---:|---:|
| `1- Van vach trong 1225.xlsx` | `9df67a3051c1501530a87bbc57ac840e52c35e537812f07fde75ee21008721a3` | 24 | 114 |
| `2- Van san trong nha 1225.xlsx` | `887c976af71a2534cfbd4bfcf5fe1700a660f453c802033bb1b125e8d9569507` | 84 | 77 |
| `3- Van vach ngoai 1225.xlsx` | `4c4c417a1ddbc85b09dd8f832e3fe5b5d3f5976b473ab20eae9e19c61b57e384` | 20 | 105 |
| **Total** |  | **128** | **296** |

## Validation results

- Parser warnings: **0**.
- Excel source value vs. parser baseline mismatches: **0**.
- Golden cases with missing/invalid required code, thickness, width, finish, active status, unit, positive expected cost/price, or required FX: **0**.
- Product/specification/finish/version mapping combinations: **128**; ambiguous combinations: **0**.
- All 128 profiles use unit `M2` and version `workbook_3012`; workbook FX is 26,000 where USD conversion is required.
- 44 profiles have no physical `lengthMm`. Their source uses a `Dài/m²` yield formula or provides no physical length. Yield values are retained as source evidence and were not interpreted as board length. See [PROFILE_MAPPING_VALIDATION.md](PROFILE_MAPPING_VALIDATION.md).

## Six non-positive source prices

The source material-code cell in column A is blank for all six rows. Parser-generated `SRC-…` identifiers are shown separately below and are **not** source material codes. Every source value is literal zero; the workbook cell does not explain the business reason. No direct profile price/cost formula consumer or exact profile-BOM material-name match was detected.

| Workbook | Sheet / cell | Source item | Price / unit | Workbook code / parser identifier | Cause and profile impact |
|---|---|---|---|---|---|
| `1- Van vach trong 1225.xlsx` | `CSDL!L43` | `Không` — Sơn mặt B | 0 USD/M2 | Blank / `SRC-2D498F42D11E1FA5` | Business reason **CHƯA XÁC MINH**; no affected profile detected. |
| `1- Van vach trong 1225.xlsx` | `CSDL!J58` | `Không keo` — Keo | 0 USD/KG | Blank / `SRC-FA27F71ACF08F8BA` | Business reason **CHƯA XÁC MINH**; no affected profile detected. |
| `2- Van san trong nha 1225.xlsx` | `CSDL!L46` | `Không` — Sơn mặt B | 0 USD/M2 | Blank / `SRC-938D16FE7892EB98` | Business reason **CHƯA XÁC MINH**; no affected profile detected. |
| `2- Van san trong nha 1225.xlsx` | `CSDL!J60` | `Không keo` — Keo | 0 USD/KG | Blank / `SRC-3F0A81463769D22C` | Business reason **CHƯA XÁC MINH**; no affected profile detected. |
| `3- Van vach ngoai 1225.xlsx` | `CSDL!L50` | `Không` — Sơn mặt B | 0 USD/M2 | Blank / `SRC-B6AF832E5988C65E` | Business reason **CHƯA XÁC MINH**; no affected profile detected. |
| `3- Van vach ngoai 1225.xlsx` | `CSDL!J63` | `Không keo` — Keo | 0 USD/KG | Blank / `SRC-F3978BF95CBE0F94` | Business reason **CHƯA XÁC MINH**; no affected profile detected. |

Do not replace these values with inferred prices. Keep them out of active material pricing until the data owner confirms whether zero is intentional and the intended no-paint/no-glue behavior.

## Source rounding findings

Rounding counts are derived from the formulas recorded in the source workbook cells, not inferred from displayed number formats:

- Selling price: 124 formulas use `ROUND(...,-3)` (nearest 1,000 VND); four use `ROUND(...,-4)` (nearest 10,000 VND). The four `-4` cases are `3- Van vach ngoai 1225.xlsx`, `Bảng tính_Sơn HT!S18` (`OUT_03.1`, finished), `!S22` (`OUT_05.1`, finished), and the corresponding `Bảng tính_Không sơn!S18` and `!S22` (unfinished).
- Factory cost: 124 formulas use `ROUND(...,-3)`. Four values are unrounded `SUBTOTAL` formulas in `3- Van vach ngoai 1225.xlsx`: `Bảng tính_Sơn HT!P7` (436,413.3333333334 VND, finished `OUT_02.1`), `!P12` (503,413.3333333334 VND, finished `OUT_02.2`), `Bảng tính_Không sơn!P7` (273,413.3333333333 VND, unfinished `OUT_02.1`), and `!P12` (331,413.3333333333 VND, unfinished `OUT_02.2`).

These are source inconsistencies to review, not permission to normalize or change the workbook. The raw formula, cached source value, and source cell are preserved per golden case.

## Reproduction

Run `npx tsx scripts/validate-master-data-1225.ts` to re-read the fixed workbook set, verify parser/source consistency, and regenerate the JSON. The script exits unsuccessfully if the expected profile/price counts, source checks, mapping, or known anomaly/rounding counts change.
