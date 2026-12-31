# 13 — Risks và technical debt

| Severity | Finding/evidence | Impact | Priority |
|---|---|---|---|
| HIGH | 42 of 128 parser-tested 1225 profile variants absent from SQL `workbook_3012` groups | Products/options may be unavailable or baseline not selectable | Reconcile by source row/hash before reviewed import |
| HIGH | 27/44 ACTIVE specifications have no ACTIVE mapping | Active catalog entry may not be priceable; Sales sees unconfigured result | Build spec→length→finish coverage matrix; distinguish active-for-display vs sellable |
| HIGH | Profile baseline rounds to whole VND; legacy policy expects 5,000 VND rounding | Customer price may differ from documented rounding | Obtain business decision and golden cases; don't silently normalize |
| HIGH | Sales Team Lead requirement conflicts with unit expectation | Could route Sales workflow differently from test/business intent | Product owner decides role chain, then align code/test/docs |
| HIGH | Local UI/API not reachable during audit; dirty worktree not tied to deployment | Cannot claim runtime or production behavior | Identify deployed commit/environment and repeat safe health/read-only validation |
| MEDIUM | Constraint physically changed but migration row absent | Deploy/migration history may diverge from DB | DBA reviews applied-state/history plan |
| MEDIUM | Idempotency stored in process memory only | Retry after restart/second instance can be processed again | Evaluate persistent idempotency if multi-instance/restart guarantees required |
| MEDIUM | Multiple pricing implementations and unreachable legacy paths | Behavior can diverge; maintenance/test confusion | Document canonical engine and deprecate only after usage confirmation |
| MEDIUM | UI tooltip implies auto-export at multiplier ≥1.05 | May misstate remaining approval triggers | Reconcile copy with actual approval policy |
| MEDIUM | JSON snapshots and BOM/calculation JSON carry semi-structured data | Less relational validation/queryability | Define JSON contracts/versioning and integrity tests |
| LOW | Existing documentation contains historical routes/formulas/role lists | Onboarding and audit ambiguity | Mark canonical docs/version and remove obsolete statements after approval |

No effort estimates are included: scope/owners and operational target are not confirmed. Nothing in this report authorizes destructive changes, data import, migration, or role updates.
