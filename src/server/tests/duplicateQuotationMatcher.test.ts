import assert from "node:assert/strict";
import test from "node:test";
import { findBestDuplicateQuotation, fuzzyStringSimilarity } from "../services/duplicateQuotationMatcher";

test("fuzzy string similarity normalizes Vietnamese accents and tolerates small spelling differences", () => {
  assert.equal(fuzzyStringSimilarity("Công ty Gỗ An Phát", "Cong ty Go An Phat"), 1);
  assert.ok(fuzzyStringSimilarity("An Phát Woodworks", "An Phat Woodwork") >= 0.85);
  assert.ok(fuzzyStringSimilarity("Công ty An Phát", "Công ty Bình Minh") < 0.85);
});

test("duplicate matching requires fuzzy customer similarity and at least 80% fuzzy item coverage", () => {
  const candidate = {
    id: "42",
    rfqCode: "TDSW-2026-0042",
    customerName: "Cong ty Go An Phat",
    items: [
      { profileCode: "R1-OAK-13-100-1200", productCategory: "INDOOR_FLOORING", productSpec: "Oak 13 x 100 x 1200 mm", woodSpecies: "OAK" },
      { profileCode: "R1-ASH-15-100-1200", productCategory: "INDOOR_FLOORING", productSpec: "Ash 15 x 100 x 1200 mm", woodSpecies: "ASH" },
    ],
  };
  const matchingItems = [
    { profileCode: "R1-OAK-13-100-1200", productCategory: "INDOOR_FLOORING", productSpec: "Oak 13 x 100 x 1200 mm", woodSpecies: "OAK" },
    { profileCode: "R1-ASH-15-100-1200A", productCategory: "INDOOR_FLOORING", productSpec: "Ash 15 x 100 x 1200 mm", woodSpecies: "ASH" },
  ];

  assert.deepEqual(findBestDuplicateQuotation("Công ty Gỗ An Phát", matchingItems, [candidate]), {
    rfqId: "42", rfqCode: "TDSW-2026-0042", matchPercent: 1, customerSimilarity: 1,
  });
  assert.equal(findBestDuplicateQuotation("Công ty Bình Minh", matchingItems, [candidate]), null);
  assert.equal(findBestDuplicateQuotation("Công ty Gỗ An Phát", [
    matchingItems[0],
    { profileCode: "R1-ASH-15-100-1201", productCategory: "INDOOR_FLOORING", productSpec: "Ash 15 x 100 x 1201 mm" },
  ], [candidate]), null);
  assert.equal(findBestDuplicateQuotation("Công ty Gỗ An Phát", [
    matchingItems[0],
    { profileCode: "R1-ASH-15-100-1200A", productCategory: "INDOOR_FLOORING", productSpec: "Pine 15 x 100 x 1200 mm", woodSpecies: "PINE" },
  ], [candidate]), null);
  assert.equal(findBestDuplicateQuotation("Công ty Gỗ An Phát", [
    matchingItems[0],
    { profileCode: "R1-OTHER-01", productSpec: "Sản phẩm khác hoàn toàn" },
  ], [candidate]), null);
});
