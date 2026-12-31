# Phase 3B - Sales Pricing Flow

## Flow and server checks

1. Sales loads `/api/v1/quotations/product-profiles`. The backend filters the three managed 1225 workbooks through the reviewed eligibility manifest and compares profile identity, source row, dimensions, finish, unit, FX, and baseline prices/costs. Only exact `READY` database records are exposed as selectable.
2. Sales submits selected profile code, source specification code, finishing, treatment/surface, quantity and unit to `/api/v1/quotations/calculate`. The server validates choices against the catalog and chooses only an exact profile. A supplied profile code that is missing, ambiguous, stale, or not READY returns `UNCONFIGURED`; there is no nearest-profile substitution.
3. Missing/unsupported treatment and finish values are rejected instead of being silently replaced by the first option. Missing length is not filled by the eligibility gate.
4. The calculate and create/revision paths recalculate on the server. Client-provided calculated status and price are not the source of the saved quotation values. The workbook pricing formulas in `calculateWorkbookProfileQuote` were not changed.
5. If required profile data is absent, the server returns `UNCONFIGURED`. The Sales page displays “Chưa có dữ liệu tính giá” and offers the existing manual-review request path, which saves as unpriced `UNCONFIGURED`, not `CALCULATED`.

## Client-side safety changes

- Removed local recalculation from the price-refresh error path. An API error or non-`CALCULATED` response clears the stale result and closes the price preview instead of presenting a locally computed price as current.
- `saveQuotation` rejects demo results and results whose status is not `CALCULATED`. Normal commercial saves still require a current calculation signature and call the server create/revision API.
- The dormant mock RFQ form is no longer mounted in the primary Sales page. The legacy `/api/rfq/submit` endpoint now returns `410 Gone`; it cannot persist its previous client-supplied wanted price. Its separate calculate endpoint is not used as the 1225 workbook quotation source.

## Limitations

- No database-backed API request or save was exercised because no test database was verified. The reports establish source-level gates and unit/parser checks, not proof of deployed runtime configuration.
- Profiles are eligible only if the database row still matches the reviewed workbook evidence. A valid manifest alone does not establish that the database has been imported.
- Manual review remains a separate unpriced workflow. It does not create a commercial calculated quote.
