import assert from "node:assert/strict";
import test from "node:test";
import { isSquareMeterUnit, multiItemApprovalValueVnd, readMultiItemSnapshot, singleItemUnitSummary, type RfqItem } from "../services/rfqItemSnapshot";

test("recognizes square-meter units in both catalog spellings", () => {
  for (const unit of ["m²", "M²", "m2", " M2 "]) assert.equal(isSquareMeterUnit(unit), true);
  for (const unit of ["m³", "Thanh", "LOT", null]) assert.equal(isSquareMeterUnit(unit), false);
});

test("uses a single saved line's unit prices and quantity for revision summaries", () => {
  const item: RfqItem = {
    id: "item-1",
    productFamily: "INDOOR_FLOORING",
    productSpec: "18 x 145 x 1800 mm",
    finishingOption: "UNFINISHED",
    quantity: 12,
    quantityUnit: "m2",
    baseUnitPrice: 1_400_000,
    quotedUnitPrice: 1_316_000,
    baselineCostPriceRatio: 0.54,
    multiplier: 0.94,
    subtotalAmountVnd: 15_792_000,
  };

  assert.deepEqual(singleItemUnitSummary([item]), {
    baseTargetPriceVnd: 1_400_000,
    proposedPriceVnd: 1_316_000,
    currentQuantity: 12,
    currentQuantityUnit: "m2",
  });
  assert.equal(singleItemUnitSummary([item, { ...item, id: "item-2" }]), null);
});

test("multi-item approval value is the stored subtotal, not the VAT-inclusive total", () => {
  const snapshot = readMultiItemSnapshot(JSON.stringify({
    multiItemQuote: {
      vatRate: 0.1,
      subtotalVnd: 500_000_000,
      vatVnd: 50_000_000,
      grandTotalVnd: 550_000_000,
      items: [{
        id: "item-1",
        productFamily: "INDOOR_FLOORING",
        productSpec: "12x100x1200",
        productApplication: "Độ bền bề mặt phù hợp với các khu vực mật độ sử dụng cao",
        finishingOption: "FINISHED",
        quantity: 1,
        quantityUnit: "m²",
        baseUnitPrice: 500_000_000,
        quotedUnitPrice: 500_000_000,
        subtotalAmountVnd: 500_000_000,
        baselineCostPriceRatio: 0.54,
        multiplier: 1,
      }],
    },
  }));

  assert.ok(snapshot);
  assert.equal(multiItemApprovalValueVnd(snapshot), 500_000_000);
  assert.equal(snapshot.items[0].productApplication, "Độ bền bề mặt phù hợp với các khu vực mật độ sử dụng cao");
});
