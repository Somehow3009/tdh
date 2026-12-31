"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { useCallback, useEffect, useState } from "react";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import CostPriceRatioBadge from "./CostPriceRatioBadge";
import ManufacturingProcessPipeline from "./ManufacturingProcessPipeline";
import HelpTooltip from "./HelpTooltip";
import { readApiJson } from "../lib/apiResponse";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import RfqDetailShell, { RfqDetailTab } from "./RfqDetailShell";
import { notifyRfqUpdated, openRfqFromNotification, useLiveRefresh } from "../lib/liveRefresh";
import { CurrencySelector, useCurrency } from "../lib/currency";
import { confirmAction, notifyActionComplete } from "../lib/actionFeedback";
import ActionIcon from "./ActionIcon";
import { canSalesApproverAct } from "../../server/services/approvalPolicy";
import type { MasterVersions } from "./MasterVersionBadges";
import { formatCompactNumber, formatDimensionMm, formatVolumeM3 } from "../lib/numberFormat";
import { displayQuantityUnit } from "../../shared/quantityUnits";
import { approvalStatusLabel } from "../lib/uiLabels";
import { formatBusinessMultiplier, getMultiplierNote } from "../lib/salesMultiplier";

type RatioAssessment = { ratioPercent: number; thresholdPercent: number; compliant: boolean; drivers: string[] };
type ProcessStep = { id: string; title: string; description: string; amountVnd: number; amountKind: "stage-cost" | "cumulative-checkpoint" | "quote-price"; details: string[] };
type DiscountItem = {
  id: string; productCode: string; productSpec?: string; quantity: number; quantityUnit: string;
  lineDiscountPercent: number; multiplier?: number; baseUnitPrice?: number; quotedUnitPrice?: number;
  subtotalAmountVnd?: number; customerNotes?: string; internalNotes?: string;
};
type DiscountEdit = Omit<DiscountItem, "lineDiscountPercent"> & { businessMultiplier: string };
type DuplicateWarning = {
  rfqId?: string;
  rfqCode?: string;
  customerSimilarity?: number;
  matchPercent?: number;
  itemMatches?: Array<{
    requestedProductCode: string;
    requestedDescription: string;
    requestedQuantity: number | null;
    requestedQuantityUnit: string;
    matchedProductCode?: string;
    matchedDescription?: string;
    matchedQuantity?: number | null;
    matchedQuantityUnit?: string;
    similarity?: number;
  }>;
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
  duplicateWarning?: DuplicateWarning;
  customerType?: "INDIVIDUAL" | "COMPANY"; projectName?: string | null; baseTargetPriceVnd?: number; proposedTotalVnd?: number; discountAmountVnd?: number; discountPercent?: number;
  costPriceRatioPercent?: number; grossMarginPercent?: number;
  approvalReason?: string;
  slaStatus: string; slaDeadline: string | null; approvalStatus: string; workflowStatus?: string; isCustomSpecPending?: boolean;
  currentStageDepartment: string | null; assignedManagerId?: string | null; completedAt: string | null; dealStatus?: string | null;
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

function formatPriceDifference(amount: number, formatMoney: (amount: number, exchangeRate?: number) => string, exchangeRate?: number): string {
  if (amount > 0) return `−${formatMoney(amount, exchangeRate)}`;
  if (amount < 0) return `+${formatMoney(Math.abs(amount), exchangeRate)}`;
  return formatMoney(0, exchangeRate);
}

function approvalReasonLines(reason: string | undefined): string[] {
  if (!reason?.includes(" → Cần ")) return [];
  const triggerText = reason?.split(" → ")[0] ?? "";
  return triggerText.split(";").map((line) => line.trim()).filter(Boolean);
}

export default function ExecutiveRfqDetailModal({ quotationId, onClose }: { quotationId: string; onClose: () => void }) {
  const { format: formatMoney } = useCurrency();
  const [detail, setDetail] = useState<Details | null>(null);
  const [role, setRole] = useState("");
  const [actorUserId, setActorUserId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [tab, setTab] = useState<RfqDetailTab>("overview");
  const [orderBusinessMultiplier, setOrderBusinessMultiplier] = useState("1.00");
  const [discountReason, setDiscountReason] = useState("");
  const [discountItems, setDiscountItems] = useState<DiscountEdit[]>([]);
  const [discountEditsDirty, setDiscountEditsDirty] = useState(false);
  const [creatorNoticeBusy, setCreatorNoticeBusy] = useState(false);
  const [creatorNoticeSent, setCreatorNoticeSent] = useState(false);

  const refresh = useCallback(async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const response = await fetch(`/api/v1/quotations/${quotationId}/costing-details`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await readApiJson<Details & { error?: string }>(response);
    if (!response.ok) throw new Error(body.error ?? "Không tải được báo giá");
    const loaded = body as Details;
    setDetail(loaded);
    setOrderBusinessMultiplier(formatBusinessMultiplier(1 - (loaded.orderDiscountPercent ?? 0) / 100));
    setDiscountReason(loaded.discountReason ?? "");
    setDiscountItems((loaded.items ?? []).filter((item): item is DiscountItem => typeof item.id === "string")
      .map((item) => ({ ...item, businessMultiplier: formatBusinessMultiplier(typeof item.lineDiscountPercent === "number"
        ? 1 - item.lineDiscountPercent / 100 : item.multiplier ?? 1) })));
    setDiscountEditsDirty(false);
    setError("");
  }, [quotationId]);
  useEffect(() => { const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}"); setRole(user.role ?? ""); setActorUserId(typeof user.id === "string" ? user.id : ""); setCreatorNoticeSent(false); void refresh().catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được báo giá"))); }, [refresh]);
  useLiveRefresh(() => refresh().catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được báo giá"))), 4_000, !discountEditsDirty);

  async function decide(decision: "APPROVE" | "REJECT") {
    const reason = decision === "REJECT" ? rejectionReason.trim() : undefined;
    if (decision === "REJECT" && !reason) return;
    if (!await confirmAction(decision === "APPROVE" ? `Phê duyệt báo giá ${detail?.rfqCode ?? "này"}?` : `Từ chối báo giá ${detail?.rfqCode ?? "này"} và kết thúc luồng duyệt?`, {
      title: decision === "APPROVE" ? "Phê duyệt báo giá" : "Từ chối báo giá",
      confirmLabel: decision === "APPROVE" ? "Phê duyệt" : "Từ chối",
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
      const discountChanges = decision === "APPROVE" && role === "SALES_DIRECTOR" && discountEditsDirty
        ? { orderDiscountPercent: 100 - Number(orderBusinessMultiplier) * 100, discountReason,
          items: discountItems.map(({ id, businessMultiplier }) => ({ id, lineDiscountPercent: 100 - Number(businessMultiplier) * 100 })) }
        : undefined;
      const response = await fetch(`/api/v1/quotations/${quotationId}/approve`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` }, body: JSON.stringify({ decision, ...(reason ? { reason } : {}), ...(discountChanges ? { discountChanges } : {}) }) });
      const body = await readApiJson<{ error?: string }>(response); if (!response.ok) throw new Error(body.error ?? "Không cập nhật được phê duyệt");
      notifyRfqUpdated(); notifyActionComplete(decision === "APPROVE" ? "Đã ghi nhận phê duyệt báo giá thành công." : "Đã từ chối báo giá và kết thúc luồng duyệt."); onClose();
    } catch (cause) { if (previous) setDetail(previous); setError(friendlyErrorMessage(cause, "Không cập nhật được phê duyệt")); }
    finally { setBusy(false); }
  }

  async function notifyQuotationCreator() {
    if (!detail || role !== "SALES_DIRECTOR" || creatorNoticeBusy || creatorNoticeSent) return;
    if (!await confirmAction(`Gửi thông báo mẫu tới người tạo báo giá ${detail.rfqCode}? Trạng thái duyệt sẽ không thay đổi.`, {
      title: "Nhắc người tạo kiểm tra báo giá trùng",
      confirmLabel: "Gửi thông báo",
    })) return;
    setCreatorNoticeBusy(true);
    setError("");
    try {
      const token = sessionStorage.getItem("tdh_access_token") ?? "";
      const response = await fetch(`/api/v1/quotations/${encodeURIComponent(quotationId)}/duplicate-warning/notify-owner`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await readApiJson<{ success?: boolean; alreadySent?: boolean; error?: string }>(response);
      if (!response.ok) throw new Error(body.error ?? "Không gửi được thông báo cho người tạo.");
      setCreatorNoticeSent(true);
      setError("");
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không gửi được thông báo cho người tạo."));
    } finally {
      setCreatorNoticeBusy(false);
    }
  }

  const canApprove = (detail !== null && !detail.completedAt
    && canSalesApproverAct(role, detail.approvalStatus, detail.currentStageDepartment, detail.assignedManagerId, actorUserId))
    || (role === "EXECUTIVE" && ["PENDING_PRICING_AND_EXEC", "PENDING_EXEC"].includes(detail?.approvalStatus ?? ""))
    || (role === "PRICING_MANAGER" && detail?.approvalStatus === "PENDING_PRICING_AND_EXEC");
  const managerCanAdjustFactors = canApprove && role === "SALES_DIRECTOR" && detail?.isMultiItem === true
    && (detail.items?.some((item) => typeof item.id === "string") ?? false);
  const waitingForSalesStage = role === "SALES_DIRECTOR" && detail?.approvalStatus === "PENDING_SALES_MGR"
    && detail.currentStageDepartment !== "SALES" && !detail.completedAt;
  const hasPendingApproval = ["PENDING_SALES_MGR", "PENDING_EXEC", "PENDING_PRICING_AND_EXEC"].includes(detail?.approvalStatus ?? "");
  const approvalReasons = hasPendingApproval ? approvalReasonLines(detail?.approvalReason) : [];
  const approvalDestination = role === "SALES_TEAM_LEAD" && detail?.assignedManagerId === actorUserId
    ? "Trưởng nhóm Kinh doanh"
    : detail?.approvalStatus === "PENDING_SALES_MGR" ? "Giám đốc Điều hành và Kinh doanh"
    : detail?.approvalStatus === "PENDING_EXEC" ? "Tổng Giám đốc"
      : detail?.approvalStatus === "PENDING_PRICING_AND_EXEC" ? "Quản lý Báo giá và Tổng Giám đốc" : null;
  const discountRows = discountItems.map((item) => {
    const baseUnitPrice = item.baseUnitPrice ?? item.quotedUnitPrice ?? 0;
    const lineBaseVnd = roundVND(baseUnitPrice * item.quantity);
    const quotedUnitPrice = roundVND(baseUnitPrice * Number(item.businessMultiplier));
    const lineSubtotalVnd = roundVND(quotedUnitPrice * item.quantity);
    return {
      ...item, baseUnitPrice, quotedUnitPrice, lineBaseVnd, lineSubtotalVnd,
      lineDiscountAmountVnd: lineBaseVnd - lineSubtotalVnd,
    };
  });
  const discountTotals = {
    listSubtotalVnd: discountRows.reduce((sum, item) => sum + item.lineBaseVnd, 0),
    lineDiscountAmountVnd: discountRows.reduce((sum, item) => sum + item.lineDiscountAmountVnd, 0),
    lineDiscountedSubtotalVnd: discountRows.reduce((sum, item) => sum + item.lineSubtotalVnd, 0),
  };
  const previewOrderDiscountAmountVnd = roundVND(discountTotals.lineDiscountedSubtotalVnd * (1 - Number(orderBusinessMultiplier)));
  const previewSubtotalVnd = discountTotals.lineDiscountedSubtotalVnd - previewOrderDiscountAmountVnd;
  const previewVatVnd = roundVND(previewSubtotalVnd * (detail?.vatRate ?? 0.08));
  const previewGrandTotalVnd = previewSubtotalVnd + previewVatVnd;
  const hasPriceAdjustment = discountRows.some((item) => Math.abs(Number(item.businessMultiplier) - 1) > 1e-9)
    || Math.abs(Number(orderBusinessMultiplier) - 1) > 1e-9
    || Boolean(discountReason.trim());
  const showDiscountReason = Boolean(discountReason.trim())
    || (managerCanAdjustFactors && discountEditsDirty && hasPriceAdjustment);
  const hasPaymentTermsReason = Boolean(detail?.paymentTermsReason?.trim());
  const isBelowPaymentApprovalThreshold = Boolean(detail?.salesTerms?.paymentTermsEnabled)
    && detail?.salesTerms?.deposit1Percent !== null
    && detail?.salesTerms?.deposit1Percent !== undefined
    && detail.salesTerms.deposit1Percent < 50;
  const showPaymentApprovalCondition = isBelowPaymentApprovalThreshold
    && (hasPendingApproval || hasPaymentTermsReason);
  const showApprovalSummary = approvalReasons.length > 0 || showPaymentApprovalCondition
    || hasPaymentTermsReason || (hasPendingApproval && showDiscountReason);
  const summaryTotal = managerCanAdjustFactors
    ? previewGrandTotalVnd
    : detail?.proposedTotalVnd ?? (detail?.proposedPriceVnd ?? 0) * (detail?.areaSqm ?? 0);
  const duplicateWarning = detail?.duplicateWarning;
  const showDuplicateWarning = Boolean(duplicateWarning && duplicateWarning.rfqCode
    && typeof duplicateWarning.customerSimilarity === "number" && typeof duplicateWarning.matchPercent === "number");
  return <RfqDetailShell label="Chi tiết" title={`${detail?.rfqCode ?? "Đang tải báo giá"} · Chi tiết`} subtitle={detail ? `${detail.customerName} · ${detail.productCategory} / ${detail.specType} / ${detail.woodFaceType}` : "Tổng Giám đốc"}
    version={detail?.quoteVersion} status={detail?.workflowStatus ?? detail?.approvalStatus} masterVersions={detail?.masterVersions} activeTab={tab} onTabChange={setTab} onClose={onClose}
    footer={<div className="flex w-full flex-col items-stretch justify-between gap-3 sm:flex-row sm:flex-wrap sm:items-center"><CurrencySelector />{canApprove && <div className="flex flex-1 flex-col items-stretch justify-end gap-2 sm:flex-row sm:flex-wrap"><input aria-label="Lý do từ chối" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} placeholder="Lý do từ chối" className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm sm:min-w-56 sm:w-auto"/><button disabled={busy || !rejectionReason.trim()} onClick={() => void decide("REJECT")} className="h-9 rounded-lg border border-rose-200 px-3 text-sm font-medium text-rose-700"><ActionIcon name="close"/>Từ chối</button><button disabled={busy} onClick={() => void decide("APPROVE")} className="h-9 rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white"><ActionIcon name="check"/>Duyệt</button></div>}</div>}>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
    {!detail && !error && <p className="text-sm text-slate-500">Đang tải dữ liệu…</p>}
    {detail && tab === "overview" && <div className="space-y-5">
      {waitingForSalesStage && <p role="status" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Chưa đến lượt Giám đốc Kinh doanh duyệt.<HelpTooltip text="Giám đốc Kinh doanh có thể quyết định khi các công đoạn trước hoàn tất và báo giá được chuyển sang Sales."/></p>}
      {detail.isCustomSpecPending && <section role="status" className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">Quy cách chờ Kỹ thuật xác nhận.<HelpTooltip text="Giá hiện tại chỉ để tham khảo; cần xác nhận BOM trước khi phát hành báo giá."/></section>}
      <section aria-label="Tóm tắt báo giá" className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900">Tóm tắt báo giá</h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Khách hàng / dự án", `${detail.customerName}${detail.projectName ? ` · ${detail.projectName}` : ""}`], ["Diện tích / số lượng", detailQuantityLabel(detail)], ["Giá trị báo giá", formatMoney(summaryTotal, detail.costBreakdown?.exchangeRateUsd)], ["Trạng thái", approvalStatusLabel(detail.approvalStatus)]].map(([label, value]) => <article key={label} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 break-words font-semibold text-slate-900">{value}</p></article>)}</div>
      </section>
      {showDuplicateWarning && duplicateWarning && <section aria-label="Cảnh báo báo giá gần trùng" className="rounded-xl border border-orange-300 bg-orange-50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-semibold text-orange-950">Cảnh báo báo giá gần trùng<HelpTooltip text="Cảnh báo dựa trên tên khách hàng tương đồng ít nhất 85%, từng hạng mục khớp ít nhất 85% và độ bao phủ hạng mục từ 80%. Đây không phải điều kiện tự động chuyển tuyến duyệt."/></h3>
            <p className="mt-1 text-sm text-orange-900">Đang đối chiếu với báo giá <strong>{duplicateWarning.rfqCode}</strong>.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {duplicateWarning.rfqId && <button type="button" onClick={() => openRfqFromNotification(duplicateWarning.rfqId!, "DETAIL")}
              className="rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm font-medium text-orange-900 hover:bg-orange-100">Mở báo giá đối chiếu</button>}
            {role === "SALES_DIRECTOR" && detail.approvalStatus === "AUTO_APPROVED"
              && detail.dealStatus !== "WIN" && detail.dealStatus !== "LOST" && <button type="button"
                disabled={creatorNoticeBusy || creatorNoticeSent} onClick={() => void notifyQuotationCreator()}
                className="rounded-lg border border-orange-700 bg-orange-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
                {creatorNoticeBusy ? "Đang gửi…" : creatorNoticeSent ? "Đã gửi nhắc" : "Gửi nhắc người tạo"}
              </button>}
          </div>
        </div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <p className="rounded-lg bg-white/80 px-3 py-2"><span className="text-slate-600">Tên khách hàng tương đồng</span><strong className="ml-2 tabular-nums">{(duplicateWarning.customerSimilarity! * 100).toFixed(1)}%</strong></p>
          <p className="rounded-lg bg-white/80 px-3 py-2"><span className="text-slate-600">Tỷ lệ hạng mục khớp</span><strong className="ml-2 tabular-nums">{(duplicateWarning.matchPercent! * 100).toFixed(1)}%</strong></p>
        </div>
        {duplicateWarning.itemMatches && duplicateWarning.itemMatches.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg border border-orange-200 bg-white">
          <table className="w-full min-w-[700px] text-left text-xs">
            <caption className="px-3 py-2 text-left font-semibold text-orange-950">Đối chiếu hạng mục của báo giá hiện tại với báo giá trùng</caption>
            <thead className="bg-orange-100/70 text-orange-950"><tr>
              <th className="px-3 py-2">Báo giá hiện tại</th><th className="px-3 py-2">Báo giá đối chiếu</th><th className="px-3 py-2 text-right">Độ khớp</th>
            </tr></thead>
            <tbody>{duplicateWarning.itemMatches.map((item, index) => <tr key={`${item.requestedProductCode}-${index}`} className="border-t border-orange-100">
              <td className="px-3 py-2"><strong>{item.requestedProductCode}</strong>{item.requestedDescription && <span className="block text-slate-600">{item.requestedDescription}</span>}
                {item.requestedQuantity !== null && <span className="block text-slate-500">{formatCompactNumber(item.requestedQuantity, 2)} {displayQuantityUnit(item.requestedQuantityUnit)}</span>}</td>
              <td className="px-3 py-2">{item.matchedProductCode
                ? <><strong>{item.matchedProductCode}</strong>{item.matchedDescription && <span className="block text-slate-600">{item.matchedDescription}</span>}
                  {item.matchedQuantity !== null && item.matchedQuantity !== undefined && <span className="block text-slate-500">{formatCompactNumber(item.matchedQuantity, 2)} {displayQuantityUnit(item.matchedQuantityUnit ?? "")}</span>}</>
                : <span className="text-slate-500">Không tìm thấy hạng mục tương ứng</span>}</td>
              <td className="px-3 py-2 text-right tabular-nums">{typeof item.similarity === "number" ? `${(item.similarity * 100).toFixed(1)}%` : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        <p className="mt-2 text-xs text-orange-900">Cảnh báo để Sales Manager kiểm tra; hệ thống không tự thay đổi trạng thái duyệt.</p>
        {creatorNoticeSent && <p role="status" className="mt-2 text-xs font-medium text-emerald-800"></p>}
      </section>}
      <CostPriceRatioBadge assessment={detail.ratioAssessment} />
      {showApprovalSummary && <section aria-label="Yêu cầu phê duyệt" className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-amber-950">Điều kiện và lý do duyệt<HelpTooltip text="Chỉ liệt kê điều kiện thực sự kích hoạt tuyến duyệt; cảnh báo gần trùng không tự chuyển tuyến."/></h3>
          {approvalDestination && <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-amber-900">Người duyệt: {approvalDestination}</span>}
        </div>
        {approvalReasons.length > 0 && <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-900">{approvalReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
        {hasPendingApproval && approvalReasons.length === 0 && !showPaymentApprovalCondition && !hasPaymentTermsReason
          && <p className="mt-2 text-sm text-amber-900">Báo giá đang chờ duyệt theo trạng thái quy trình.</p>}
        {showPaymentApprovalCondition && <p className="mt-2 text-sm text-amber-900">Tạm ứng {detail.salesTerms?.deposit1Percent ?? 0}% · dưới ngưỡng duyệt 50%.</p>}
        {detail.paymentTermsReason?.trim() && <p className="mt-2 text-sm text-amber-900"><strong>Lý do tạm ứng:</strong> {detail.paymentTermsReason}</p>}
        {showDiscountReason && <div className="mt-3 border-t border-amber-200 pt-3">
          {managerCanAdjustFactors
            ? <label className="block text-sm font-medium text-amber-950">Lý do điều chỉnh giá <span className="rounded-full bg-white px-2 py-0.5 text-xs font-normal">Có thể sửa khi duyệt</span><textarea value={discountReason}
              onChange={(event) => { setDiscountReason(event.target.value); setDiscountEditsDirty(true); }}
              maxLength={500} rows={2} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-slate-900"/></label>
            : <p className="whitespace-pre-wrap text-sm text-amber-900"><strong>Lý do điều chỉnh giá · chỉ xem:</strong> {discountReason}</p>}
        </div>}
      </section>}
      {discountRows.length > 0 && <section aria-label="Phân tích hệ số kinh doanh" className="overflow-x-auto rounded-xl border border-slate-200">
        <div className="border-b bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">Chi tiết giá<HelpTooltip text="Hạng mục và số lượng do Sales nhập. Giá gốc, chênh lệch và thành tiền do hệ thống tính."/></h3>

          </div>
        </div>
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead><tr className="text-xs text-slate-500">
            <th className="px-3 py-2">Hạng mục</th><th className="px-3 py-2 text-right">SL</th><th className="px-3 py-2">ĐVT</th>
            <th className="px-3 py-2 text-right">Đơn giá gốc</th><th className="px-3 py-2 text-right">{managerCanAdjustFactors ? "Hệ số" : "Hệ số gửi duyệt"}</th>
            <th className="px-3 py-2 text-right">Chênh lệch</th><th className="px-3 py-2 text-right">Thành tiền</th>
          </tr></thead>
          <tbody>{discountRows.map((item) => <tr key={item.id} className="border-t">
            <td className="px-3 py-2 font-medium">{item.productCode}{item.productSpec ? <span className="block text-xs font-normal text-slate-500">{item.productSpec}</span> : null}</td>
            <td className="px-3 py-2 text-right">{formatCompactNumber(item.quantity, 2)}</td>
            <td className="px-3 py-2">{displayQuantityUnit(item.quantityUnit)}</td>
            <td className="px-3 py-2 text-right">{formatMoney(item.baseUnitPrice, detail.costBreakdown?.exchangeRateUsd)}</td>
            <td className="px-3 py-2 text-right">{managerCanAdjustFactors
              ? <label className="inline-grid justify-items-end gap-1"><input aria-label={`Hệ số kinh doanh ${item.productCode}`} type="number" min="0.001" step="0.001"
                value={item.businessMultiplier} disabled={busy}
                onChange={(event) => {
                  const value = event.target.value;
                  setDiscountItems((items) => items.map((current) => current.id === item.id ? { ...current, businessMultiplier: value } : current));
                  setDiscountEditsDirty(true);
                }} className="w-20 rounded-lg border border-orange-300 bg-orange-50 px-2 py-1 text-right tabular-nums focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200"/>
                <span className="whitespace-nowrap text-xs text-slate-500">{getMultiplierNote(item.businessMultiplier).label}</span></label>
              : <><span className="block">{formatBusinessMultiplier(item.businessMultiplier)}</span><span className="text-xs text-slate-500">{getMultiplierNote(item.businessMultiplier).label}</span></>}</td>
            <td className="px-3 py-2 text-right">{formatPriceDifference(item.lineDiscountAmountVnd, formatMoney, detail.costBreakdown?.exchangeRateUsd)}</td>
            <td className="px-3 py-2 text-right font-semibold">{formatMoney(item.lineSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</td>
          </tr>)}</tbody>
        </table>
        <dl className="grid gap-3 border-t bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-xs text-slate-500">Tổng giá niêm yết</dt><dd className="mt-1 font-semibold">{formatMoney(discountTotals.listSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Chênh lệch các hạng mục</dt><dd className="mt-1 font-semibold">{formatPriceDifference(discountTotals.lineDiscountAmountVnd, formatMoney, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Tiền hàng sau hệ số từng hạng mục</dt><dd className="mt-1 font-semibold">{formatMoney(discountTotals.lineDiscountedSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Hệ số toàn đơn</dt><div className="mt-1 flex flex-wrap items-center justify-start gap-2">
            {managerCanAdjustFactors
              ? <input aria-label="Hệ số kinh doanh toàn đơn" type="number" min="0.001" step="0.001" value={orderBusinessMultiplier}
                disabled={busy} onChange={(event) => { setOrderBusinessMultiplier(event.target.value); setDiscountEditsDirty(true); }}
                className="w-20 rounded-lg border border-orange-300 bg-orange-50 px-2 py-1 text-right tabular-nums focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200"/>
              : <span className="font-semibold">{formatBusinessMultiplier(orderBusinessMultiplier)}</span>}
            <span className="text-xs text-slate-500">{getMultiplierNote(orderBusinessMultiplier).label}</span>
          </div><dd className="mt-1 font-semibold">Chênh lệch: {formatPriceDifference(previewOrderDiscountAmountVnd, formatMoney, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">Tổng tiền hàng</dt><dd className="mt-1 font-semibold">{formatMoney(previewSubtotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
          <div><dt className="text-xs text-slate-500">VAT ({((detail.vatRate ?? 0.08) * 100).toFixed(0)}%) · Tổng thanh toán</dt><dd className="mt-1 font-semibold">{formatMoney(previewVatVnd, detail.costBreakdown?.exchangeRateUsd)} · {formatMoney(previewGrandTotalVnd, detail.costBreakdown?.exchangeRateUsd)}</dd></div>
        </dl>
      </section>}
      {detail.customerNotes?.trim() && <details className="rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">Ghi chú gửi khách hàng</summary><p className="mt-2 whitespace-pre-wrap text-sm">{detail.customerNotes}</p></details>}
      {detail.internalNotes?.trim() && <details className="rounded-xl border border-amber-200 bg-amber-50 p-4"><summary className="cursor-pointer font-semibold text-amber-950">Ghi chú nội bộ</summary><p className="mt-2 whitespace-pre-wrap text-sm text-amber-900">{detail.internalNotes}</p></details>}
      {detail.items?.some((item) => item.customerNotes?.trim() || item.internalNotes?.trim()) && <details className="rounded-xl border border-slate-200 p-4">
        <summary className="cursor-pointer font-semibold">Ghi chú theo hạng mục</summary>
        <div className="mt-2 space-y-2">
          {detail.items.filter((item) => item.customerNotes?.trim() || item.internalNotes?.trim()).map((item) => <div key={item.id} className="border-t pt-2 text-sm">
            <p className="font-medium">{item.productCode}</p>
            {item.customerNotes?.trim() && <p className="mt-1 whitespace-pre-wrap text-slate-700">Khách hàng: {item.customerNotes}</p>}
            {item.internalNotes?.trim() && <p className="mt-1 whitespace-pre-wrap text-amber-800">Nội bộ: {item.internalNotes}</p>}
          </div>)}
        </div>
      </details>}
    </div>}
    {detail && tab === "breakdown" && <div className="space-y-5">
      {detail.costBreakdown && <section className="overflow-x-auto rounded-xl border"><h3 className="border-b bg-slate-50 px-4 py-3 font-semibold">Cơ cấu chi phí & hiệu quả</h3><table className="w-full min-w-[500px] text-sm"><tbody>{[["Nguyên vật liệu trực tiếp", detail.costBreakdown.totalDirectMaterialCostVnd], ["Nhân công (7.5% trên NVL trực tiếp)", detail.costBreakdown.directLaborCostVnd], ["Sản xuất chung (3.5% trên NVL trực tiếp)", detail.costBreakdown.factoryOverheadCostVnd], ["Giá vốn xưởng", detail.costBreakdown.totalFactoryCostVnd], ["Gross Margin (lợi nhuận gộp / giá chào khách)", detail.costBreakdown.grossMarginPercent], ["EBIT (lợi nhuận trước thuế / giá chào khách)", detail.costBreakdown.ebitCostVnd]].map(([label, value]) => <tr key={String(label)} className="border-t"><td className="px-4 py-2.5">{label}</td><td className="px-4 py-2.5 text-right font-medium">{String(label).startsWith("Gross Margin") ? `${roundPercent(Number(value)).toFixed(2)}%` : formatMoney(Number(value), detail.costBreakdown?.exchangeRateUsd)}</td></tr>)}</tbody></table></section>}
      <ManufacturingProcessPipeline steps={detail.processSteps} exchangeRateUsd={detail.costBreakdown?.exchangeRateUsd} />
      <section className="overflow-x-auto rounded-xl border"><h3 className="border-b bg-slate-50 px-4 py-3 font-semibold">BOM kỹ thuật · {detailQuantityLabel(detail)}</h3><table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="text-xs text-slate-500"><th className="px-4 py-2">Thành phần</th><th className="px-4 py-2">Hệ số phôi gỗ thô / m³ gỗ tinh</th><th className="px-4 py-2">Gỗ tinh m³</th><th className="px-4 py-2">Gỗ thô m³</th><th className="px-4 py-2 text-right">Chi phí</th></tr></thead><tbody>{detail.bomItems.map((item, index) => <tr key={`${item.componentName}-${index}`} className="border-t"><td className="px-4 py-2">{item.componentName}<div className="text-xs text-slate-500">{item.costCategory}{item.thicknessMm ? ` · ${formatDimensionMm(item.thicknessMm)} mm` : ""}</div></td><td className="px-4 py-2">{formatCompactNumber(item.yieldFactor, 2)}</td><td className="px-4 py-2">{formatVolumeM3(item.netVolumeM3)}</td><td className="px-4 py-2">{formatVolumeM3(item.grossVolumeM3)}</td><td className="px-4 py-2 text-right">{formatMoney(item.totalCostVnd, detail.costBreakdown?.exchangeRateUsd)}</td></tr>)}</tbody></table></section>
    </div>}
    {detail && tab === "history" && <RfqVersionHistoryPanel quotationId={quotationId} />}
  </RfqDetailShell>;
}
