import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { generateQuotationPdf } from "../services/pdfService";
import { generateCustomerQuotationSpreadsheet, type CustomerQuotationSpreadsheetInput } from "../services/quotationSpreadsheetService";
import { FORM_BG_TERMS, legalTermsFromSalesTerms, salesTermsForQuotation, SYSTEM_DEFAULT_SALES_TERMS } from "../services/commercialTerms";
import { getProductReferenceAssets, getProductReferenceImage } from "../services/productReferenceImages";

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

test("loads all bundled product reference images and both quotation logos", async () => {
  const assets = await getProductReferenceAssets();
  const expectedCodes = [
    "INT_01", "INT_02.3", "INT_03.2", "INT_03.5", "INT_04.2", "INT_04.5", "INT_04.8",
    "INT_05.2", "INT_05.5", "INT_06.1", "INT_06.2",
    "OUT_01.1", "OUT_01.2", "OUT_02.1", "OUT_03.1", "OUT_04.1", "OUT_05.1", "OUT_06.1",
    "OUT_07", "OUT_08", "OUT_09.1", "OUT_10.1", "OUT_11", "OUT_12", "OUT_13", "OUT_14", "OUT_15",
  ];
  assert.deepEqual([...assets.productsByCode.keys()].sort(), expectedCodes.sort());
  assert.ok(assets.companyLogo.buffer.length > 0);
  assert.ok(assets.logo.buffer.length > 0);
  assert.equal(await getProductReferenceImage("UNKNOWN_CODE"), undefined);
});

const items = [
  { id: "a", productCode: "INT_01", productFamily: "Ván sàn Ash", productSpec: "13 x 100 x 600", description: "Ván sàn Ash 2 lớp", treatmentOption: "Thermo S", surfaceFinish: "Tự nhiên", productApplication: "Độ bền bề mặt phù hợp với các khu vực mật độ sử dụng cao", finishingOption: "FINISHED", thicknessMm: 13, widthMm: 100, lengthMm: 600, quantity: 10, quantityUnit: "m²", baseUnitPrice: 1_000_000, quotedUnitPrice: 900_000, lineDiscountPercent: 10, lineDiscountAmountVnd: 1_000_000, subtotalAmountVnd: 9_000_000, notes: "Quy cách theo xác nhận của khách" },
  { id: "b", productCode: "TD_SW_P01", productFamily: "Ván vách Oak", productSpec: "12 x 120 x 1200", description: "Ván vách Oak", finishingOption: "UNFINISHED", thicknessMm: 12, widthMm: 120, lengthMm: 1200, quantity: 5, quantityUnit: "m²", baseUnitPrice: 800_000, quotedUnitPrice: 760_000, lineDiscountPercent: 5, lineDiscountAmountVnd: 200_000, subtotalAmountVnd: 3_800_000 },
];

function asArrayBuffer(buffer: Buffer): ArrayBuffer {
  const copy = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(copy).set(buffer);
  return copy;
}

test("exports multi-item quotation using the Form BG layout and computed totals", async () => {
  const buffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, items, orderDiscountPercent: 10, approvalStatus: "PENDING_SALES_MGR" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  assert.match(sheet.headerFooter.oddHeader ?? "", /DRAFT/);
  assert.equal(FORM_BG_TERMS.length, 5);
  assert.deepEqual(legalTermsFromSalesTerms(SYSTEM_DEFAULT_SALES_TERMS).map((term) => term.split("\n")[0]), [...FORM_BG_TERMS]);
  assert.equal(sheet.getCell("C1").value, "CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH (TRẦN ĐỨC HOMES)");
  assert.equal(sheet.getCell("G15").value, "Độ dày (mm)");
  assert.equal(sheet.getCell("H15").value, "Chiều rộng (mm)");
  assert.equal(sheet.getCell("I15").value, "Chiều dài (m)");
  assert.equal(sheet.getCell("D16").value, "Ván sàn Ash");
  assert.equal(sheet.getCell("D17").value, "Ván vách Oak");
  assert.equal(sheet.getCell("E16").value, "Ván sàn Ash 2 lớp\nCông nghệ: Thermo S\nỨng dụng: Độ bền bề mặt phù hợp với các khu vực mật độ sử dụng cao");
  assert.equal(sheet.getCell("F16").value, "Tự nhiên · Sơn hoàn thiện");
  assert.equal(sheet.getCell("I16").value, 0.6);
  assert.equal(sheet.getCell("L16").value, 1_000_000);
  assert.equal(sheet.getCell("M16").value, 0.9);
  assert.equal(sheet.getCell("N16").value, 1_000_000);
  assert.equal(sheet.getCell("O16").value, 900_000);
  assert.equal(sheet.getCell("P16").value, 9_000_000);
  assert.equal(sheet.getCell("Q16").value, "Quy cách theo xác nhận của khách");
  assert.equal(sheet.getCell("P19").value, 14_000_000);
  assert.equal(sheet.getCell("P20").value, 1_200_000);
  assert.equal(sheet.getCell("P21").value, 12_800_000);
  assert.equal(sheet.getCell("P22").value, 1_280_000);
  assert.equal(sheet.getCell("P23").value, 11_520_000);
  assert.equal(sheet.getCell("P24").value, 0);
  assert.equal(sheet.getCell("P25").value, 11_520_000);
  assert.equal(sheet.getCell("P26").value, 921_600);
  assert.equal(sheet.getCell("P27").value, 12_441_600);
  assert.match(String(sheet.getCell("A29").value), /Điều khoản và điều kiện thương mại/i);
  assert.match(sheet.getRows(1, sheet.rowCount)?.map((row) => String(row.getCell(1).value ?? "")).join("\n") ?? "", /DỰ THẢO/);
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
  assert.equal(sheet.getCell("L16").value, 500_000);
  assert.equal(sheet.getCell("P16").value, 1_000_000);
  assert.equal(sheet.getCell("P25").value, 100_000);
  assert.equal(sheet.getCell("P26").value, 1_100_000);
  assert.ok(!sheet.getRows(1, sheet.rowCount)?.some((row) => String(row.getCell(1).value ?? "").includes("DỰ THẢO")));
});

