# 08. TESTING & ACCEPTANCE MATRIX

## 1. Benchmark Test Cases (TDSW Products)

| Case ID | Product Specs | Inputs | Expected Factory Cost | Expected Customer Price | Tolerance |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-001** | Oak 2-Layer Flooring | 13x100x600mm, Poplar Core, 150 m² | ~709,000 VND/m² | 1,310,000 VND/m² | 0% (Exact) |
| **TC-002** | Ash 2-Layer Flooring | 12x100x1200mm, Thermo Core, 150 m² | ~628,000 VND/m² | 1,160,000 VND/m² | 0% (Exact) |
| **TC-003** | Ash 3-Layer Flooring | 18x120x1200mm, Pine Core, 150 m² | ~757,000 VND/m² | 1,400,000 VND/m² | 0% (Exact) |
| **TC-004** | Solid Ash Thermo Flooring | 12x90x1200mm, Solid Ash, 150 m² | ~765,000 VND/m² | 1,420,000 VND/m² | 0% (Exact) |
| **TC-005** | Decking Outdoor + VTP1 | 27mm Thermo Pine + VTP1 Frame | Per Price Bank EXW | EXW Price + VTP1 | 0% (Exact) |

## 2. Security Data Masking Acceptance Criteria
- **Pass Condition:** Inspection of HTTP network responses for `SALES_STAFF` and `SALES_MANAGER` roles reveals ZERO instances of `calculated_factory_cost`, `wood_yield_factor`, or `gross_margin_percent`.
