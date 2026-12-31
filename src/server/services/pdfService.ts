import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { type ExportLineItem } from "./quotationSpreadsheetService";
import { legalTermsFromSalesTerms, SYSTEM_DEFAULT_SALES_TERMS } from "./commercialTerms";
import { roundVND } from "./mathUtils";
import { displayQuantityUnit } from "../../shared/quantityUnits";
import { getProductReferenceAssets, resolveProductReferenceImageCode } from "./productReferenceImages";
import { calculateCustomerQuotationTotals } from "./customerQuotationTotals";

export interface QuotationPdfData {
  rfqCode: string; createdAt: Date; customerName: string; salesOwner: string; slaDeadline: Date | null;
  productCategory: string; specType: string; woodFaceType: string; subFramePackage: string | null; areaSqm: number; proposedPriceVnd: number;
  productCode?: string;
  currency?: "VND" | "USD" | "AUD" | "CAD"; exchangeRateUsd?: number; exchangeRateVndPerUnit?: number;
  projectName?: string | null; customerNotes?: string | null; scope?: string | null; location?: string | null;
  issuedDate?: Date; vatRate?: 0 | 0.08 | 0.1; installationFeeVnd?: number; transportationFeeVnd?: number; approvalStatus?: string;
  items?: ExportLineItem[]; orderDiscountPercent?: number; legalTerms?: string[]; quoteValidityDays?: number; incoterm?: string | null;
  destinationPort?: string | null; freightVnd?: number; insuranceVnd?: number; otherCifFeesVnd?: number;
  draftWatermark?: string;
}

const productLabels: Record<string, string> = {
  INDOOR_FLOORING: "Ván sàn trong nhà", INDOOR_WALL_CEILING: "Vách/Trần trong nhà",
  OUTDOOR_DECKING: "Decking ngoài trời", OUTDOOR_WALL: "Vách ngoài trời", GLT: "Dầm gỗ ghép GLT", CLT: "Tấm Mass Timber CLT",
};

function resolveFont(): string | null {
  const configured = process.env.TDH_PDF_FONT_PATH;
  if (configured && existsSync(configured)) return configured;
  const localWindowsFont = "C:\\Windows\\Fonts\\arial.ttf";
  return existsSync(localWindowsFont) ? localWindowsFont : null;
}

