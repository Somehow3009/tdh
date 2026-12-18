import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { generateQuotationPdf } from "../services/pdfService";
import { FORM_BG_TERMS_12, generateCustomerQuotationSpreadsheet, type CustomerQuotationSpreadsheetInput } from "../services/quotationSpreadsheetService";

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
  { id: "a", productCode: "TD_SW_F01", productFamily: "Ván sàn Ash", productSpec: "13 x 100 x 600", description: "Ván sàn Ash 2 lớp", finishingOption: "FINISHED", thicknessMm: 13, widthMm: 100, lengthMm: 600, quantity: 10, quantityUnit: "m²", baseUnitPrice: 1_000_000, quotedUnitPrice: 1_000_000, subtotalAmountVnd: 10_000_000, notes: "Quy cách theo xác nhận của khách" },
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
  assert.equal(FORM_BG_TERMS_12.length, 12);
  assert.equal(sheet.getCell("A1").value, "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH (TRẦN ĐỨC HOMES)");
  assert.equal(sheet.getCell("C16").value, "Ván sàn Ash");
  assert.equal(sheet.getCell("C17").value, "Ván vách Oak");
  assert.equal(sheet.getCell("J16").value, 1_000_000);
  assert.equal(sheet.getCell("K16").value, 10_000_000);
  assert.equal(sheet.getCell("L16").value, "Quy cách theo xác nhận của khách");
  assert.equal(sheet.getCell("K17").value, 4_000_000);
  assert.equal(sheet.getCell("K19").value, 14_000_000);
  assert.equal(sheet.getCell("K22").value, 14_000_000);
  assert.equal(sheet.getCell("K23").value, 1_120_000);
  assert.equal(sheet.getCell("K24").value, 15_120_000);
  assert.match(String(sheet.getCell("A26").value), /Điều khoản và điều kiện thương mại/i);
  assert.match(String(sheet.getCell("A45").value), /DỰ THẢO/);
  assert.equal(sheet.getCell("O5").value, null);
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
  assert.equal(sheet.getCell("K16").value, 1_000_000);
  assert.equal(sheet.getCell("K18").value, 1_000_000);
  assert.equal(sheet.getCell("K22").value, 100_000);
  assert.equal(sheet.getCell("K23").value, 1_100_000);
  assert.equal(sheet.getCell("A44").value, "");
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
});

test("does not create an extra page when writing the footer", async () => {
  const buffer = await generateQuotationPdf({ ...baseInput, approvalStatus: "APPROVED" });
  assert.equal((buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length, 1);
});
