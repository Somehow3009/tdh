# Phase 3A — Profile Readiness Report

**Assessment date:** 2026-12-30  
**Scope:** Import-data readiness only. This is not a declaration that these profiles are ready for commercial Sales use or already exist in SQL Server.

## Executive result

| Primary status | Profiles |
|---|---:|
| `READY` | **86** |
| `BLOCKED` | **34** |
| `NEEDS_BUSINESS_CONFIRMATION` | **8** |
| **Total** | **128** |

The 86 `READY` cases are the 84 profiles whose physical costing-workbook length has exactly one code/thickness/width/length match in the TD SHIELDWOOD specification workbook, plus two `OUT_01.1` profiles covered by the explicit code-level length-independent mapping. They have positive Excel-derived cost and price, active source status, unit, version, and source-cell evidence.

`READY` means the source profile is a candidate for a controlled test import; it does **not** mean it is persisted, commercially approved, or usable by the current new-quotation Sales flow. No database rows were queried or changed in this Phase 3A assessment.

## Length classification for the 44 null-length profiles

The costing workbooks use `Dài/m²` or `SL/m²` in the relevant column. Some cells calculate board yield per square metre from width (for example `1000000/(E5-5)` or `1000000/E18`); other cells are blank. A yield is not a physical board length and was never copied into `lengthMm`.

| Class | Count | Profiles / evidence | Primary readiness |
|---|---:|---|---|
| **A — length does not affect price** | 2 | `OUT_01.1`, both `FINISHED` and `UNFINISHED`; 9×92 mm. Shared helper has an explicit `OUT_01.1` / `OUTDOOR_WALL` length-independent mapping for the catalog's 2–6 m, 1 m-step range and `Thermo S`. The exact mapping is also tested. | 2 `READY` |
| **B — length can be identified from source data** | 8 | `INT_01`, `INT_02.1`, `.2`, `.3`, both finishes. The specification workbook gives one length, 3 m (3,000 mm), and matching product code/thickness/width; the costing workbook has no physical length. The current matcher does not map a null-length profile for these codes. The 3,000 mm value remains a candidate only; it is not inserted into the costing profile. | 8 `NEEDS_BUSINESS_CONFIRMATION` |
| **C — length required but missing** | 31 | 16 indoor profiles: `INT_02.4`, `.5`, `INT_03.1`, `.2`, `.3`, `.4`, `.5`, `.6`, both finishes. 15 outdoor profiles: `OUT_01.2`, `OUT_02.1`, `OUT_02.2` finished only, `OUT_03.1`, `.2`, `OUT_04.1`, `OUT_05.1`, `.2` (both finishes except the single `OUT_02.2` finished case). The catalog offers multiple physical lengths; no approved length-independent mapping exists for these codes. | 31 `BLOCKED` |
| **D — insufficient/mismatched evidence** | 3 | `OUT_06.1`, both finishes: costing 16×155 mm conflicts with catalog 16×149/173 mm. `OUT_02.2` unfinished: costing 9×195 mm conflicts with catalog 12×195/200 mm. | 3 `BLOCKED` |

The exact profile IDs, workbook rows/cells, candidate catalog rows, length choices, formulas, and per-case status are in [IMPORT_ELIGIBILITY.json](IMPORT_ELIGIBILITY.json).

## Mapping and Sales-flow evidence

- The catalog source is [2026_Bang quy cách TD SHIELDWOOD.xlsx](docs/qa/2026_Bang%20quy%20cách%20TD%20SHIELDWOOD.xlsx). Its length ranges/lists are expanded by `tdswSpecificationLengthChoices`; `costingProfileMatchesSpecification` requires exact code, thickness, compatible width, and a valid physical length except for the explicit `OUT_01.1` mapping ([tdswProductSpecifications.ts](src/shared/tdswProductSpecifications.ts#L37), [tdswProductSpecifications.ts](src/shared/tdswProductSpecifications.ts#L121)).
- The mapping helper found 86 exact Sales-spec matches and zero ambiguous matches. The 42 other null-length profiles do not become exact matches by using a nearest or inferred length.
- The 1225 workbooks are included in `TDSW_SALES_SELECTABLE_WORKBOOKS` ([tdswCatalog.ts](src/shared/tdswCatalog.ts#L35)); a future apply therefore must not activate blocked profiles merely because they have positive price/cost baselines.
- The current new-TDSW Sales item flow passes `demoMode={editingRfqId === null}`. Its TDSW demo path saves the selected specification, not a bound costing profile; project UX documentation states that it uses an illustrative price and localStorage and is not sent to production APIs ([page.tsx](src/app/sales/page.tsx#L1246), [page.tsx](src/app/sales/page.tsx#L4314), [06_UI_UX_SPECIFICATION.md](docs/06_UI_UX_SPECIFICATION.md#L84)). Thus these readiness statuses do not validate live commercial quoting.
- The exact-match helper covers product code, thickness, compatible width, and length; it does not establish a separate costing-price mapping for every treatment, surface, or application choice. The UX specification requires those selections to be supported before production pricing ([06_UI_UX_SPECIFICATION.md](docs/06_UI_UX_SPECIFICATION.md#L96)). The `READY` count therefore covers the workbook costing variant and its basic specification key only, not every possible finish/treatment/surface/application combination.

## Import decision and safety

**Do not apply the full 1225 batch yet.** The current importer processes the entire fixed workbook set and does not consume this row-level eligibility list. The prior dry-run preview showed 128 profile creations; it did not quarantine the 34 blocked or 8 confirmation-needed cases. An apply would therefore not be limited to the 86 `READY` cases.

Before any import:

1. Resolve the 8 `NEEDS_BUSINESS_CONFIRMATION` cases with the Pricing team; do not populate their missing physical length until approved.
2. Resolve or exclude the 34 `BLOCKED` cases, including the two concrete dimension conflicts.
3. Add a reviewed per-profile allow-list/quarantine behavior to the importer, or otherwise ensure non-ready rows cannot become selectable.
4. Validate the persisted test-database profiles and the live calculate/API/UI path separately. Do not direct that work to production.

No import, migration, `prisma db push`, Excel edit, commit, or push was performed.
