"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";
import { approvalStatusLabel } from "../lib/uiLabels";
import { useEscapeKey } from "../lib/useEscapeKey";

import { useEffect, useState } from "react";
import ActionIcon from "./ActionIcon";
import { salesQuantityUnitLabel } from "../lib/salesQuantityPresentation";

type SalesRfqDetail = {
  rfqCode: string;
  customerName: string;
  projectName?: string | null;
  customerNotes?: string | null;
  internalNotes?: string | null;
  productCategory: string;
  specType: string;
  woodFaceType: string;
  areaSqm: number;
  baseTargetPriceVnd?: number;
  proposedPriceVnd: number;
  proposedTotalVnd?: number;
  salesMultiplier: number;
  quoteVersion: string;
  approvalStatus: string;
  dealStatus?: "PENDING" | "WIN" | "LOST" | null;
  rejectionReason?: string | null;
  items?: Array<{ id: string; productCode?: string; productFamily: string; productSpec: string; description?: string; finishingOption: string; quantity: number; quantityUnit: string; notes?: string; internalNotes?: string; quotedUnitPrice?: number; subtotalAmountVnd?: number }>;
  subtotalVnd?: number;
  vatRate?: 0.08 | 0.1;
  vatVnd?: number;
  grandTotalVnd?: number;
};

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });

