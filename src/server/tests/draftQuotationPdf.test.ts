import assert from "node:assert/strict";
import test from "node:test";
import { parseDraftQuotationPdfInput } from "../services/draftQuotationPdf";

const draftInput = {
  customerName: "Khách hàng kiểm thử",
  projectName: "Dự án thử nghiệm",
  location: "",
  customerNotes: "",
  productCategory: "INDOOR_FLOORING",
  specType: "2_LAYER",
  woodFaceType: "ASH",
  subFramePackage: "NONE",
  areaSqm: 10,
  proposedPriceVnd: 1_000_000,
  currency: "VND",
  vatRate: 0.08,
  items: [{
    id: "item-1",
    productCode: "INT_01",
    productFamily: "INDOOR_FLOORING",
    productSpec: "12×90×1200 mm",
    finishingOption: "FINISHED",
    thicknessMm: 12,
    widthMm: 90,
    lengthMm: 1200,
    quantity: 10,
    quantityUnit: "m²",
    baseUnitPrice: 100_000,
    quotedUnitPrice: 100_000,
    subtotalAmountVnd: 1_000_000,
  }],
  orderDiscountPercent: 0,
  legalTerms: ["Điều khoản kiểm thử"],
  quoteValidityDays: 30,
  incoterm: "",
  destinationPort: "",
  freightVnd: 0,
  insuranceVnd: 0,
  otherCifFeesVnd: 0,
};

test("draft PDF payload is safe, non-persistent customer-facing input with a draft watermark", () => {
  const issuedAt = new Date("2026-12-24T00:00:00.000Z");
  const parsed = parseDraftQuotationPdfInput(draftInput, "Sales User", issuedAt);
  assert.equal(parsed.rfqCode, "BẢN NHÁP");
  assert.equal(parsed.approvalStatus, "DRAFT");
  assert.equal(parsed.draftWatermark, "BẢN THẢO");
  assert.equal(parsed.salesOwner, "Sales User");
  assert.equal(parsed.createdAt, issuedAt);
  assert.equal(parsed.items?.[0].productCode, "INT_01");
});

test("draft PDF payload rejects invalid currency, totals, and unsupported pricing inputs", () => {
  assert.throws(() => parseDraftQuotationPdfInput({ ...draftInput, currency: "EUR" }, "Sales User"), /currency/);
  assert.throws(() => parseDraftQuotationPdfInput({ ...draftInput, vatRate: 0.2 }, "Sales User"), /vatRate/);
  assert.throws(() => parseDraftQuotationPdfInput({ ...draftInput, currency: "CAD" }, "Sales User"), /exchangeRateVndPerUnit/);
  assert.throws(() => parseDraftQuotationPdfInput({ ...draftInput, items: [] }, "Sales User"), /items/);
  assert.throws(() => parseDraftQuotationPdfInput({ ...draftInput, customerNotes: "x".repeat(501) }, "Sales User"), /customerNotes/);
  assert.throws(() => parseDraftQuotationPdfInput({
    ...draftInput, items: [{ ...draftInput.items[0], quantity: 0 }],
  }, "Sales User"), /quantity/);
  assert.throws(() => parseDraftQuotationPdfInput({
    ...draftInput, items: [{ ...draftInput.items[0], quotedUnitPrice: 0 }],
  }, "Sales User"), /quotedUnitPrice/);
  assert.throws(() => parseDraftQuotationPdfInput({
    ...draftInput, orderDiscountPercent: 100,
  }, "Sales User"), /less than 100%/);
  assert.throws(() => parseDraftQuotationPdfInput({
    ...draftInput, items: [{ ...draftInput.items[0], lineDiscountPercent: 0.15 }],
  }, "Sales User"), /one decimal place/);
});
