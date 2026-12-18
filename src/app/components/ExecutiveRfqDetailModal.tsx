"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { roundPercent } from "../../server/services/mathUtils";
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
type Details = {
  id: string; rfqCode: string; customerName: string; productCategory: string; specType: string; woodFaceType: string;
  items?: Array<{ quantity: number; quantityUnit: string }>;
  areaSqm: number; proposedPriceVnd: number; calculatedFactoryCost: number; salesMultiplier: number; quoteVersion: string;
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

  const refresh = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const response = await fetch(`/api/v1/quotations/${quotationId}/costing-details`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được báo giá");
    setDetail(body as Details); setError("");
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
      const response = await fetch(`/api/v1/quotations/${quotationId}/approve`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` }, body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }) });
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
  const approvalMetrics = detail ? [
    { label: detail.items?.length ? "Giá niêm yết gốc toàn đơn" : "Giá niêm yết gốc / m²", value: formatMoney(detail.baseTargetPriceVnd ?? 0, detail.costBreakdown?.exchangeRateUsd) },
    { label: detail.items?.length ? "Giá chào đề xuất toàn đơn" : "Giá chào đề xuất / m²", value: formatMoney(detail.proposedPriceVnd, detail.costBreakdown?.exchangeRateUsd) },
    { label: "Tổng giá trị đề xuất", value: formatMoney(detail.proposedTotalVnd ?? detail.proposedPriceVnd * detail.areaSqm, detail.costBreakdown?.exchangeRateUsd) },
    { label: "Hệ số kinh doanh", value: `×${detail.salesMultiplier.toFixed(2)}` },
    { label: `Giảm giá toàn đơn · ${roundPercent(detail.discountPercent ?? Math.max(0, (1 - detail.salesMultiplier) * 100)).toFixed(2)}%`, value: formatMoney(detail.discountAmountVnd ?? 0, detail.costBreakdown?.exchangeRateUsd) },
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
      {approvalReasons.length > 0 && <section aria-label="Lý do cần phê duyệt" className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h3 className="font-semibold text-amber-950">Lý do Cần Phê duyệt</h3>
        <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-900">{approvalReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
      </section>}
      {canApprove && <section aria-label="Chỉ số đề xuất phê duyệt" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <h3 className="font-semibold text-slate-900">Thông tin phê duyệt</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {approvalMetrics.map(({ label, value }) => <div key={label} className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-semibold">{value}</p></div>)}
          <div className="rounded-lg bg-white p-3"><p className="text-xs text-slate-500">Khách hàng / Dự án</p><p className="mt-1 font-semibold">{detail.customerName} · {detail.customerType === "INDIVIDUAL" ? "Cá nhân" : "Doanh nghiệp"}</p><p className="text-xs text-slate-600">{detail.projectName || "Chưa có tên dự án"}</p></div>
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