function printable(text: string, hasFont: boolean): string {
  return hasFont ? text : text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

const date = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short" });
const dateTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
const moneyVnd = (value: number) => `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(roundVND(value))} VNĐ`;

export async function generateQuotationPdf(data: QuotationPdfData): Promise<Buffer> {
  const assets = await getProductReferenceAssets();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "portrait", margin: 30, bufferPages: true,
      info: { Title: `Báo giá ${data.rfqCode} · KD-QT01-F03`, Author: "TD Shieldwood" } });
    const chunks: Buffer[] = [];
    const font = resolveFont();
    const render = (value: string) => printable(value, Boolean(font));
    if (font) doc.font(font); else doc.font("Helvetica");
    doc.on("data", (chunk: Buffer) => chunks.push(chunk)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);

    const lines = data.items?.length ? data.items : [{ id: "legacy", productFamily: data.productCategory,
      productCode: data.productCode,
      productSpec: `${data.specType} · ${data.woodFaceType}${data.subFramePackage ? ` · ${data.subFramePackage}` : ""}`,
      description: data.specType, finishingOption: "FINISHED", quantity: data.areaSqm, quantityUnit: "m²", baseUnitPrice: data.proposedPriceVnd,
      quotedUnitPrice: data.proposedPriceVnd, subtotalAmountVnd: data.proposedPriceVnd * data.areaSqm }];
    const vatRate = data.vatRate ?? 0.08;
    if (vatRate !== 0 && vatRate !== 0.08 && vatRate !== 0.1) throw new RangeError("VAT rate must be 0%, 8%, or 10%");
    const installationFee = data.installationFeeVnd ?? 0, transportationFee = data.transportationFeeVnd ?? 0;
    const freight = data.freightVnd ?? 0, insurance = data.insuranceVnd ?? 0, otherCifFees = data.otherCifFeesVnd ?? 0;
    for (const [label, value] of [["freight", freight], ["insurance", insurance], ["other CIF fees", otherCifFees]] as const) {
      if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be a non-negative finite VND amount`);
    }
    const totals = calculateCustomerQuotationTotals({
      items: lines, orderDiscountPercent: data.orderDiscountPercent ?? 0, vatRate,
      installationFeeVnd: installationFee, transportationFeeVnd: transportationFee,
      freightVnd: freight, insuranceVnd: insurance, otherCifFeesVnd: otherCifFees,
    });
    const currency = data.currency ?? "VND";
    const exchangeRateCandidate = currency === "VND" ? 1
      : data.exchangeRateVndPerUnit ?? (currency === "USD" ? data.exchangeRateUsd : undefined);
    if (typeof exchangeRateCandidate !== "number" || !Number.isFinite(exchangeRateCandidate) || exchangeRateCandidate <= 0) {
      throw new RangeError("A positive VND-per-currency-unit exchange rate is required");
    }
    const exchangeRate = exchangeRateCandidate;
    const currencyPrefix = currency === "AUD" ? "A$" : currency === "CAD" ? "C$" : currency === "USD" ? "$" : "";
    const money = (value: number) => currency === "VND" ? moneyVnd(value)
      : `${currencyPrefix}${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(roundVND(value) / exchangeRate)} ${currency}`;
    const termList = data.legalTerms ?? legalTermsFromSalesTerms(SYSTEM_DEFAULT_SALES_TERMS);
    const approved = data.approvalStatus === "APPROVED" || data.approvalStatus === "AUTO_APPROVED";
    const startX = 30, pageRight = doc.page.width - 30, pageWidth = pageRight - startX;
    const widths = [20, 38, 63, 90, 43, 29, 29, 29, 25, 34, 65, 70];
    const headers = ["STT", "Mã sản phẩm", "Profile", "Mô tả sản phẩm", "Bề mặt hoàn thiện",
      "Độ dày (mm)", "Chiều rộng (mm)", "Chiều dài (m)", "Đơn vị", "Số lượng",
      `Đơn giá (${currency})`, `Thành tiền (${currency})`];
    const tableWidth = widths.reduce((sum, width) => sum + width, 0);
    const tableHeaderHeight = 38;
    const contentBottom = doc.page.height - 60;
    const deliveryTerms = [data.incoterm?.trim(), data.destinationPort?.trim() ? `Cảng đến: ${data.destinationPort.trim()}` : ""].filter(Boolean).join(" · ");
    const drawBranding = (continuation: boolean) => {
      const companyX = startX + 108;
      const companyWidth = pageWidth - 196;
      doc.image(assets.companyLogo.buffer, startX, 12, { fit: [96, 42] });
      doc.fillColor("#111827").fontSize(7.5).text(render("CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH"), companyX, 15, { width: companyWidth });
      doc.fontSize(5.8).text(render("Văn phòng: 40 Phùng Khắc Khoan, Phường Tân Định, TP. HCM."), companyX, 27, { width: companyWidth });
      doc.text(render("Nhà máy: Lô 7-1,2,3, đường D2 và N6, KCN Nam Tân Uyên mở rộng, P. Bình Cơ, TP. HCM."), companyX, 36, { width: companyWidth });
      doc.text(render("Điện thoại: (+84) 0274 3 718 111"), companyX, 45, { width: 160 });
      doc.text(render("Email: sales@tranduchomes.com"), companyX + 165, 45, { width: companyWidth - 165 });
      doc.image(assets.logo.buffer, pageRight - 72, 30, { fit: [70, 28] });
      doc.fillColor("#111827").fontSize(13).text(render("BẢNG BÁO GIÁ"), startX, 68, { width: pageWidth, align: "center" });
      doc.strokeColor("#1f2937").lineWidth(0.8).moveTo(startX, 92).lineTo(pageRight, 92).stroke();
      if (continuation) {
        doc.fontSize(7).text(render(`Mã báo giá: ${data.rfqCode}`), startX, 99);
        return 114;
      }
      doc.fontSize(7).text(render(`Kính gửi: ${data.customerName}`), startX, 100, { width: 285 });
      doc.text(render(`Dự án: ${data.projectName || "—"}`), startX, 111, { width: 285 });
      doc.text(render(`Hạng mục: ${data.scope || "Giải pháp TD Shieldwood"}`), startX, 122, { width: 285 });
      doc.text(render(`Địa điểm: ${data.location || "—"}`), startX, 133, { width: 285 });
      doc.text(render(`Mã báo giá: ${data.rfqCode}`), 340, 100, { width: 225 });
      doc.text(render(`Ngày báo giá: ${date.format(data.issuedDate ?? data.createdAt)}`), 340, 111, { width: 225 });
      doc.text(render(`Hiệu lực: ${data.quoteValidityDays ?? 30} ngày`), 340, 122, { width: 225 });
      doc.fontSize(7).text(render("Xin trân trọng cảm ơn quý khách hàng đã quan tâm đến các giải pháp của Trần Đức Homes."), startX, 150, { width: pageWidth });
      if (deliveryTerms) doc.fontSize(6.5).text(render(`Điều kiện giao hàng: ${deliveryTerms}`), startX, 163, { width: pageWidth });
      if (currency !== "VND") doc.fontSize(6.5).text(render(`Tỷ giá: 1 ${currency} = ${exchangeRate.toLocaleString("vi-VN")} VND`), startX, 173, { width: pageWidth });
      return 184;
    };
    const drawTableHeader = (top: number) => {
      let x = startX;
      doc.fillColor("#d1d5db").rect(startX, top, tableWidth, tableHeaderHeight).fill();
      doc.strokeColor("#374151").lineWidth(0.5).rect(startX, top, tableWidth, tableHeaderHeight).stroke();
      headers.forEach((header, index) => {
        const align = index >= 9 ? "right" : index >= 5 && index <= 8 ? "center" : "left";
        doc.fillColor("#111827").fontSize(5.2).text(render(header), x + 2, top + 3, {
          width: widths[index] - 4, height: tableHeaderHeight - 5, align, lineGap: 0.4,
        });
        x += widths[index];
      });
      return top + tableHeaderHeight;
    };
    const addContinuationPage = (repeatTableHeader: boolean) => {
      doc.addPage({ size: "A4", layout: "portrait", margin: 30 });
      const nextTop = drawBranding(true);
      return repeatTableHeader ? drawTableHeader(nextTop) : nextTop;
    };
    let y = drawTableHeader(drawBranding(false));
    const finishLabels: Record<string, string> = {
      UNFINISHED: "Ván mộc", FINISHED: "Sơn hoàn thiện", FINISHED_WITH_ACCESSORIES: "Sơn + VTP",
    };
    lines.forEach((item, index) => {
      const description = [item.description ?? item.productSpec, item.treatmentOption ? `Công nghệ: ${item.treatmentOption}` : "",
        item.productApplication ? `Ứng dụng: ${item.productApplication}` : "",
        item.notes?.trim() ? `Ghi chú: ${item.notes.trim()}` : ""].filter(Boolean).join("\n");
      const cells = [String(index + 1), item.productCode ?? "", productLabels[item.productFamily] ?? item.productFamily, description,
        [item.surfaceFinish, finishLabels[item.finishingOption] ?? item.finishingOption].filter(Boolean).join(" · "),
        item.thicknessMm == null ? "—" : String(item.thicknessMm),
        item.widthMm == null ? "—" : String(item.widthMm),
        item.lengthMm == null ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(item.lengthMm / 1_000),
        displayQuantityUnit(item.quantityUnit),
        new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(item.quantity),
        money(item.quotedUnitPrice), money(item.subtotalAmountVnd)];
      doc.fontSize(5.5);
      const heights = cells.map((cell, column) => doc.heightOfString(render(cell), { width: widths[column] - 4, lineGap: 0.7 }));
      const rowHeight = Math.max(36, Math.max(...heights) + 8);
      if (y + rowHeight > contentBottom) y = addContinuationPage(true);
      let x = startX;
      doc.fillColor(index % 2 ? "#f8fafc" : "#ffffff").rect(startX, y, tableWidth, rowHeight).fill();
      doc.strokeColor("#6b7280").lineWidth(0.35).rect(startX, y, tableWidth, rowHeight).stroke();
      cells.forEach((cell, column) => {
        const align = column >= 10 ? "right" : column >= 5 && column <= 9 ? "center" : "left";
        const imageCode = column === 2
          ? resolveProductReferenceImageCode(item.productCode, item.productFamily) : undefined;
        const productImage = imageCode ? assets.productsByCode.get(imageCode) : undefined;
        if (productImage) {
          doc.image(productImage.buffer, x + 2, y + 5, { fit: [widths[column] - 4, 25] });
        } else {
          doc.fillColor("#111827").fontSize(5.5).text(render(cell), x + 2, y + 4, {
            width: widths[column] - 4, height: rowHeight - 6, lineGap: 0.7, align,
          });
        }
        x += widths[column];
      });
      y += rowHeight;
    });
    if (data.customerNotes?.trim()) {
      const note = render(`Ghi chú chung: ${data.customerNotes.trim()}`);
      doc.fontSize(8);
      const noteHeight = doc.heightOfString(note, { width: tableWidth - 16, lineGap: 1 }) + 10;
      if (y + noteHeight > contentBottom) y = addContinuationPage(false);
      doc.fillColor("#f8fafc").rect(startX, y, tableWidth, noteHeight).fill();
      doc.strokeColor("#6b7280").lineWidth(0.35).rect(startX, y, tableWidth, noteHeight).stroke();
      doc.fillColor("#111827").text(note, startX + 8, y + 5, { width: tableWidth - 16, lineGap: 1 });
      y += noteHeight + 8;
    }
    const totalRows = [
      ["TỔNG TIỀN VẬT TƯ SAU CHIẾT KHẤU", money(totals.subtotalVnd)],
      ["PHỤ PHÍ (TẠM TÍNH)", totals.feesVnd > 0 ? money(totals.feesVnd) : "Không bao gồm"],
      ["THÀNH TIỀN TỔNG (CHƯA BAO GỒM GTGT)", money(totals.beforeVatVnd)],
      [`GTGT ${Math.round(vatRate * 100)}%`, money(totals.vatVnd)],
      ["TỔNG GIÁ TRỊ ĐƠN HÀNG", money(totals.grandTotalVnd)],
    ] as Array<[string, string]>;
    const totalRowHeight = 16;
    const totalTableHeight = totalRows.length * totalRowHeight;
    if (y + totalTableHeight + 8 > contentBottom) y = addContinuationPage(false);
    y += 8;
    const totalValueX = pageRight - 150;
    for (const [index, [label, value]] of totalRows.entries()) {
      const isGrandTotal = index === totalRows.length - 1;
      doc.fillColor(isGrandTotal ? "#e5e7eb" : "#ffffff").rect(startX, y, pageWidth, totalRowHeight).fill();
      doc.strokeColor("#374151").lineWidth(0.4).rect(startX, y, pageWidth, totalRowHeight).stroke();
      doc.moveTo(totalValueX, y).lineTo(totalValueX, y + totalRowHeight).stroke();
      doc.fillColor("#111827").fontSize(isGrandTotal ? 7 : 6.5)
        .text(render(label), startX + 7, y + 4, { width: totalValueX - startX - 12, height: totalRowHeight - 5 });
      doc.fontSize(isGrandTotal ? 7 : 6.5)
        .text(render(value), totalValueX + 5, y + 4, { width: pageRight - totalValueX - 10, height: totalRowHeight - 5, align: "right" });
      y += totalRowHeight;
    }
    if (y + 25 > contentBottom) y = addContinuationPage(false);
    doc.fillColor("#111827").fontSize(8).text(render("ĐIỀU KHOẢN VÀ ĐIỀU KIỆN"), startX, y + 5);
    y += 20;
    for (const [index, term] of termList.entries()) {
      const text = render(`${index + 1}. ${term}`);
      doc.fontSize(6.8);
      const height = doc.heightOfString(text, { width: pageWidth, lineGap: 1 }) + 4;
      if (y + height > contentBottom) y = addContinuationPage(false);
      doc.fillColor("#111827").fontSize(6.8).text(text, startX, y, { width: pageWidth, lineGap: 1 });
      y += height;
    }
    if (y + 42 > contentBottom) y = addContinuationPage(false);
    y += 10;
    const signatureColumnWidth = pageWidth / 2;
    doc.fontSize(7).text(render("CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH"), startX, y, { width: signatureColumnWidth, align: "center" });
    doc.text(render("ĐẠI DIỆN KHÁCH HÀNG"), startX + signatureColumnWidth, y, { width: signatureColumnWidth, align: "center" });
    doc.fontSize(6.5).text(render("GIÁM ĐỐC VẬN HÀNH"), startX, y + 12, { width: signatureColumnWidth, align: "center" });
    doc.fontSize(6.5).text(render("MAI ĐỖ THÙY DUNG"), startX, y + 20, { width: signatureColumnWidth, align: "center" });
    doc.text(render("Ký và ghi rõ họ tên"), startX + signatureColumnWidth, y + 12, { width: signatureColumnWidth, align: "center" });
    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index++) {
      doc.switchToPage(index);
      if (!approved) doc.save().rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] }).fontSize(36).fillColor("#e2e8f0")
        .text(render(data.draftWatermark?.trim() || "DỰ THẢO (DRAFT)"), startX, doc.page.height / 2 - 18, { width: pageWidth, align: "center" }).restore();
      const footerLineY = doc.page.height - 45;
      doc.strokeColor("#64748b").lineWidth(0.5).moveTo(startX, footerLineY).lineTo(pageRight, footerLineY).stroke();
      doc.fontSize(6.5).fillColor("#64748b").text(render("www.tranduchomes.com"), startX, footerLineY + 5, { width: pageWidth, align: "center", lineBreak: false });
      doc.text(String(index + 1), pageRight - 30, footerLineY + 5, { width: 30, align: "right", lineBreak: false });
    }
    doc.end();
  });
}

export function safePdfFilename(rfqCode: string): string { return `${basename(rfqCode).replace(/[^A-Za-z0-9_-]/g, "_")}-quote.pdf`; }
