import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { FORM_BG_TERMS_12, type ExportLineItem } from "./quotationSpreadsheetService";
import { roundVND } from "./mathUtils";
import { displayQuantityUnit } from "../../shared/quantityUnits";

export interface QuotationPdfData {
  rfqCode: string; createdAt: Date; customerName: string; salesOwner: string; slaDeadline: Date | null;
  productCategory: string; specType: string; woodFaceType: string; subFramePackage: string | null; areaSqm: number; proposedPriceVnd: number;
  currency?: "VND" | "USD"; exchangeRateUsd?: number; projectName?: string | null; customerNotes?: string | null; scope?: string | null; location?: string | null;
  issuedDate?: Date; vatRate?: 0.08 | 0.1; installationFeeVnd?: number; transportationFeeVnd?: number; approvalStatus?: string;
  items?: ExportLineItem[]; legalTerms?: string[];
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

export function generateQuotationPdf(data: QuotationPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30, bufferPages: true,
      info: { Title: `Báo giá ${data.rfqCode} · KD-QT01-F03`, Author: "TD Shieldwood" } });
    const chunks: Buffer[] = [];
    const font = resolveFont();
    const render = (value: string) => printable(value, Boolean(font));
    if (font) doc.font(font); else doc.font("Helvetica");
    doc.on("data", (chunk: Buffer) => chunks.push(chunk)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);

    const lines = data.items?.length ? data.items : [{ id: "legacy", productFamily: productLabels[data.productCategory] ?? data.productCategory,
      productSpec: `${data.specType} · ${data.woodFaceType}${data.subFramePackage ? ` · ${data.subFramePackage}` : ""}`,
      description: data.specType, finishingOption: "FINISHED", quantity: data.areaSqm, quantityUnit: "m²", baseUnitPrice: data.proposedPriceVnd,
      quotedUnitPrice: data.proposedPriceVnd, subtotalAmountVnd: data.proposedPriceVnd * data.areaSqm }];
    const vatRate = data.vatRate ?? 0.08;
    if (vatRate !== 0.08 && vatRate !== 0.1) throw new RangeError("VAT rate must be 8% or 10%");
    const installationFee = data.installationFeeVnd ?? 0, transportationFee = data.transportationFeeVnd ?? 0;
    const subtotal = roundVND(lines.reduce((sum, item) => sum + item.subtotalAmountVnd, 0));
    const beforeVat = roundVND(subtotal + installationFee + transportationFee);
    const vat = roundVND(beforeVat * vatRate), grandTotal = roundVND(beforeVat + vat);
    const exchangeRate = data.exchangeRateUsd || 26_100;
    const money = (value: number) => data.currency === "USD"
      ? `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(roundVND(value) / exchangeRate)} USD`
      : moneyVnd(value);
    const termList = data.legalTerms ?? FORM_BG_TERMS_12;
    const approved = data.approvalStatus === "APPROVED" || data.approvalStatus === "AUTO_APPROVED";
    doc.fillColor("#14532d").fontSize(14).text(render("CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH (TRẦN ĐỨC HOMES)"), 30, 28, { width: 600 });
    doc.fillColor("#111827").fontSize(8).text(render("Văn phòng: Phòng 901, Tòa nhà Waterfront, 01 Tôn Đức Thắng, Phường Bến Nghé, Quận 1, TP. HCM."), 30, 47);
    doc.text(render("Nhà máy: 69/13 Bình Chuẩn 42, P. Bình Chuẩn, TP. Thuận An, Tỉnh Bình Dương. | (+84) 988 897 997 | sales@tranduchomes.com"), 30, 59, { width: 570 });
    doc.fillColor("#1e3a8a").fontSize(10).text(render("KD-QT01-F03"), 690, 28, { width: 120, align: "right" });
    doc.fillColor("#111827").fontSize(8).text(render("Ngày BH: 01/09/2025 | Phiên bản: 02"), 625, 42, { width: 185, align: "right" });
    doc.fillColor("#111827").fontSize(16).text(render("BẢNG CHÀO GIÁ"), 30, 78, { width: 780, align: "center" });
    doc.fontSize(8).text(render(`Kính gửi: ${data.customerName}`), 30, 103, { width: 365 });
    doc.text(render(`Dự án: ${data.projectName || "—"}`), 30, 116, { width: 365 });
    doc.text(render(`Hạng mục: ${data.scope || "Giải pháp TD Shieldwood"}`), 30, 129, { width: 365 });
    doc.text(render(`Địa điểm: ${data.location || "Theo thông tin dự án"}`), 30, 142, { width: 365 });
    doc.text(render(`Mã báo giá: ${data.rfqCode}`), 420, 103, { width: 390 });
    doc.text(render(`Ngày phát hành: ${date.format(data.issuedDate ?? data.createdAt)} · Hiệu lực: 30 ngày`), 420, 116, { width: 390 });
    doc.text(render(`Người lập: ${data.salesOwner}`), 420, 129, { width: 390 });
    doc.fontSize(8).text(render("Xin được trân trọng cảm ơn quý khách hàng quan tâm đến các giải pháp của Trần Đức Homes. Chúng tôi xin trân trọng gửi đến quý khách hàng Bảng chào giá như sau:"), 30, 160, { width: 780 });

    const widths = [24, 48, 72, 144, 31, 31, 34, 32, 48, 84, 94, 130];
    const headers = ["STT", "Code", "Hạng mục", "Mô tả chi tiết", "Dày", "Rộng", "Dài", "ĐVT", "Số lượng", `Đơn giá (${data.currency ?? "VND"})`, `Thành tiền (${data.currency ?? "VND"})`, "Ghi chú"];
    const startX = 30, tableWidth = widths.reduce((a, b) => a + b, 0);
    let y = 184;
    const drawHeader = () => {
      let x = startX;
      doc.fillColor("#334155").rect(startX, y, tableWidth, 30).fill();
      headers.forEach((header, index) => { doc.fillColor("#ffffff").fontSize(7).text(render(header), x + 2, y + 4, { width: widths[index] - 4, height: 23, align: index >= 8 && index <= 10 ? "right" : "left" }); x += widths[index]; });
      y += 30;
    };
    drawHeader();
    lines.forEach((item, index) => {
      const cells = [String(index + 1), item.productCode ?? "", item.productFamily, item.description ?? `${item.productSpec} · ${item.finishingOption}`,
        item.thicknessMm == null ? "—" : String(item.thicknessMm), item.widthMm == null ? "—" : String(item.widthMm), item.lengthMm == null ? "—" : String(item.lengthMm),
        displayQuantityUnit(item.quantityUnit), new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(item.quantity), money(item.quotedUnitPrice), money(item.subtotalAmountVnd), item.notes ?? ""];
      doc.fontSize(7);
      const heights = cells.map((cell, col) => doc.heightOfString(render(cell), { width: widths[col] - 5, lineGap: 1 }));
      const rowHeight = Math.max(25, Math.max(...heights) + 8);
      if (y + rowHeight > 550) { doc.addPage({ size: "A4", layout: "landscape", margin: 30 }); y = 40; drawHeader(); }
      let x = startX;
      doc.fillColor(index % 2 ? "#f8fafc" : "#ffffff").rect(startX, y, tableWidth, rowHeight).fill();
      cells.forEach((cell, col) => { doc.fillColor("#111827").fontSize(7).text(render(cell), x + 2, y + 4, { width: widths[col] - 5, height: rowHeight - 5, lineGap: 1, align: col >= 8 && col <= 10 ? "right" : "left" }); x += widths[col]; });
      doc.strokeColor("#cbd5e1").rect(startX, y, tableWidth, rowHeight).stroke();
      y += rowHeight;
    });
    if (data.customerNotes?.trim()) {
      const note = render(`Ghi chú chung: ${data.customerNotes.trim()}`);
      const noteHeight = doc.heightOfString(note, { width: tableWidth - 16, lineGap: 1 }) + 10;
      if (y + noteHeight > 550) { doc.addPage({ size: "A4", layout: "landscape", margin: 30 }); y = 40; }
      doc.fillColor("#f8fafc").rect(startX, y, tableWidth, noteHeight).fill();
      doc.strokeColor("#cbd5e1").rect(startX, y, tableWidth, noteHeight).stroke();
      doc.fillColor("#111827").fontSize(8).text(note, startX + 8, y + 5, { width: tableWidth - 16, lineGap: 1 });
      y += noteHeight + 8;
    }
    y += 10;
    const totals = [["CỘNG TIỀN HÀNG (SUB-TOTAL)", money(subtotal)], ["Chi phí thi công lắp đặt", installationFee ? money(installationFee) : "Không bao gồm"],
      ["Chi phí vận chuyển", transportationFee ? money(transportationFee) : "Không bao gồm"], ["CỘNG TRƯỚC THUẾ (SUB-TOTAL BEFORE VAT)", money(beforeVat)],
      [`Thuế GTGT (VAT ${Math.round(vatRate * 100)}%)`, money(vat)], ["TỔNG CỘNG THANH TOÁN (GRAND TOTAL)", money(grandTotal)]];
    for (const [label, value] of totals) {
      if (y > 555) { doc.addPage({ size: "A4", layout: "landscape", margin: 30 }); y = 40; }
      doc.fillColor("#111827").fontSize(label.includes("GRAND") ? 10 : 8).text(render(label), 520, y, { width: 170, align: "right" });
      doc.text(render(value), 695, y, { width: 115, align: "right" }); y += 14;
    }
    if (y + 80 > 565) { doc.addPage({ size: "A4", layout: "landscape", margin: 30 }); y = 40; }
    doc.moveDown(0.2).fillColor("#111827").fontSize(8).text(render("ĐIỀU KHOẢN VÀ ĐIỀU KIỆN THƯƠNG MẠI"), 30, y + 4);
    y += 18;
    termList.forEach((term, index) => {
      const text = render(`${index + 1}. ${term}`);
      doc.fontSize(6.5);
      const height = doc.heightOfString(text, { width: 780, lineGap: 1 }) + 3;
      if (y + height > 565) { doc.addPage({ size: "A4", layout: "landscape", margin: 30 }); y = 35; }
      doc.fontSize(6.5).text(text, 30, y, { width: 780, lineGap: 1 }); y += height;
    });
    if (y + 70 > 565) { doc.addPage({ size: "A4", layout: "landscape", margin: 30 }); y = 35; }
    y += 18;
    doc.fontSize(8).text(render("CÔNG TY CỔ PHẦN GIẢI PHÁP XÂY DỰNG XANH TDH"), 55, y, { width: 330, align: "center" });
    doc.text(render("ĐẠI DIỆN KHÁCH HÀNG"), 455, y, { width: 330, align: "center" });
    doc.fontSize(7).text(render("Tổng Giám đốc · Mr. PHAN MINH LÂM"), 55, y + 12, { width: 330, align: "center" });
    doc.text(render("Ký và ghi rõ họ tên"), 455, y + 12, { width: 330, align: "center" });
    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index++) {
      doc.switchToPage(index);
      if (!approved) doc.save().rotate(-30, { origin: [420, 290] }).fontSize(42).fillColor("#e2e8f0").text(render("DỰ THẢO (DRAFT)"), 230, 260, { width: 400, align: "center" }).restore();
      const footer = render(`${data.rfqCode} · KD-QT01-F03 · ${index + 1}/${range.count}`);
      doc.fontSize(7).fillColor("#64748b")
        .text(footer, (doc.page.width - doc.widthOfString(footer)) / 2, 570, { lineBreak: false });
    }
    doc.end();
  });
}

export function safePdfFilename(rfqCode: string): string { return `${basename(rfqCode).replace(/[^A-Za-z0-9_-]/g, "_")}-quote.pdf`; }
