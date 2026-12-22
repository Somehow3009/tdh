"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { formatQuantity } from "../lib/numberFormat";
import ActionIcon from "./ActionIcon";
import { useEscapeKey } from "../lib/useEscapeKey";

type PreviewKind = "pdf" | "excel";

export default function DocumentPreviewModal({ kind, quotationId, rfqCode, onClose, details }: {
  kind: PreviewKind; quotationId: string; rfqCode: string; onClose: () => void;
  details?: { customerName?: string; productCategory?: string; specType?: string; woodFaceType?: string; areaSqm?: number; proposedPriceVnd?: number; costBreakdown?: Record<string, number> | null };
}) {
  const [pdfUrl, setPdfUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { currency, format: formatMoney } = useCurrency();
  useEscapeKey(onClose);

  useEffect(() => {
    if (kind !== "pdf") return;
    let objectUrl = "";
    fetch(`/api/v1/quotations/${quotationId}/export-pdf`, { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } })
      .then(async (response) => {
        if (!response.ok) { const body = await response.json(); throw new Error(body.error ?? "Không tạo được bản xem trước PDF"); }
        objectUrl = URL.createObjectURL(await response.blob()); setPdfUrl(objectUrl);
      })
      .catch((cause: unknown) => setError(friendlyErrorMessage(cause, "Không tạo được bản xem trước PDF")));
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [kind, quotationId]);

  async function confirmDownload() {
    setBusy(true); setError("");
    try {
      const endpoint = kind === "pdf" ? `/api/v1/quotations/${quotationId}/export-pdf`
        : `/api/v1/quotations/${quotationId}/costing-report.xls?currency=${currency}`;
      const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } });
      if (!response.ok) { const body = await response.json(); throw new Error(body.error ?? "Không tải được tài liệu"); }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = kind === "pdf" ? `${rfqCode}-draft-quote.pdf` : `${rfqCode}-costing.xls`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được tài liệu")); }
    finally { setBusy(false); }
  }

  async function downloadCustomerSpreadsheet() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/v1/quotations/${quotationId}/export-xlsx`, {
        headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` },
      });
      if (!response.ok) { const body = await response.json(); throw new Error(body.error ?? "Không tải được báo giá Excel"); }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${rfqCode}-quotation.xlsx`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause: unknown) { setError(friendlyErrorMessage(cause, "Không tải được báo giá Excel")); }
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
    <section role="dialog" aria-modal="true" aria-labelledby="document-preview-title" className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="app-modal-header"><div><h2 id="document-preview-title" className="font-semibold">Xem trước {kind === "pdf" ? "báo giá PDF" : "báo cáo Excel Costing"}</h2><p className="text-xs text-slate-500">{rfqCode} · {kind === "pdf" ? "Tiền tệ theo cấu hình báo giá" : currency}</p></div><div className="flex items-center gap-2">{kind === "excel" && <CurrencySelector />}<button aria-label="Đóng" title="Đóng" onClick={onClose} className="rounded-lg border p-2 text-sm"><ActionIcon name="close"/></button></div></header>
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-4">
        {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {kind === "pdf" ? pdfUrl ? <iframe id="document-preview-frame" title="Xem trước báo giá PDF" src={pdfUrl} className="h-[68vh] w-full rounded-lg border bg-white" /> : <div className="grid h-64 place-items-center text-sm text-slate-500">Đang tạo bản xem trước PDF…</div>
          : <div className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-6 shadow-sm"><div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-center text-sm font-bold text-amber-900">BẢN XEM TRƯỚC BÓC TÁCH CHI PHÍ NỘI BỘ</div><div><h3 className="font-semibold">Phần 1 · Tổng hợp chi phí</h3><p className="mt-1 text-sm text-slate-500">Tóm tắt giá vốn, tỷ lệ tài chính và giá đề xuất cho {rfqCode}.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{[["Khách hàng", details?.customerName], ["Sản phẩm", `${details?.productCategory ?? ""} · ${details?.specType ?? ""} · ${details?.woodFaceType ?? ""}`], ["Diện tích", `${details?.areaSqm ?? "—"} m²`], ["Biên lợi nhuận gộp / Giá chào khách", `${roundPercent(details?.costBreakdown?.grossMarginPercent ?? 0).toFixed(2)}%`], ["Nhân công (7.5% / Chi phí NVLVT trực tiếp)", formatMoney(details?.costBreakdown?.directLaborCostVnd ?? 0, details?.costBreakdown?.exchangeRateUsd)], ["Sản xuất chung (3.5% / Chi phí NVLVT trực tiếp)", formatMoney(details?.costBreakdown?.factoryOverheadCostVnd ?? 0, details?.costBreakdown?.exchangeRateUsd)]].map(([label, value]) => <div key={String(label)} className="rounded-lg border p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-medium">{value}</p></div>)}</div></div><div className="border-t pt-3"><h3 className="font-semibold">Phần 2 · Bóc tách kỹ thuật</h3><p className="mt-1 text-sm text-slate-500">Danh sách cấu phần, quy cách, hệ số phôi gỗ, định mức và chi phí theo bản lưu báo giá.</p></div></div>}
      </div>
      <footer className="app-modal-footer"><button onClick={printPreview} disabled={kind === "pdf" && !pdfUrl} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-40"><ActionIcon name="print"/>In</button>{kind === "pdf" && <button onClick={() => void downloadCustomerSpreadsheet()} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-tdh-300 px-4 py-2.5 text-sm font-semibold text-tdh-800 disabled:opacity-40"><ActionIcon name="download"/>Tải Excel</button>}<button onClick={() => void confirmDownload()} disabled={busy || (kind === "pdf" && !pdfUrl)} className="inline-flex items-center gap-2 rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"><ActionIcon name="download"/>{busy ? "Đang chuẩn bị…" : kind === "pdf" ? "Tải PDF" : "Tải về"}</button></footer>
    </section>
  </div>;
}
