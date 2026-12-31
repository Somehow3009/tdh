# Phase 3A — Zero-Price Analysis

All six rows are literal `0` values in the source workbook; none is a formula result. The workbook material-code cell in column A is blank. The `SRC-…` values below are parser-generated identifiers, not source material codes.

| Workbook | Sheet / cell | Source material name | Source code / parser identifier | Value / unit | Formula references and impact |
|---|---|---|---|---|---|
| `1- Van vach trong 1225.xlsx` | `CSDL!L43` | `Không` — Sơn mặt B | Blank / `SRC-2D498F42D11E1FA5` | 0 USD/M2 | No formula consumers; no matching profile BOM material name; no profile price/cost formula consumer. |
| `1- Van vach trong 1225.xlsx` | `CSDL!J58` | `Không keo` — Keo | Blank / `SRC-FA27F71ACF08F8BA` | 0 USD/KG | No formula consumers; no matching profile BOM material name; no profile price/cost formula consumer. |
| `2- Van san trong nha 1225.xlsx` | `CSDL!L46` | `Không` — Sơn mặt B | Blank / `SRC-938D16FE7892EB98` | 0 USD/M2 | No formula consumers; no matching profile BOM material name; no profile price/cost formula consumer. |
| `2- Van san trong nha 1225.xlsx` | `CSDL!J60` | `Không keo` — Keo | Blank / `SRC-3F0A81463769D22C` | 0 USD/KG | No formula consumers; no matching profile BOM material name; no profile price/cost formula consumer. |
| `3- Van vach ngoai 1225.xlsx` | `CSDL!L50` | `Không` — Sơn mặt B | Blank / `SRC-B6AF832E5988C65E` | 0 USD/M2 | No formula consumers; no matching profile BOM material name; no profile price/cost formula consumer. |
| `3- Van vach ngoai 1225.xlsx` | `CSDL!J63` | `Không keo` — Keo | Blank / `SRC-F3978BF95CBE0F94` | 0 USD/KG | No formula consumers; no matching profile BOM material name; no profile price/cost formula consumer. |

## Formula and profile trace

The workbook formula scan found **zero direct formula references** to these six cells, including lookup/range references, and **zero transitive profile price/cost formula consumers**. It also found zero profile BOM-name matches. Therefore no costing profile is identified as affected by these particular zero cells.

## Cause and action

The business cause is **CHƯA XÁC MINH**. “Không” and “Không keo” may describe a no-paint/no-glue option, but the cell value and label alone do not prove that interpretation or authorize using zero as an active price.

Do not change or activate these rows. The importer’s publishability check requires a positive price, so the existing import path classifies zero-price rows as draft/inactive; keep that safeguard and obtain confirmation from the data owner before any future status change. The Phase 3A validator made no database change.
