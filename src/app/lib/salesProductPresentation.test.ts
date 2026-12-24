import assert from "node:assert/strict";
import test from "node:test";
import {
  blankWidthReference,
  formatTdswSalesQuantity,
  isDeckingTileProduct,
  isValidTdswSalesQuantity,
  recommendedVtpPackages,
  salesLengthStepHint,
  salesQuantityPresentationForTdswProduct,
  salesUnitForTdswProduct,
} from "./salesProductPresentation";

test("decking tile catalog codes lock quantity to whole vỉ", () => {
  const tile = { productCategory: "OUTDOOR_DECKING", catalogProductCode: "out_14", unit: "m²" };
  assert.equal(isDeckingTileProduct(tile), true);
  assert.equal(salesUnitForTdswProduct(tile), "Vỉ");
  assert.equal(salesQuantityPresentationForTdswProduct(tile).step, 1);
  assert.equal(isValidTdswSalesQuantity(2, tile), true);
  assert.equal(isValidTdswSalesQuantity(2.5, tile), false);
  assert.equal(formatTdswSalesQuantity(2, tile), "2 Vỉ");
});

test("TDSW flooring and wall categories display square meters without changing GLT units", () => {
  assert.equal(salesUnitForTdswProduct({ productCategory: "OUTDOOR_WALL", unit: "M2" }), "m²");
  assert.equal(salesUnitForTdswProduct({ productCategory: "INDOOR_FLOORING", unit: "M2" }), "m²");
  assert.equal(salesUnitForTdswProduct({ productCategory: "GLT", unit: "M", lengthMm: 1000 }), "m");
});

test("length guidance is limited to matching product lines and omitted for tile profiles", () => {
  assert.match(salesLengthStepHint({ productCategory: "OUTDOOR_WALL", thermalProcess: "THERMO_D" }), /1\.0m/);
  assert.match(salesLengthStepHint({ productCategory: "OUTDOOR_DECKING" }), /0\.2m/);
  assert.match(salesLengthStepHint({ productCategory: "INDOOR_FLOORING", productName: "Sàn Engineer Oak" }), /1\.2m/);
  assert.equal(salesLengthStepHint({ productCategory: "OUTDOOR_DECKING", catalogProductCode: "OUT_14" }), "");
});

test("blank width is shown only when the product profile has explicit source data", () => {
  assert.equal(blankWidthReference({ widthMm: 92 }), "Chưa có dữ liệu bản rộng phôi trong hồ sơ sản phẩm.");
  assert.equal(blankWidthReference({ widthMm: 92, blankWidthMm: 97 }), "Mặt hoàn thiện 92 mm → phôi chạy 97 mm (tham khảo)");
});

test("VTP recommendations prefer stainless packages near the coast and galvanized packages otherwise", () => {
  assert.deepEqual(recommendedVtpPackages(true), ["VTP2", "VTP4", "VTP6"]);
  assert.deepEqual(recommendedVtpPackages(false), ["VTP1", "VTP3", "VTP5"]);
});
