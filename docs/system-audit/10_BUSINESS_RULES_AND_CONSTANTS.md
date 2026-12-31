# 10 — Business rules và constants

| Rule/value | Current source | Classification |
|---|---|---|
| Cost/Price anchor 0.54 | SystemSetting + approval defaults | DB configured; business approval not independently evidenced |
| Executive multiplier floor 0.95 | SystemSetting | DB configured; approval evidence unverified |
| Executive order threshold 500,000,000 VND (pre-VAT) | SystemSetting/approval service | DB configured; code-tested offline |
| Manager factory-cost increase 5% | SystemSetting | DB configured; use/approval scope needs confirmation |
| USD/VND 26,100 | SystemSetting | DB configured, effective date/approval unverified |
| Order multiplier default 1.05 | Sales UI state | Source hardcoded; approval unverified |
| `orderDiscountPercent=-5` for multiplier 1.05 | UI mapping | Derived code behavior; adjustment is signed, not a conventional discount |
| VAT 0/8/10%, default 8% | UI/API | Code-defined/user choice; statutory treatment not audited |
| Nearest 5,000 VND | canonical costing engine | Code-defined; not used by profile baseline total path |
| Whole-VND rounding | workbook baseline/quotation totals | Code-defined and used by current Sales baseline path |
| Line adjustment precision 0.1 percentage point | API helper/UI | Code-defined |
| Upper adjustment bound `<100%` | API + SQL CHECK | Database enforced; negative values unbounded below |
| Quantity / dimension rules | source profiles and validators | Code/data-derived; product-specific business approval not reviewed |
| Quote validity/payment terms | preset/snapshot/application defaults | Partly configurable; source evidence/approval unverified |
| Idempotency response TTL 60s | process-local middleware | Source constant; not durable across process restarts |
| SLA stage durations | service constants/settings | Source-configured; operational SLA approval not verified |

No hardcoded value is labeled BUSINESS APPROVED without a signed approval artifact or an explicit authoritative source. The legacy docs describe nearest-5,000 rounding and a 54% anchor; actual Sales profile runtime rounding differs. See [07_PRICING_ENGINE_AND_FORMULAS.md](./07_PRICING_ENGINE_AND_FORMULAS.md).
