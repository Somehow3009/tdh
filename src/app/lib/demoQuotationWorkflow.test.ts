import assert from "node:assert/strict";
import test from "node:test";
import { calculateDemoQuotationTotals, nextDemoApprover, type DemoQuotation } from "./demoQuotationWorkflow";

function quotation(overrides: Partial<DemoQuotation> = {}): DemoQuotation {
  return {
    id: "demo-1",
    rfqCode: "DEMO-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdByUserId: "1",
    createdByName: "Sales",
    createdByRole: "SALES_STAFF",
    customerName: "Demo customer",
    projectName: "",
    productDirection: "INDOOR",
    items: [{ id: "item-1", productName: "Demo product", productCode: "INT_01",
      profileLabel: "P1", woodMaterial: "Oak", finishLayer: "Clear", treatments: [],
      surfaces: [], applications: [], dimensions: "18 × 145 × 1.2 m", finishingOption: "Có sơn hoàn thiện",
      quantity: 10, quantityUnit: "m²", baseUnitPriceVnd: 1_000_000, businessMultiplier: 1 }],
    quotationFeesVnd: 0,
    orderMultiplier: 1,
    vatRate: 0.08,
    depositPercent: 50,
    discountReason: "",
    paymentTermsReason: "",
    currentStage: "TEAM_LEAD",
    history: [],
    ...overrides,
  };
}

test("demo quote routes to Executive at the order-value threshold", () => {
  assert.equal(nextDemoApprover(quotation({
    items: [{ ...quotation().items[0], quantity: 500 }],
  })), "EXECUTIVE");
});

test("demo quote routes to Executive for effective multiplier below 0.95", () => {
  const quote = quotation({ orderMultiplier: 0.94 });
  assert.equal(nextDemoApprover(quote), "EXECUTIVE");
  assert.equal(calculateDemoQuotationTotals(quote).requiresExecutive, true);
});

test("line reduction still requires Director review when an order markup offsets it", () => {
  const quote = quotation({
    items: [{ ...quotation().items[0], businessMultiplier: 0.9 }],
    orderMultiplier: 1.2,
  });
  const totals = calculateDemoQuotationTotals(quote);
  assert.equal(totals.effectiveMultiplier, 1.08);
  assert.equal(totals.requiresDirector, true);
  assert.equal(totals.requiresExecutive, false);
});

test("price reduction, low deposit, and VAT are calculated for the Director route", () => {
  const quote = quotation({
    items: [{ ...quotation().items[0], businessMultiplier: 0.98 }],
    depositPercent: 40,
  });
  const totals = calculateDemoQuotationTotals(quote);
  assert.equal(totals.requiresDirector, true);
  assert.equal(totals.requiresExecutive, false);
  assert.equal(totals.preVatTotalVnd, 9_800_000);
  assert.equal(totals.vatVnd, 784_000);
});
