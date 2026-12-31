import assert from "node:assert/strict";
import test from "node:test";
import { convertQuantityToAreaSqm, MANUAL_COSTING_MESSAGE } from "../services/priceCalculationEngine";

test("converts supported UOM values to square metres", () => {
  assert.equal(convertQuantityToAreaSqm({ quantity: 12, unit: "m2", widthMm: 100, lengthMm: 1200, thicknessMm: 18 }), 12);
  assert.equal(convertQuantityToAreaSqm({ quantity: 0.018, unit: "m3", widthMm: 100, lengthMm: 1200, thicknessMm: 18 }), 1);
  assert.equal(convertQuantityToAreaSqm({ quantity: 10, unit: "m_dai", widthMm: 145, lengthMm: 1200, thicknessMm: 18 }), 1.45);
  assert.equal(convertQuantityToAreaSqm({ quantity: 10, unit: "thanh", widthMm: 145, lengthMm: 1200, thicknessMm: 18 }), 1.74);
});

test("rejects invalid UOM conversion inputs", () => {
  assert.throws(() => convertQuantityToAreaSqm({ quantity: 1, unit: "m3", widthMm: 100, lengthMm: 1200, thicknessMm: 0 }), /thicknessMm/);
  assert.throws(() => convertQuantityToAreaSqm({ quantity: 1, unit: "piece", widthMm: 100, lengthMm: 1200, thicknessMm: 18 }), /Unsupported sales unit/);
});

test("exports the manual costing fallback message", () => {
  assert.equal(MANUAL_COSTING_MESSAGE,
    "Sản phẩm/Quy cách này chưa có định mức tính giá tự động. Hệ thống đã gửi yêu cầu bóc tách tới Phòng Báo giá.");
});
