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
    itemMatches: [
      { requestedProductCode: "R1-OAK-13-100-1200", requestedDescription: "Oak 13 x 100 x 1200 mm", requestedQuantity: null, requestedQuantityUnit: "",
        matchedProductCode: "R1-OAK-13-100-1200", matchedDescription: "Oak 13 x 100 x 1200 mm", matchedQuantity: null, matchedQuantityUnit: "", similarity: 1 },
      { requestedProductCode: "R1-ASH-15-100-1200A", requestedDescription: "Ash 15 x 100 x 1200 mm", requestedQuantity: null, requestedQuantityUnit: "",
        matchedProductCode: "R1-ASH-15-100-1200", matchedDescription: "Ash 15 x 100 x 1200 mm", matchedQuantity: null, matchedQuantityUnit: "", similarity: 1 },
    ],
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

test("duplicate warning accepts exactly 80% distinct-item coverage and rejects less", () => {
  const existingItems = ["A", "B", "C", "D"].map((code) => ({ profileCode: code }));
  const requestedItems = ["A", "B", "C", "D", "E"].map((code) => ({ profileCode: code }));
  const candidate = {
    id: "42",
    rfqCode: "TDSW-2026-0042",
    customerName: "Công ty An Phát",
    items: existingItems,
  };

  assert.deepEqual(findBestDuplicateQuotation("Công ty An Phát", requestedItems, [candidate]), {
    rfqId: "42",
    rfqCode: "TDSW-2026-0042",
    matchPercent: 0.8,
    customerSimilarity: 1,
    itemMatches: [
      { requestedProductCode: "A", requestedDescription: "", requestedQuantity: null, requestedQuantityUnit: "",
        matchedProductCode: "A", matchedDescription: "", matchedQuantity: null, matchedQuantityUnit: "", similarity: 1 },
      { requestedProductCode: "B", requestedDescription: "", requestedQuantity: null, requestedQuantityUnit: "",
        matchedProductCode: "B", matchedDescription: "", matchedQuantity: null, matchedQuantityUnit: "", similarity: 1 },
      { requestedProductCode: "C", requestedDescription: "", requestedQuantity: null, requestedQuantityUnit: "",
        matchedProductCode: "C", matchedDescription: "", matchedQuantity: null, matchedQuantityUnit: "", similarity: 1 },
      { requestedProductCode: "D", requestedDescription: "", requestedQuantity: null, requestedQuantityUnit: "",
        matchedProductCode: "D", matchedDescription: "", matchedQuantity: null, matchedQuantityUnit: "", similarity: 1 },
      { requestedProductCode: "E", requestedDescription: "", requestedQuantity: null, requestedQuantityUnit: "" },
    ],
  });
  assert.equal(findBestDuplicateQuotation("Công ty An Phát", [
    ...requestedItems.slice(0, 3),
    { profileCode: "OTHER-1" },
    { profileCode: "OTHER-2" },
  ], [candidate]), null);
});

test("closed WIN and LOST quotations are excluded from duplicate matching", () => {
  const items = [{ profileCode: "R1-OAK-13-100-1200" }];
  const candidate = {
    id: "42",
    rfqCode: "TDSW-2026-0042",
    customerName: "Công ty An Phát",
    items,
  };
  assert.equal(findBestDuplicateQuotation("Công ty An Phát", items, [
    { ...candidate, dealStatus: "WIN" },
    { ...candidate, dealStatus: "LOST" },
  ]), null);
});
