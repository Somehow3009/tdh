# 07 — Pricing Engine và công thức

## Engine đang có

1. **Workbook profile baseline (Sales runtime):** `calculateWorkbookProfileQuote`. Khi không bật master override, lấy `baselineUnitPriceVnd` hoặc đổi `baselineUnitPriceUsd × sourceExchangeRate`, rồi nhân `salesMultiplier`; làm tròn tới 1 VND. Đây là giá baseline trong DB, không phải đọc/recalculate công thức Excel tại request time.
2. **BOM canonical engine:** `calculateFactoryCost` + `calculateQuotationCosting`, dùng PriceBank/TechnicalNorm, material cost, ratio, labor, overhead, multiplier; còn dùng cho nhánh BOM/manual/recalculate.
3. **Legacy PriceCalculationEngine:** tìm component qua SalesProductCatalog, match tên vật tư từ PriceBank; module không có caller runtime được tìm thấy. Legacy route API hiện trả 410.

## Canonical costing branch (code-defined)

- `baseTargetPrice = directMaterialCost / costPriceRatio`.
- `labor = baseTargetPrice × laborRate` (default 7.5%; unfinished có nhánh 6%).
- `overhead = baseTargetPrice × 3.5%`.
- `factoryCost = directMaterial + labor + overhead`.
- `proposedPrice = roundToNearest5000(directMaterial / ratio × salesMultiplier)`.
- `grossMargin = (unrounded proposed price - factory cost) / unrounded proposed price × 100`.
- Baseline ratio fallback 54%; giá trị SQL hiện `COST_PRICE_RATIO=0.54`.

`calculateFactoryCost` còn tính volume/yield, material, glue/paint/treatment theo profile/BOM. Chi tiết từng Excel cell/component chưa đối soát hết nên không gắn nhãn BUSINESS APPROVED.

## Sales quote totals (runtime path)

- Item base price lấy từ profile; line price = base × line multiplier.
- `lineDiscountPercent = (1 - multiplier) × 100`; adjustment âm tăng giá.
- Order factor = `1 - orderDiscountPercent/100`.
- Order amount trước factor = line-subtotals + entered fees.
- Pre-VAT = order amount × order factor; VAT là 0%, 8% hoặc 10%; payable = pre-VAT + VAT.
- VND amounts được `Math.round` tới whole VND.
- Ví dụ profile base 1,665,000 × order factor 1.05 = 1,748,250 VND; current order totals giữ whole-VND amount. Legacy handoff lại nói nearest 5,000 VND; đây là sai khác cần business sign-off.

## Adjustment -5% / default 1.05

UI khởi tạo `orderBusinessMultiplier="1.05"`; helper gửi `(100−1.05×100)=-5`. SQL CHECK chỉ giới hạn `<100`, nên -5 hợp lệ và làm tăng giá 5%. Tuy nhiên, tooltip “1.05 trở lên là Sales xuất ngay” không thể thay thế các trigger server: cost/price ratio, Executive threshold 500M VND, multiplier, line-level reduction và payment terms vẫn được xét.

## Config được quan sát trong DB

`USD_VND_RATE=26,100`; `COST_PRICE_RATIO=0.54`; `APPROVAL_MAX_BASELINE_COST_PRICE_RATIO=0.54`; `APPROVAL_EXECUTIVE_MIN_MULTIPLIER=0.95`; `APPROVAL_EXECUTIVE_MIN_CONTRACT_VND=500,000,000`; manager factory-cost increase cap 5%. UI VAT options 0/8/10%. Những giá trị này là DB/code configuration; bằng chứng phê duyệt nghiệp vụ độc lập chưa có.

**Chưa xác minh:** cost/price ratio trong tất cả Excel source, unit-level rounding từng sản phẩm, FX timestamp/effective date, margin policy phê duyệt, và việc thông tin final export luôn đúng với nguồn giá hiện hành.
