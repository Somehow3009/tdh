import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { generateQuotationPdf } from "../services/pdfService";
import { generateCustomerQuotationSpreadsheet, type CustomerQuotationSpreadsheetInput } from "../services/quotationSpreadsheetService";
import { FORM_BG_TERMS, legalTermsFromSalesTerms, salesTermsForQuotation, SYSTEM_DEFAULT_SALES_TERMS } from "../services/commercialTerms";

const baseInput: CustomerQuotationSpreadsheetInput = {
  rfqCode: "TDSW-TEST-001",
  createdAt: new Date("2026-11-11T03:00:00.000Z"),
  customerName: "Công ty Thử nghiệm",
  salesOwner: "Sales Test",
  productCategory: "INDOOR_FLOORING",
  specType: "2-Layer",
  woodFaceType: "Ash",
  areaSqm: 10,
  proposedPriceVnd: 1_000_000,
  currency: "VND",
  exchangeRateUsd: 26_100,
  vatRate: 0.08,
  projectName: "Dự án kiểm thử",
};

const items = [
  { id: "a", productCode: "INT_01", productFamily: "Ván sàn Ash", productSpec: "13 x 100 x 600", description: "Ván sàn Ash 2 lớp", finishingOption: "FINISHED", thicknessMm: 13, widthMm: 100, lengthMm: 600, quantity: 10, quantityUnit: "m²", baseUnitPrice: 1_000_000, quotedUnitPrice: 1_000_000, subtotalAmountVnd: 10_000_000, notes: "Quy cách theo xác nhận của khách" },
  { id: "b", productCode: "TD_SW_P01", productFamily: "Ván vách Oak", productSpec: "12 x 120 x 1200", description: "Ván vách Oak", finishingOption: "UNFINISHED", thicknessMm: 12, widthMm: 120, lengthMm: 1200, quantity: 5, quantityUnit: "m²", baseUnitPrice: 800_000, quotedUnitPrice: 800_000, subtotalAmountVnd: 4_000_000 },
];

function asArrayBuffer(buffer: Buffer): ArrayBuffer {
  const copy = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(copy).set(buffer);
  return copy;
}

test("exports multi-item quotation using the Form BG layout and computed totals", async () => {
  const buffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, items, approvalStatus: "PENDING_SALES_MGR" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  assert.match(sheet.headerFooter.oddHeader ?? "", /DRAFT/);
  assert.equal(FORM_BG_TERMS.length, 5);
  assert.deepEqual(legalTermsFromSalesTerms(SYSTEM_DEFAULT_SALES_TERMS).map((term) => term.split("\n")[0]), [...FORM_BG_TERMS]);
  assert.equal(sheet.getCell("C1").value, "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH (TRẦN ĐỨC HOMES)");
  assert.equal(sheet.getCell("D16").value, "Ván sàn Ash");
  assert.equal(sheet.getCell("D17").value, "Ván vách Oak");
  assert.equal(sheet.getCell("K16").value, 1_000_000);
  assert.equal(sheet.getCell("L16").value, 10_000_000);
  assert.equal(sheet.getCell("M16").value, "Quy cách theo xác nhận của khách");
  assert.equal(sheet.getCell("L17").value, 4_000_000);
  assert.equal(sheet.getCell("L19").value, 14_000_000);
  assert.equal(sheet.getCell("L22").value, 14_000_000);
  assert.equal(sheet.getCell("L23").value, 1_120_000);
  assert.equal(sheet.getCell("L24").value, 15_120_000);
  assert.match(String(sheet.getCell("A26").value), /Điều khoản và điều kiện thương mại/i);
  assert.match(String(sheet.getCell("A38").value), /DỰ THẢO/);
  assert.equal(sheet.getImages().length, 2);
  assert.equal(sheet.getCell("A16").value, 1);
});

test("exports a legacy single-item RFQ and applies the selected VAT rate", async () => {
  const buffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, areaSqm: 2, proposedPriceVnd: 500_000, vatRate: 0.1, approvalStatus: "APPROVED" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  assert.ok(!sheet.headerFooter?.oddHeader);
  assert.equal(sheet.getCell("A16").value, 1);
  assert.equal(sheet.getCell("L16").value, 1_000_000);
  assert.equal(sheet.getCell("L18").value, 1_000_000);
  assert.equal(sheet.getCell("L22").value, 100_000);
  assert.equal(sheet.getCell("L23").value, 1_100_000);
  assert.equal(sheet.getCell("A38").value, null);
});

test("omits only the optional payment clause when exporting a quotation", async () => {
  const legalTerms = legalTermsFromSalesTerms(salesTermsForQuotation({ paymentTermsEnabled: false }));
  const buffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, legalTerms, approvalStatus: "APPROVED" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  const exportedText = sheet.getRows(1, sheet.rowCount)?.map((row) => String(row.getCell(1).value ?? "")).join("\n") ?? "";
  assert.ok(exportedText.includes(FORM_BG_TERMS[3]));
  assert.ok(!exportedText.includes(FORM_BG_TERMS[2]));
});

test("exports an AUD CIF quotation with the saved exchange rate and separate delivery charges", async () => {
  const buffer = await generateCustomerQuotationSpreadsheet({
    ...baseInput, items, currency: "AUD", exchangeRateVndPerUnit: 20_000, vatRate: 0,
    incoterm: "CIF Incoterms 2020", destinationPort: "Vancouver, Canada", freightVnd: 100_000, insuranceVnd: 20_000,
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  assert.equal(sheet.getCell("K16").value, 50);
  assert.equal(sheet.getCell("L16").value, 500);
  assert.match(String(sheet.getCell("A9").value), /CIF Incoterms 2020.*Vancouver, Canada/);
  assert.match(String(sheet.getCell("J22").value), /Cước vận chuyển CIF/);
  assert.equal(sheet.getCell("L22").value, 5);
  assert.equal(sheet.getCell("L23").value, 1);
  assert.equal(sheet.getCell("L25").value, 706);
  assert.match(String(sheet.getCell("A29").value), /1 AUD = 20\.000 VND/);
  await assert.rejects(
    generateCustomerQuotationSpreadsheet({ ...baseInput, currency: "CAD", exchangeRateVndPerUnit: undefined }),
    /positive VND-per-currency-unit exchange rate is required/,
  );
});

test("exports a multi-item PDF with a valid PDF signature", async () => {
  const buffer = await generateQuotationPdf({
    ...baseInput,
    slaDeadline: null,
    subFramePackage: null,
    customerNotes: "Ghi chú chung: thông tin áp dụng cho toàn bộ đơn hàng.",
    items,
    approvalStatus: "PENDING_EXEC",
  });
  assert.ok(Buffer.isBuffer(buffer));
  assert.equal(buffer.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(buffer.length > 1_000);
  assert.ok(buffer.toString("latin1").includes("/Subtype /Image"));
});

test("does not create an extra page when writing the footer", async () => {
  const buffer = await generateQuotationPdf({ ...baseInput, slaDeadline: null, subFramePackage: null, approvalStatus: "APPROVED" });
  assert.equal((buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length, 1);
});