test("exports the mandatory payment clause even when legacy input disables it", async () => {
  const legalTerms = legalTermsFromSalesTerms(salesTermsForQuotation({ paymentTermsEnabled: false }));
  const buffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, legalTerms, approvalStatus: "APPROVED" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  const exportedText = sheet.getRows(1, sheet.rowCount)?.map((row) => String(row.getCell(1).value ?? "")).join("\n") ?? "";
  assert.ok(exportedText.includes(FORM_BG_TERMS[3]));
  assert.ok(exportedText.includes(FORM_BG_TERMS[2]));
});

test("exports an AUD quotation with one fee row after the order multiplier", async () => {
  const buffer = await generateCustomerQuotationSpreadsheet({
    ...baseInput, items, currency: "AUD", exchangeRateVndPerUnit: 20_000, vatRate: 0,
    incoterm: "CIF Incoterms 2020", destinationPort: "Vancouver, Canada", freightVnd: 100_000,
    insuranceVnd: 20_000, orderDiscountPercent: 10,
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(buffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  assert.equal(sheet.getCell("K16").value, 10);
  assert.equal(sheet.getCell("L16").value, 50);
  assert.equal(sheet.getCell("P16").value, 450);
  assert.match(String(sheet.getCell("A9").value), /CIF Incoterms 2020.*Vancouver, Canada/);
  assert.equal(sheet.getCell("K24").value, "Phụ phí (tạm tính)");
  assert.equal(sheet.getCell("P24").value, 5.4);
  assert.equal(sheet.getCell("P25").value, 581.4);
  assert.equal(sheet.getCell("P27").value, 581.4);
  assert.ok(sheet.getRows(1, sheet.rowCount)?.some((row) => String(row.getCell(1).value ?? "").includes("1 AUD = 20.000 VND")));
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
  assert.ok((buffer.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length >= 2);
});

test("embeds exact-code product images in customer PDF and Excel line items", async () => {
  const assets = await getProductReferenceAssets();
  const productCodes = ["INT_01", "OUT_01.1"];
  for (const code of productCodes) assert.ok(assets.productsByCode.has(code), `Missing reference image for ${code}`);
  const imageItems = productCodes.map((productCode, index) => ({
    ...items[index],
    productCode,
  }));

  const spreadsheetBuffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, items: imageItems });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(spreadsheetBuffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  const productImageRows = sheet.getImages()
    .filter((image) => image.range.tl.nativeCol === 1)
    .map((image) => image.range.tl.nativeRow + 1)
    .sort((left, right) => left - right);
  assert.deepEqual(productImageRows, [16, 17]);

  const pdfBuffer = await generateQuotationPdf({
    ...baseInput, slaDeadline: null, subFramePackage: null, items: imageItems, approvalStatus: "APPROVED",
  });
  assert.ok((pdfBuffer.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length >= 4);
});

test("embeds the profile-matched product image for legacy single-item exports", async () => {
  const assets = await getProductReferenceAssets();
  assert.ok(assets.productsByCode.has("INT_01"));

  const spreadsheetBuffer = await generateCustomerQuotationSpreadsheet({ ...baseInput, productCode: "INT_01" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(asArrayBuffer(spreadsheetBuffer));
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  assert.ok(sheet);
  assert.deepEqual(sheet.getImages()
    .filter((image) => image.range.tl.nativeCol === 1)
    .map((image) => image.range.tl.nativeRow + 1), [16]);

  const pdfBuffer = await generateQuotationPdf({
    ...baseInput, slaDeadline: null, subFramePackage: null, productCode: "INT_01", approvalStatus: "APPROVED",
  });
  assert.ok((pdfBuffer.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length >= 3);
});

test("does not create an extra page when writing the footer", async () => {
  const buffer = await generateQuotationPdf({ ...baseInput, slaDeadline: null, subFramePackage: null, approvalStatus: "APPROVED" });
  assert.equal((buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length, 1);
});

test("repeats the quote header and footer across PDF pages", async () => {
  const manyItems = Array.from({ length: 18 }, (_, index) => ({
    ...items[index % items.length],
    id: `item-${index + 1}`,
    description: `Sản phẩm kiểm tra trang ${index + 1} với mô tả đủ dài để kiểm tra bố cục bảng.`,
  }));
  const buffer = await generateQuotationPdf({
    ...baseInput, slaDeadline: null, subFramePackage: null, items: manyItems, approvalStatus: "APPROVED",
  });
  const pageCount = (buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
  assert.ok(pageCount > 1);
  assert.ok((buffer.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length >= 2);
});
