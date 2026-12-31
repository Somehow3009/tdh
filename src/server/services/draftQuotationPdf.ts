import type { QuotationPdfData } from "./pdfService";
import { parseLineDiscountPercent } from "./discountPrecision";

type DraftPdfItem = NonNullable<QuotationPdfData["items"]>[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value: unknown, field: string, maximumLength: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > maximumLength) {
    throw new TypeError(`${field} is required and must be at most ${maximumLength} characters`);
  }
  return value.trim();
}

function optionalText(value: unknown, field: string, maximumLength: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > maximumLength) {
    throw new TypeError(`${field} must be at most ${maximumLength} characters`);
  }
  return value.trim();
}

function finiteNumber(value: unknown, field: string, minimum = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum) {
    throw new TypeError(`${field} must be a finite number greater than or equal to ${minimum}`);
  }
  return value;
}

function positiveNumber(value: unknown, field: string): number {
  return finiteNumber(value, field, Number.MIN_VALUE);
}

function optionalDimension(value: unknown, field: string): number | null | undefined {
  if (value === undefined || value === null) return value;
  return finiteNumber(value, field);
}

function draftItems(value: unknown): DraftPdfItem[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) {
    throw new TypeError("items must contain between 1 and 100 quotation lines");
  }
  const finishingOptions = new Set(["UNFINISHED", "FINISHED", "FINISHED_WITH_ACCESSORIES"]);
  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new TypeError(`items[${index}] must be an object`);
    const finishingOption = finishingOptions.has(String(entry.finishingOption))
      ? String(entry.finishingOption)
      : "FINISHED";
    const productFamily = typeof entry.productFamily === "string" && entry.productFamily.trim()
      ? entry.productFamily : "TDH";
    const productSpec = typeof entry.productSpec === "string" && entry.productSpec.trim()
      ? entry.productSpec : "Quy cách cần xác nhận";
    const quantityUnit = typeof entry.quantityUnit === "string" && entry.quantityUnit.trim()
      ? entry.quantityUnit : "m²";
    return {
      id: requiredText(entry.id, `items[${index}].id`, 100),
      productCode: optionalText(entry.productCode, `items[${index}].productCode`, 100) || undefined,
      productFamily,
      productSpec,
      description: optionalText(entry.description, `items[${index}].description`, 1000) || undefined,
      productApplication: optionalText(entry.productApplication, `items[${index}].productApplication`, 200) || undefined,
      finishingOption,
      thicknessMm: optionalDimension(entry.thicknessMm, `items[${index}].thicknessMm`),
      widthMm: optionalDimension(entry.widthMm, `items[${index}].widthMm`),
      lengthMm: optionalDimension(entry.lengthMm, `items[${index}].lengthMm`),
      quantity: positiveNumber(entry.quantity, `items[${index}].quantity`),
      quantityUnit,
      baseUnitPrice: positiveNumber(entry.baseUnitPrice, `items[${index}].baseUnitPrice`),
      quotedUnitPrice: positiveNumber(entry.quotedUnitPrice, `items[${index}].quotedUnitPrice`),
      subtotalAmountVnd: positiveNumber(entry.subtotalAmountVnd, `items[${index}].subtotalAmountVnd`),
      lineDiscountPercent: entry.lineDiscountPercent === undefined
        ? undefined : parseLineDiscountPercent(entry.lineDiscountPercent, `items[${index}].lineDiscountPercent`),
      lineDiscountAmountVnd: entry.lineDiscountAmountVnd === undefined
        ? undefined : finiteNumber(entry.lineDiscountAmountVnd, `items[${index}].lineDiscountAmountVnd`, -1_000_000_000_000),
      notes: optionalText(entry.notes, `items[${index}].notes`, 500) || undefined,
    };
  });
}

export function parseDraftQuotationPdfInput(value: unknown, salesOwner: string, issuedAt = new Date()): QuotationPdfData {
  if (!isRecord(value)) throw new TypeError("Request body must be an object");
  const currency = value.currency;
  if (currency !== "VND" && currency !== "USD" && currency !== "AUD" && currency !== "CAD") {
    throw new TypeError("currency must be VND, USD, AUD, or CAD");
  }
  const vatRate = value.vatRate;
  if (vatRate !== 0 && vatRate !== 0.08 && vatRate !== 0.1) {
    throw new TypeError("vatRate must be 0, 0.08, or 0.1");
  }
  const exchangeRateVndPerUnit = currency === "VND" ? 1 : finiteNumber(value.exchangeRateVndPerUnit, "exchangeRateVndPerUnit", 0.000001);
  const items = draftItems(value.items);
  const orderDiscountPercent = parseLineDiscountPercent(value.orderDiscountPercent, "orderDiscountPercent");
  const quoteValidityDays = finiteNumber(value.quoteValidityDays, "quoteValidityDays", 1);
  if (!Number.isInteger(quoteValidityDays) || quoteValidityDays > 3650) {
    throw new TypeError("quoteValidityDays must be a whole number between 1 and 3650");
  }
  if (!Array.isArray(value.legalTerms) || value.legalTerms.length > 20
    || value.legalTerms.some((term) => typeof term !== "string" || term.length > 4000)) {
    throw new TypeError("legalTerms must be an array of at most 20 text clauses");
  }
  const legalTerms = value.legalTerms.map((term) => (term as string).trim()).filter(Boolean);
  if (!legalTerms.length) throw new TypeError("At least one legal term is required");
  const freightVnd = finiteNumber(value.freightVnd, "freightVnd");
  const insuranceVnd = finiteNumber(value.insuranceVnd, "insuranceVnd");
  const otherCifFeesVnd = finiteNumber(value.otherCifFeesVnd, "otherCifFeesVnd");

  return {
    rfqCode: "BẢN NHÁP",
    createdAt: issuedAt,
    issuedDate: issuedAt,
    customerName: typeof value.customerName === "string" && value.customerName.trim()
      ? value.customerName.trim().slice(0, 200)
      : "Chưa nhập khách hàng",
    salesOwner,
    slaDeadline: null,
    projectName: optionalText(value.projectName, "projectName", 200),
    location: optionalText(value.location, "location", 200),
    customerNotes: optionalText(value.customerNotes, "customerNotes", 500),
    productCategory: typeof value.productCategory === "string" && value.productCategory.trim()
      ? value.productCategory.trim().slice(0, 100)
      : "TDH",
    specType: typeof value.specType === "string" && value.specType.trim()
      ? value.specType.trim().slice(0, 100)
      : "Quy cách cần xác nhận",
    woodFaceType: optionalText(value.woodFaceType, "woodFaceType", 100) || "Chưa chọn",
    subFramePackage: optionalText(value.subFramePackage, "subFramePackage", 50) || null,
    areaSqm: finiteNumber(value.areaSqm, "areaSqm"),
    proposedPriceVnd: positiveNumber(value.proposedPriceVnd, "proposedPriceVnd"),
    currency,
    exchangeRateVndPerUnit,
    vatRate,
    items,
    orderDiscountPercent,
    legalTerms,
    quoteValidityDays,
    incoterm: optionalText(value.incoterm, "incoterm", 80),
    destinationPort: optionalText(value.destinationPort, "destinationPort", 120),
    freightVnd,
    insuranceVnd,
    otherCifFeesVnd,
    approvalStatus: "DRAFT",
    draftWatermark: "BẢN NHÁP",
  };
}
