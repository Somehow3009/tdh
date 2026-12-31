# Phase 3A — Rounding Rule Validation

The 128 golden cases preserve the workbook formula, cached source value, and source cell. Expected values originate in Excel; no price was adjusted to fit a Pricing Engine result.

## Workbook formula results

| Source field | Formula rule | Cases |
|---|---|---:|
| Selling price | `ROUND(...,-3)` → nearest 1,000 VND | 124 |
| Selling price | `ROUND(...,-4)` → nearest 10,000 VND | 4 |
| Factory cost | `ROUND(...,-3)` → nearest 1,000 VND | 124 |
| Factory cost | `SUBTOTAL(...)`, no explicit rounding | 4 |

All 128 selling-price formulas are accounted for by the two `ROUND` groups. All 128 factory-cost formulas are accounted for by the 124 rounded and four unrounded groups. No other source rounding pattern was found in the 128 output cells.

### Four selling-price exceptions: nearest 10,000 VND

All are in `3- Van vach ngoai 1225.xlsx` and use `ROUND(Rrow*$P$1,-4)`:

| Sheet / cell | Product | Finish |
|---|---|---|
| `Bảng tính_Sơn HT!S18` | `OUT_03.1` | FINISHED |
| `Bảng tính_Sơn HT!S22` | `OUT_05.1` | FINISHED |
| `Bảng tính_Không sơn!S18` | `OUT_03.1` | UNFINISHED |
| `Bảng tính_Không sơn!S22` | `OUT_05.1` | UNFINISHED |

### Four factory-cost exceptions: unrounded SUBTOTAL

All are in `3- Van vach ngoai 1225.xlsx`:

| Sheet / cell | Product | Finish | Formula | Cached source value |
|---|---|---|---|---:|
| `Bảng tính_Sơn HT!P7` | `OUT_02.1` | FINISHED | `SUBTOTAL(9,P8:P11)` | 436,413.3333333334 VND |
| `Bảng tính_Sơn HT!P12` | `OUT_02.2` | FINISHED | `SUBTOTAL(9,P13:P16)` | 503,413.3333333334 VND |
| `Bảng tính_Không sơn!P7` | `OUT_02.1` | UNFINISHED | `SUBTOTAL(9,P8:P11)` | 273,413.3333333333 VND |
| `Bảng tính_Không sơn!P12` | `OUT_02.2` | UNFINISHED | `SUBTOTAL(9,P13:P16)` | 331,413.3333333333 VND |

These eight profiles are also in the missing-length/mapping exception set. Their primary import readiness remains `BLOCKED`; the extra rounding flags require Pricing confirmation before those blockers are cleared.

## Runtime quote rounding is separate

`calculateWorkbookProfileQuote` preserves the workbook baseline and, without master overrides, returns `Math.round(sourceUnitPriceVnd * salesMultiplier)`—nearest whole VND. At multiplier 1 the baseline already contains the Excel-rounded selling price, so the golden test checks equality to the workbook value. The helper returns the source factory-cost basis without an additional rounding step ([costingWorkbook.ts](src/server/services/costingWorkbook.ts#L556)).

When master overrides are enabled, the separate canonical costing path rounds proposed price to the nearest 5,000 VND (`PRICE_ROUNDING_UNIT_VND`) ([costingEngine.ts](src/server/services/costingEngine.ts#L7), [costingEngine.ts](src/server/services/costingEngine.ts#L310)). That override path is not used to create golden expected values.

## Decision

Do not rewrite the workbook formulas or normalize the four `SUBTOTAL` outputs. Pricing must confirm whether the `-4` selling-price precision and unrounded costs are intentional. The golden regression asserts the source formula groups and validates all 128 source values against the parser and the workbook-profile quote helper.
