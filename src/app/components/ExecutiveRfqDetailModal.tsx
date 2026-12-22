"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import CostPriceRatioBadge from "./CostPriceRatioBadge";
import ManufacturingProcessPipeline from "./ManufacturingProcessPipeline";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import RfqDetailShell, { RfqDetailTab } from "./RfqDetailShell";
import { notifyRfqUpdated, useLiveRefresh } from "../lib/liveRefresh";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import ActionIcon from "./ActionIcon";
import { canSalesManagerDecide } from "../../server/services/approvalPolicy";
import type { MasterVersions } from "./MasterVersionBadges";
import { formatCompactNumber, formatDimensionMm, formatVolumeM3 } from "../lib/numberFormat";
import { displayQuantityUnit } from "../../shared/quantityUnits";

type RatioAssessment = { ratioPercent: number; thresholdPercent: number; compliant: boolean; drivers: string[] };
type ProcessStep = { id: string; title: string; description: string; amountVnd: number; amountKind: "stage-cost" | "cumulative-checkpoint" | "quote-price"; details: string[] };
type DiscountItem = {
  id: string; productCode: string; productSpec?: string; quantity: number; quantityUnit: string;
  lineDiscountPercent: number; multiplier?: number; baseUnitPrice?: number; quotedUnitPrice?: number;
  subtotalAmountVnd?: number; customerNotes?: string; internalNotes?: string;
};
type Details = {
  id: string; rfqCode: string; customerName: string; productCategory: string; specType: string; woodFaceType: string;
  items?: DiscountItem[]; isMultiItem?: boolean;
  areaSqm: number; proposedPriceVnd: number; calculatedFactoryCost: number; salesMultiplier: number; quoteVersion: string;
  orderDiscountPercent?: number; orderDiscountAmountVnd?: number; discountReason?: string | null;
  paymentTermsReason?: string | null; salesTerms?: {
    paymentTermsEnabled: boolean; deposit1Percent: number | null; deposit2Percent: number | null;
  };
  vatRate?: 0 | 0.08 | 0.1; vatVnd?: number; grandTotalVnd?: number;
  internalNotes?: string | null; customerNotes?: string | null;
  customerType?: "INDIVIDUAL" | "COMPANY"; projectName?: string | null; baseTargetPriceVnd?: number; proposedTotalVnd?: number; discountAmountVnd?: number; discountPercent?: number;
  costPriceRatioPercent?: number; grossMarginPercent?: number;
  approvalReason?: string;
  slaStatus: string; slaDeadline: string | null; approvalStatus: string; workflowStatus?: string; isCustomSpecPending?: boolean;
  currentStageDepartment: string | null; completedAt: string | null;
  pricingApprovedAt?: string | null; executiveApprovedAt?: string | null;
  bomItems: Array<{ componentName: string; costCategory: string; thicknessMm: number | null; yieldFactor: number; netVolumeM3: number | null; grossVolumeM3: number | null; totalCostVnd: number }>;
  costBreakdown: Record<string, number> | null;
  ratioAssessment?: RatioAssessment; processSteps?: ProcessStep[];
  masterVersions?: MasterVersions;
};

function detailQuantityLabel(detail: Details): string {
  if (!detail.items?.length) return `${formatCompactNumber(detail.areaSqm, 2)} m²`;
  const totals = new Map<string, number>();
  for (const item of detail.items) {
    const unit = displayQuantityUnit(item.quantityUnit);
    totals.set(unit, (totals.get(unit) ?? 0) + item.quantity);
  }
  return [...totals].map(([unit, quantity]) => `${formatCompactNumber(quantity, 2)} ${unit}`).join(" · ");
}