export default function SalesRfqDetailModal({ quotationId, onClose, onPreviewPdf }: { quotationId: string; onClose: () => void; onPreviewPdf: (rfqCode: string) => void }) {
  const [detail, setDetail] = useState<SalesRfqDetail | null>(null);
  const [error, setError] = useState("");
  useEscapeKey(onClose);

  useEffect(() => {
    const controller = new AbortController();
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    void fetch(`/api/v1/quotations/${quotationId}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được báo giá");
      setDetail(body as SalesRfqDetail);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(friendlyErrorMessage(cause, "Không tải được báo giá"));
    });
    return () => controller.abort();
  }, [quotationId]);

  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/40 p-2 sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label="Chi tiết báo giá Sales" className="flex max-h-[calc(100dvh_-_2rem)] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="flex items-start justify-between border-b border-slate-200 bg-white p-5">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-tdh-700">Chi tiết báo giá</p><h2 className="mt-1 text-xl font-bold">{detail?.rfqCode ?? "Đang tải báo giá…"}</h2></div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
      {error ? <p role="alert" className="m-5 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>
        : !detail ? <p className="p-6 text-sm text-slate-500">Đang tải dữ liệu…</p>
          : <div className="space-y-5 p-5">
            {detail.approvalStatus === "UNCONFIGURED" && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-semibold">Yêu cầu đang được xử lý thủ công</p><p className="mt-1">Hồ sơ chưa đủ dữ liệu cấu hình để tính giá trong ứng dụng. Không có giá tự động được tạo; Phòng Kỹ thuật sẽ nhận yêu cầu để tiếp tục quy trình.</p></div>}
            {detail.rejectionReason && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><p className="text-xs font-semibold uppercase text-amber-900">Góp ý cần xử lý</p><p className="mt-1 text-sm text-amber-950">{detail.rejectionReason}</p></div>}
            <dl className="grid gap-3 sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Khách hàng</dt><dd className="font-semibold">{detail.customerName}</dd></div>
              <div><dt className="text-xs text-slate-500">Dự án</dt><dd className="font-semibold">{detail.projectName || "—"}</dd></div>
              <div><dt className="text-xs text-slate-500">Sản phẩm</dt><dd className="font-semibold">{detail.productCategory} · {detail.specType} · {detail.woodFaceType}</dd></div>
              <div><dt className="text-xs text-slate-500">Phiên bản / Trạng thái duyệt</dt><dd className="font-semibold">{detail.quoteVersion} · {approvalStatusLabel(detail.approvalStatus)}</dd></div>
              {detail.dealStatus && <div><dt className="text-xs text-slate-500">Tình trạng đơn hàng</dt><dd className="font-semibold">{approvalStatusLabel(detail.dealStatus)}</dd></div>}
            </dl>
            {detail.customerNotes?.trim() && <details className="rounded-xl border border-tdh-200 bg-tdh-50 p-4"><summary className="cursor-pointer text-sm font-semibold">Ghi chú chung cho khách hàng</summary><p className="mt-2 whitespace-pre-wrap text-sm">{detail.customerNotes}</p></details>}
            {detail.internalNotes?.trim() && <details className="rounded-xl border border-amber-200 bg-amber-50 p-4"><summary className="cursor-pointer text-sm font-semibold text-amber-950">Ghi chú nội bộ</summary><p className="mt-2 whitespace-pre-wrap text-sm text-amber-900">{detail.internalNotes}</p></details>}
            {detail.items?.length ? <section className="overflow-hidden rounded-xl border"><h3 className="bg-slate-100 px-4 py-3 font-semibold">{detail.approvalStatus === "UNCONFIGURED" ? "Thông tin yêu cầu" : "Hạng mục báo giá"}</h3><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b text-left text-xs text-slate-500"><th className="px-3 py-2">Sản phẩm</th><th className="px-3 py-2">Hoàn thiện</th><th className="px-3 py-2">Số lượng</th><th className="px-3 py-2">ĐVT</th><th className="px-3 py-2">Đơn giá</th><th className="px-3 py-2">Thành tiền</th></tr></thead><tbody>{detail.items.map((item) => <tr key={item.id} className="border-b"><td className="px-3 py-2">{item.productCode ?? item.productFamily} · {item.productSpec}{item.notes?.trim() && <details className="mt-1 text-xs text-slate-600"><summary className="cursor-pointer">Ghi chú khách hàng</summary><span className="mt-1 block whitespace-pre-wrap">{item.notes}</span></details>}{item.internalNotes?.trim() && <details className="mt-1 text-xs font-medium text-amber-800"><summary className="cursor-pointer">Ghi chú nội bộ</summary><span className="mt-1 block whitespace-pre-wrap">{item.internalNotes}</span></details>}</td><td className="px-3 py-2">{item.finishingOption}</td><td className="whitespace-nowrap px-3 py-2 tabular-nums">{item.quantity.toLocaleString("vi-VN")}</td><td className="whitespace-nowrap px-3 py-2">{salesQuantityUnitLabel(item.quantityUnit)}</td><td className="whitespace-nowrap px-3 py-2 tabular-nums">{detail.approvalStatus === "UNCONFIGURED" ? "Chưa tính" : money.format(item.quotedUnitPrice ?? 0)}</td><td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">{detail.approvalStatus === "UNCONFIGURED" ? "Chưa tính" : money.format(item.subtotalAmountVnd ?? 0)}</td></tr>)}</tbody></table></div>{detail.approvalStatus !== "UNCONFIGURED" && <div className="space-y-1 p-4 text-sm"><p className="flex justify-between gap-3"><span>Cộng tiền hàng</span><strong className="whitespace-nowrap tabular-nums">{money.format(detail.subtotalVnd ?? 0)}</strong></p><p className="flex justify-between gap-3"><span>Thuế GTGT ({Math.round((detail.vatRate ?? 0.08) * 100)}%)</span><strong className="whitespace-nowrap tabular-nums">{money.format(detail.vatVnd ?? 0)}</strong></p><p className="flex justify-between gap-3 border-t pt-2"><span>Tổng thanh toán</span><strong className="whitespace-nowrap tabular-nums">{money.format(detail.grandTotalVnd ?? detail.proposedTotalVnd ?? 0)}</strong></p></div>}</section>
              : <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Giá niêm yết gốc / m²</p><p className="mt-1 whitespace-nowrap font-bold tabular-nums">{detail.baseTargetPriceVnd == null ? "—" : money.format(detail.baseTargetPriceVnd)}</p></div>
              <div className="rounded-xl border border-tdh-200 bg-tdh-50 p-4"><p className="text-xs text-slate-500">Giá chào / m²</p><p className="mt-1 whitespace-nowrap font-bold tabular-nums text-tdh-800">{money.format(detail.proposedPriceVnd)}</p></div>
              <div className="rounded-xl border border-tdh-200 bg-tdh-50 p-4"><p className="text-xs text-slate-500">Tổng báo giá · {detail.areaSqm.toLocaleString("vi-VN")} m²</p><p className="mt-1 whitespace-nowrap font-bold tabular-nums text-tdh-800">{money.format(detail.proposedTotalVnd ?? detail.proposedPriceVnd * detail.areaSqm)}</p></div>
            </div>}
          </div>}
      </div>
      <footer className="app-modal-footer flex flex-wrap justify-end gap-2">
        {detail && ["AUTO_APPROVED", "APPROVED"].includes(detail.approvalStatus) && <button type="button" onClick={() => onPreviewPdf(detail.rfqCode)} className="inline-flex items-center gap-2 rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white"><ActionIcon name="pdf"/>Xem PDF</button>}
        <button type="button" onClick={onClose} className="tdh-secondary-button">Đóng</button>
      </footer>
    </section>
  </div>;
}
