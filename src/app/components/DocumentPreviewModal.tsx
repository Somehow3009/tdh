"use client";

import { useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { formatQuantity } from "../lib/numberFormat";

type PreviewKind = "pdf" | "excel" | "quotation-excel";

export default function DocumentPreviewModal({ kind, quotationId, rfqCode, onClose, details }: {
  kind: PreviewKind; quotationId: string; rfqCode: string; onClose: () => void;
  details?: { customerName?: string; productCategory?: string; specType?: string; woodFaceType?: string; areaSqm?: number; proposedPriceVnd?: number; costBreakdown?: Record<string, number> | null };
}) {
  const [pdfUrl, setPdfUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { currency, format: formatMoney } = useCurrency();

  useEffect(() => {
    if (kind !== "pdf") return;
    let objectUrl = "";
    fetch(`/api/v1/quotations/${quotationId}/export-pdf?currency=${currency}`, { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } })
      .then(async (response) => {
        if (!response.ok) { const body = await response.json(); throw new Error(body.error ?? "Không tạo được bản xem trước PDF"); }
        objectUrl = URL.createObjectURL(await response.blob()); setPdfUrl(objectUrl);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Không tạo được bản xem trước PDF"));
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [kind, quotationId, currency]);

  async function confirmDownload() {
    setBusy(true); setError("");
    try {
      const endpoint = kind === "pdf" ? `/api/v1/quotations/${quotationId}/export-pdf?currency=${currency}`
        : kind === "quotation-excel" ? `/api/v1/quotations/${quotationId}/export-xlsx?currency=${currency}`
          : `/api/v1/quotations/${quotationId}/costing-report.xls?currency=${currency}`;
      const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } });
      if (!response.ok) { const body = await response.json(); throw new Error(body.error ?? "Không tải được tài liệu"); }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = kind === "pdf" ? `${rfqCode}-draft-quote.pdf` : kind === "quotation-excel" ? `${rfqCode}-draft-quote.xlsx` : `${rfqCode}-costing.xls`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được tài liệu"); }
    finally { setBusy(false); }
  }

  function printPreview() {
    if (kind === "pdf" && pdfUrl) {
      const frame = document.querySelector<HTMLIFrameElement>("#document-preview-frame"); frame?.contentWindow?.print();
      return;
    }
    window.print();
  }

  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="document-preview-title" className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-4"><div><h2 id="document-preview-title" className="font-semibold">Xem trước {kind === "pdf" ? "báo giá PDF" : kind === "quotation-excel" ? "báo giá Excel" : "báo cáo Excel Costing"}</h2><p className="text-xs text-slate-500">{rfqCode} · {currency}</p></div><div className="flex items-center gap-2"><CurrencySelector /><button onClick={onClose} className="rounded-lg border px-3 py-2 text-sm">Đóng</button></div></header>
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-4">
        {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {kind === "pdf" ? pdfUrl ? <iframe id="document-preview-frame" title="Xem trước báo giá PDF" src={pdfUrl} className="h-[68vh] w-full rounded-lg border bg-white" /> : <div className="grid h-64 place-items-center text-sm text-slate-500">Đang tạo bản xem trước PDF…</div>
          : kind === "quotation-excel" ? <div className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-8 shadow-sm"><div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-center text-sm font-bold text-amber-900">BÁO GIÁ DỰ THẢO — CHƯA PHẢI BIỂU MẪU CHÍNH THỨC KD-QT01-F03</div><h3 className="text-xl font-bold text-blue-900">TẬP ĐOÀN TRẦN ĐỨC · TD SHIELDWOOD</h3><div className="grid gap-3 sm:grid-cols-2"><p><span className="text-slate-500">Mã RFQ:</span> {rfqCode}</p><p><span className="text-slate-500">Khách hàng:</span> {details?.customerName ?? "—"}</p><p><span className="text-slate-500">Sản phẩm:</span> {details?.productCategory ?? "—"} · {details?.specType ?? "—"}</p><p><span className="text-slate-500">Diện tích:</span> {details?.areaSqm ?? "—"} m²</p></div><table className="w-full border-collapse text-sm"><thead><tr className="border-y bg-slate-50 text-left"><th className="p-3">Quy cách</th><th className="p-3 text-right">Đơn giá/{currency}</th><th className="p-3 text-right">Thành tiền/{currency}</th></tr></thead><tbody><tr className="border-b"><td className="p-3">{details?.woodFaceType ?? "—"}</td><td className="p-3 text-right">{formatMoney(details?.proposedPriceVnd ?? 0, details?.costBreakdown?.exchangeRateUsd)}</td><td className="p-3 text-right">{formatMoney((details?.proposedPriceVnd ?? 0) * (details?.areaSqm ?? 0), details?.costBreakdown?.exchangeRateUsd)}</td></tr></tbody></table></div>
            : <div className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-6 shadow-sm"><div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-center text-sm font-bold text-amber-900">BÁO CÁO COSTING NỘI BỘ · XEM TRƯỚC</div><div><h3 className="font-semibold">Sheet 1 · Cost Summary</h3><p className="mt-1 text-sm text-slate-500">Tóm tắt giá vốn, tỷ lệ tài chính và giá đề xuất cho {rfqCode}.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{[["Khách hàng", details?.customerName], ["Sản phẩm", `${details?.productCategory ?? ""} · ${details?.specType ?? ""} · ${details?.woodFaceType ?? ""}`], ["Diện tích", `${details?.areaSqm ?? "—"} m²`], ["Gross Margin (Lợi nhuận gộp / Giá chào khách)", `${roundPercent(details?.costBreakdown?.grossMarginPercent ?? 0).toFixed(2)}%`], ["Nhân công (7.5% / Chi phí NVLVT trực tiếp)", formatMoney(details?.costBreakdown?.directLaborCostVnd ?? 0, details?.costBreakdown?.exchangeRateUsd)], ["Sản xuất chung (3.5% / Chi phí NVLVT trực tiếp)", formatMoney(details?.costBreakdown?.factoryOverheadCostVnd ?? 0, details?.costBreakdown?.exchangeRateUsd)]].map(([label, value]) => <div key={String(label)} className="rounded-lg border p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-medium">{value}</p></div>)}</div></div><div className="border-t pt-3"><h3 className="font-semibold">Sheet 2 · Technical BOM</h3><p className="mt-1 text-sm text-slate-500">Danh sách cấu phần kỹ thuật, quy cách, hệ số phôi gỗ, định mức và chi phí theo snapshot RFQ.</p></div></div>}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t bg-white px-5 py-4"><button onClick={printPreview} disabled={kind === "pdf" && !pdfUrl} className="rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-40">In trực tiếp</button><button onClick={() => void confirmDownload()} disabled={busy || (kind === "pdf" && !pdfUrl)} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Đang chuẩn bị…" : `Xác nhận tải về (.${kind === "pdf" ? "pdf" : kind === "quotation-excel" ? "xlsx" : "xls"})`}</button></footer>
    </section>
  </div>;
}