export default function ExecutiveRfqDetailModal({ quotationId, onClose }: { quotationId: string; onClose: () => void }) {
  const { format: formatMoney } = useCurrency();
  const [detail, setDetail] = useState<Details | null>(null);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [tab, setTab] = useState<RfqDetailTab>("overview");
  const [orderDiscountPercent, setOrderDiscountPercent] = useState(0);
  const [discountReason, setDiscountReason] = useState("");
  const [discountItems, setDiscountItems] = useState<DiscountItem[]>([]);
  const [discountEditsDirty, setDiscountEditsDirty] = useState(false);

  const refresh = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const response = await fetch(`/api/v1/quotations/${quotationId}/costing-details`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được báo giá");
    const loaded = body as Details;
    setDetail(loaded);
    setOrderDiscountPercent(loaded.orderDiscountPercent ?? 0);
    setDiscountReason(loaded.discountReason ?? "");
    setDiscountItems((loaded.items ?? []).filter((item): item is DiscountItem => typeof item.id === "string")
      .map((item) => ({ ...item, lineDiscountPercent: item.lineDiscountPercent ?? Math.max(0, (1 - (item.multiplier ?? 1)) * 100) })));
    setDiscountEditsDirty(false);
    setError("");
  }, [quotationId]);
  useEffect(() => { const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}"); setRole(user.role ?? ""); void refresh().catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được báo giá"))); }, [refresh]);
  useLiveRefresh(() => refresh().catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được báo giá"))));

  async function decide(decision: "APPROVE" | "REJECT") {
    const reason = decision === "REJECT" ? rejectionReason.trim() : undefined;
    if (decision === "REJECT" && !reason) return;
    if (!await confirmAction(decision === "APPROVE" ? `Phê duyệt báo giá ${detail?.rfqCode ?? "này"}?` : `Gửi yêu cầu Sales chỉnh sửa ${detail?.rfqCode ?? "này"}?`, {
      title: decision === "APPROVE" ? "Phê duyệt báo giá" : "Yêu cầu chỉnh sửa",
      confirmLabel: decision === "APPROVE" ? "Phê duyệt" : "Gửi yêu cầu",
      danger: decision === "REJECT",
    })) return;
    const previous = detail;
    if (previous) {
      const now = new Date().toISOString();
      const counterpartApproved = role === "PRICING_MANAGER" ? previous.executiveApprovedAt : previous.pricingApprovedAt;
      setDetail({ ...previous, approvalStatus: decision === "REJECT" ? "REJECTED" : (counterpartApproved || (role === "EXECUTIVE" && previous.approvalStatus === "PENDING_EXEC")) ? "APPROVED" : previous.approvalStatus,
        ...(decision === "APPROVE" && role === "PRICING_MANAGER" ? { pricingApprovedAt: now } : {}),
        ...(decision === "APPROVE" && role === "EXECUTIVE" ? { executiveApprovedAt: now } : {}),
      });
    }
    setBusy(true); setError("");
    try {
      const discountChanges = decision === "APPROVE" && role === "SALES_MANAGER" && discountEditsDirty
        ? { orderDiscountPercent, discountReason, items: discountItems.map(({ id, lineDiscountPercent }) => ({ id, lineDiscountPercent })) }
        : undefined;
      const response = await fetch(`/api/v1/quotations/${quotationId}/approve`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` }, body: JSON.stringify({ decision, ...(reason ? { reason } : {}), ...(discountChanges ? { discountChanges } : {}) }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không cập nhật được phê duyệt");
      notifyRfqUpdated(); notifyActionComplete(decision === "APPROVE" ? "Đã ghi nhận phê duyệt báo giá thành công." : "Đã gửi yêu cầu chỉnh sửa báo giá."); onClose();
    } catch (cause) { if (previous) setDetail(previous); setError(friendlyErrorMessage(cause, "Không cập nhật được phê duyệt")); }
    finally { setBusy(false); }
  }

  const canApprove = (role === "SALES_MANAGER" && detail !== null && !detail.completedAt
    && canSalesManagerDecide(detail.approvalStatus, detail.currentStageDepartment))
    || (role === "EXECUTIVE" && ["PENDING_PRICING_AND_EXEC", "PENDING_EXEC"].includes(detail?.approvalStatus ?? ""))
    || (role === "PRICING_MANAGER" && detail?.approvalStatus === "PENDING_PRICING_AND_EXEC");
  const waitingForSalesStage = role === "SALES_MANAGER" && detail?.approvalStatus === "PENDING_SALES_MGR"
    && detail.currentStageDepartment !== "SALES" && !detail.completedAt;
  const approvalReasons = detail?.approvalReason ? [detail.approvalReason] : [];
  const discountRows = discountItems.map((item) => {
    const baseUnitPrice = item.baseUnitPrice ?? item.quotedUnitPrice ?? 0;
    const lineBaseVnd = roundVND(baseUnitPrice * item.quantity);
    const quotedUnitPrice = roundVND(baseUnitPrice * (1 - item.lineDiscountPercent / 100));
    const lineSubtotalVnd = roundVND(quotedUnitPrice * item.quantity);
    return {
      ...item, baseUnitPrice, quotedUnitPrice, lineBaseVnd, lineSubtotalVnd,
      lineDiscountAmountVnd: Math.max(0, lineBaseVnd - lineSubtotalVnd),
    };
  });
  const discountTotals = {
    listSubtotalVnd: discountRows.reduce((sum, item) => sum + item.lineBaseVnd, 0),
    lineDiscountAmountVnd: discountRows.reduce((sum, item) => sum + item.lineDiscountAmountVnd, 0),
    lineDiscountedSubtotalVnd: discountRows.reduce((sum, item) => sum + item.lineSubtotalVnd, 0),
  };
  const previewOrderDiscountAmountVnd = roundVND(discountTotals.lineDiscountedSubtotalVnd * orderDiscountPercent / 100);
  const previewSubtotalVnd = Math.max(0, discountTotals.lineDiscountedSubtotalVnd - previewOrderDiscountAmountVnd);
  const previewVatVnd = roundVND(previewSubtotalVnd * (detail?.vatRate ?? 0.08));
  const previewGrandTotalVnd = previewSubtotalVnd + previewVatVnd;
  const approvalMetrics = detail ? [
    { label: detail.isMultiItem ? "Giá niêm yết gốc toàn đơn" : "Giá niêm yết gốc / đơn vị", value: formatMoney(detail.baseTargetPriceVnd ?? 0, detail.costBreakdown?.exchangeRateUsd) },
    { label: detail.isMultiItem ? "Giá chào đề xuất toàn đơn" : "Giá chào đề xuất / đơn vị", value: formatMoney(detail.proposedPriceVnd, detail.costBreakdown?.exchangeRateUsd) },
    { label: "Tổng giá trị đề xuất", value: formatMoney(detail.proposedTotalVnd ?? detail.proposedPriceVnd * detail.areaSqm, detail.costBreakdown?.exchangeRateUsd) },
    { label: "Hệ số kinh doanh", value: `×${detail.salesMultiplier.toFixed(2)}` },
    ...(role === "EXECUTIVE" ? [
      { label: "Cost/Price (Giá vốn xưởng / Giá chào)", value: `${roundPercent(detail.costPriceRatioPercent ?? 0).toFixed(2)}%` },
      { label: "Gross Margin (Lợi nhuận gộp / Giá chào)", value: `${roundPercent(detail.grossMarginPercent ?? 0).toFixed(2)}%` },
    ] : []),
  ] : [];
  return <RfqDetailShell label="Chi tiết" title={`${detail?.rfqCode ?? "Đang tải báo giá"} · Chi tiết`} subtitle={detail ? `${detail.customerName} · ${detail.productCategory} / ${detail.specType} / ${detail.woodFaceType}` : "Tổng Giám đốc"}
    version={detail?.quoteVersion} status={detail?.workflowStatus ?? detail?.approvalStatus} masterVersions={detail?.masterVersions} activeTab={tab} onTabChange={setTab} onClose={onClose}
    footer={<div className="flex flex-wrap items-center justify-between gap-3"><CurrencySelector />{canApprove && <div className="flex flex-1 flex-wrap items-center justify-end gap-2"><input aria-label="Lý do từ chối hoặc yêu cầu chỉnh sửa" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} placeholder="Ghi chú khi từ chối / yêu cầu sửa" className="min-w-56 rounded-lg border px-3 py-2.5 text-sm"/><button disabled={busy || !rejectionReason.trim()} onClick={() => void decide("REJECT")} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2.5 font-semibold text-rose-700"><ActionIcon name="close"/>Từ chối</button><button disabled={busy} onClick={() => void decide("APPROVE")} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white"><ActionIcon name="check"/>Phê duyệt</button></div>}</div>}>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
    {!detail && !error && <p className="text-sm text-slate-500">Đang tải dữ liệu…</p>}
    {detail && tab === "overview" && <div className="space-y-5">
      {waitingForSalesStage && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Báo giá chưa đến công đoạn Sales để Sales Manager duyệt. Thông báo sẽ xuất hiện khi các công đoạn trước hoàn tất và báo giá được chuyển sang Sales.</p>}
      {detail.isCustomSpecPending && <section role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-950">⚠️ Quy cách ngoài dải tiêu chuẩn — giá tham khảo; chờ P. Kỹ thuật xác nhận BOM trước khi phát hành báo giá.</section>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Khách hàng", detail.customerName], ["Diện tích / số lượng", detailQuantityLabel(detail)], ["Giá trị báo giá", `${formatMoney(detail.proposedTotalVnd ?? detail.proposedPriceVnd * detail.areaSqm, detail.costBreakdown?.exchangeRateUsd)}`], ["Trạng thái", detail.approvalStatus.replaceAll("_", " ")]].map(([label, value]) => <article key={label} className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-semibold text-slate-900">{value}</p></article>)}</div>
      <CostPriceRatioBadge assessment={detail.ratioAssessment} />
      {detail.salesTerms && <section aria-label="Điều khoản thanh toán" className="rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold text-slate-900">Điều khoản thanh toán trong báo giá</h3>
        {detail.salesTerms.paymentTermsEnabled
          ? <p className="mt-2 text-sm text-slate-700">Tạm ứng {detail.salesTerms.deposit1Percent ?? 50}% khi ký hợp đồng; thanh toán phần còn lại trước khi giao hàng.</p>
          : <p className="mt-2 text-sm text-slate-700">Không áp dụng điều khoản số 3 về thanh toán.</p>}
        {detail.paymentTermsReason?.trim() && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><strong>Lý do xin tạm ứng dưới 40%:</strong> {detail.paymentTermsReason}</p>}
      </section>}
      {detail.discountReason?.trim() && <section aria-label="Lý do xin chiết khấu" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <h3 className="font-semibold text-amber-950">Lý do xin chiết khấu</h3>
        <p className="mt-2 whitespace-pre-wrap text-sm text-amber-900">{detail.discountReason}</p>
      </section>}
      {discountRows.length > 0 && <section aria-label="Phân tích chiết khấu" className="overflow-x-auto rounded-xl border border-slate-200">
        <div className="border-b bg-slate-50 px-4 py-3">
          <h3 className="font-semibold text-slate-900">Chiết khấu theo hạng mục và toàn đơn</h3>
          <p className="mt-1 text-xs text-slate-600">Chiết khấu hạng mục được trừ trước; chiết khấu tổng đơn áp dụng trên số tiền sau đó. Chưa gồm phí giao hàng/CIF.</p>
        </div>
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead><tr className="text-xs text-slate-500">
            <th className="px-3 py-2">Hạng mục</th><th className="px-3 py-2 text-right">SL</th>
            <th className="px-3 py-2 text-right">Đơn giá gốc</th><th className="px-3 py-2 text-right">CK dòng</th>
            <th className="px-3 py-2 text-right">Tiền CK dòng</th><th className="px-3 py-2 text-right">Thành tiền sau CK dòng</th>
          </tr></thead>
          <tbody>{discountRows.map((item) => <tr key={item.id} className="border-t">
            <td className="px-3 py-2 font-medium">{item.productCode}{item.productSpec ? <span className="block text-xs font-normal text-slate-500">{item.productSpec}</span> : null}</td>
            <td className="px-3 py-2 text-right">{formatCompactNumber(item.quantity, 2)} {displayQuantityUnit(item.quantityUnit)}</td>
            <td className="px-3 py-2 text-right">{formatMoney(item.baseUnitPrice, detail.costBreakdown?.exchangeRateUsd)}</td>
            <td className="px-3 py-2 text-right">{item.lineDiscountPercent.toFixed(2)}%</td>
            <td className="px-3 py-2 text-right">{formatMoney(item.lineDiscountAmountVnd, detail.costBreakdown?.exchangeRateUsd)}</td>
            <td className="px-3 py-2 text-right font-semibold">{formatMoney(item.lineSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</td>
          </tr>)}</tbody>
        </table>
        <dl className="grid gap-3 border-t bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-xs text-slate-500">Tổng giá niêm yết</dt><dd className="mt-1 font-semibold">{formatMoney(discountTotals.listSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Tổng chiết khấu hạng mục</dt><dd className="mt-1 font-semibold">{formatMoney(discountTotals.lineDiscountAmountVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Tiền hàng sau chiết khấu hạng mục</dt><dd className="mt-1 font-semibold">{formatMoney(discountTotals.lineDiscountedSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Chiết khấu tổng đơn</dt><dd className="mt-1 font-semibold">{orderDiscountPercent.toFixed(2)}% · {formatMoney(previewOrderDiscountAmountVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Tiền hàng sau tất cả chiết khấu</dt><dd className="mt-1 font-semibold">{formatMoney(previewSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">VAT ({((detail.vatRate ?? 0.08) * 100).toFixed(0)}%) · Tổng thanh toán</dt><dd className="mt-1 font-semibold">{formatMoney(previewVatVnd, detail.costBreakdown?.exchangeRateUsd)} · {formatMoney(previewGrandTotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
        </dl>
      </section>}
      {approvalReasons.length > 0 && <section aria-label="Lý do cần phê duyệt" className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h3 className="font-semibold text-amber-950">Lý do Cần Phê duyệt</h3>
        <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-900">{approvalReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
      </section>}
      {detail.customerNotes?.trim() && <section className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold">Ghi chú gửi khách hàng</h3><p className="mt-2 whitespace-pre-wrap text-sm">{detail.customerNotes}</p></section>}
      {detail.internalNotes?.trim() && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4"><h3 className="font-semibold text-amber-950">Ghi chú nội bộ</h3><p className="mt-2 whitespace-pre-wrap text-sm text-amber-900">{detail.internalNotes}</p></section>}
      {detail.items?.some((item) => item.customerNotes?.trim() || item.internalNotes?.trim()) && <section className="space-y-2 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">Ghi chú theo hạng mục</h3>
        {detail.items.filter((item) => item.customerNotes?.trim() || item.internalNotes?.trim()).map((item) => <div key={item.id} className="border-t pt-2 text-sm">
          <p className="font-medium">{item.productCode}</p>
          {item.customerNotes?.trim() && <p className="mt-1 whitespace-pre-wrap text-slate-700">Khách hàng: {item.customerNotes}</p>}
          {item.internalNotes?.trim() && <p className="mt-1 whitespace-pre-wrap text-amber-800">Nội bộ: {item.internalNotes}</p>}
        </div>)}
      </section>}
      {canApprove && <section aria-label="Chỉ số đề xuất phê duyệt" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <h3 className="font-semibold text-slate-900">Thông tin phê duyệt</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {approvalMetrics.map(({ label, value }) => <div key={label} className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-semibold">{value}</p></div>)}
          <div className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">Khách hàng / Dự án</p><p className="mt-1 font-semibold">{detail.customerName} · {detail.customerType === "INDIVIDUAL" ? "Cá nhân" : "Doanh nghiệp"}</p><p className="text-xs text-slate-600">{detail.projectName || "Chưa có tên dự án"}</p></div>
        </div>
      </section>}
      {canApprove && role === "SALES_MANAGER" && detail.isMultiItem && detail.items?.some((item) => typeof item.id === "string") && <section aria-label="Điều chỉnh chiết khấu" className="rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold text-slate-900">Điều chỉnh chiết khấu khi duyệt</h3>
        <p className="mt-1 text-sm text-slate-600">Thay đổi sẽ được tính lại và lưu vào phiên bản báo giá khi bạn phê duyệt.</p>
        <div className="mt-3 space-y-3">
          {discountItems.map((item) => <label key={item.id} className="grid gap-2 text-sm sm:grid-cols-[1fr_10rem] sm:items-center">
            <span>{item.productCode} · {formatCompactNumber(item.quantity, 2)} {displayQuantityUnit(item.quantityUnit)}</span>
            <span className="flex items-center gap-2"><input aria-label={`Chiết khấu dòng ${item.productCode}`} type="number" min="0" max="99" step="0.1" value={item.lineDiscountPercent}
              onChange={(event) => {
                const value = Number(event.target.value);
                setDiscountItems((items) => items.map((current) => current.id === item.id ? { ...current, lineDiscountPercent: value } : current));
                setDiscountEditsDirty(true);
              }} className="w-full rounded-lg border px-3 py-2 text-right"/>
              <span>%</span></span>
          </label>)}
          <label className="grid gap-2 text-sm sm:grid-cols-[1fr_10rem] sm:items-center"><span>Chiết khấu tổng đơn</span>
            <span className="flex items-center gap-2"><input aria-label="Chiết khấu tổng đơn" type="number" min="0" max="99" step="0.01" value={orderDiscountPercent}
              onChange={(event) => { setOrderDiscountPercent(Number(event.target.value)); setDiscountEditsDirty(true); }} className="w-full rounded-lg border px-3 py-2 text-right"/><span>%</span></span>
          </label>
          <label className="block text-sm">Lý do xin chiết khấu
            <textarea value={discountReason} onChange={(event) => { setDiscountReason(event.target.value); setDiscountEditsDirty(true); }}
              maxLength={500} rows={2} className="mt-1 w-full rounded-lg border px-3 py-2"/>
          </label>
        </div>
      </section>}
      <ManufacturingProcessPipeline steps={detail.processSteps} exchangeRateUsd={detail.costBreakdown?.exchangeRateUsd} />
    </div>}
    {detail && tab === "breakdown" && <div className="space-y-5">
      {detail.costBreakdown && <section className="overflow-x-auto rounded-xl border"><h3 className="border-b bg-slate-50 px-4 py-3 font-semibold">Cơ cấu chi phí & hiệu quả</h3><table className="w-full min-w-[500px] text-sm"><tbody>{[["Nguyên vật liệu trực tiếp", detail.costBreakdown.totalDirectMaterialCostVnd], ["Nhân công (7.5% trên NVL trực tiếp)", detail.costBreakdown.directLaborCostVnd], ["Sản xuất chung (3.5% trên NVL trực tiếp)", detail.costBreakdown.factoryOverheadCostVnd], ["Giá vốn xưởng", detail.costBreakdown.totalFactoryCostVnd], ["Gross Margin (lợi nhuận gộp / giá chào khách)", detail.costBreakdown.grossMarginPercent], ["EBIT (lợi nhuận trước thuế / giá chào khách)", detail.costBreakdown.ebitCostVnd]].map(([label, value]) => <tr key={String(label)} className="border-t"><td className="px-4 py-2.5">{label}</td><td className="px-4 py-2.5 text-right font-medium">{String(label).startsWith("Gross Margin") ? `${roundPercent(Number(value)).toFixed(2)}%` : formatMoney(Number(value), detail.costBreakdown?.exchangeRateUsd)}</td></tr>)}</tbody></table></section>}
      <ManufacturingProcessPipeline steps={detail.processSteps} exchangeRateUsd={detail.costBreakdown?.exchangeRateUsd} />
      <section className="overflow-x-auto rounded-xl border"><h3 className="border-b bg-slate-50 px-4 py-3 font-semibold">BOM kỹ thuật · {detailQuantityLabel(detail)}</h3><table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="text-xs text-slate-500"><th className="px-4 py-2">Thành phần</th><th className="px-4 py-2">Hệ số phôi gỗ thô / m³ gỗ tinh</th><th className="px-4 py-2">Gỗ tinh m³</th><th className="px-4 py-2">Gỗ thô m³</th><th className="px-4 py-2 text-right">Chi phí</th></tr></thead><tbody>{detail.bomItems.map((item, index) => <tr key={`${item.componentName}-${index}`} className="border-t"><td className="px-4 py-2">{item.componentName}<div className="text-xs text-slate-500">{item.costCategory}{item.thicknessMm ? ` · ${formatDimensionMm(item.thicknessMm)} mm` : ""}</div></td><td className="px-4 py-2">{formatCompactNumber(item.yieldFactor, 2)}</td><td className="px-4 py-2">{formatVolumeM3(item.netVolumeM3)}</td><td className="px-4 py-2">{formatVolumeM3(item.grossVolumeM3)}</td><td className="px-4 py-2 text-right">{formatMoney(item.totalCostVnd, detail.costBreakdown?.exchangeRateUsd)}</td></tr>)}</tbody></table></section>
    </div>}
    {detail && tab === "history" && <RfqVersionHistoryPanel quotationId={quotationId} />}
  </RfqDetailShell>;
}
