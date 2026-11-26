"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import DocumentPreviewModal from "./DocumentPreviewModal";
import RfqVersionHistoryPanel from "./RfqVersionHistoryPanel";
import { formatIctDate } from "../lib/dateTime";
import RfqDetailShell from "./RfqDetailShell";
import { notifyRfqUpdated, useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";
import type { MasterVersions } from "./MasterVersionBadges";
import { roundPercent, roundVND } from "../../server/services/mathUtils";
import { formatQuantity } from "../lib/numberFormat";

type Quotation = {
  id: number; rfqCode: string; customerName: string; customerType?: "INDIVIDUAL" | "COMPANY"; projectName?: string | null; masterVersions?: MasterVersions; productCategory: string; specType: string;
  woodFaceType: string; areaSqm: number; proposedPriceVnd?: number; baseTargetPriceVnd?: number; salesMultiplier?: number;
  discountPercent?: number; discountAmountVnd?: number; proposedTotalVnd?: number; approvalStatus: string; quoteVersion: string; slaDeadline?: string | null;
  isLocked?: boolean; lockedAt?: string | null; lockedByUserId?: number | null;
  slaStatus: string; createdAt: string; rejectionReason?: string | null; dealLossReason?: string | null;
  pricingApprovedAt?: string | null; executiveApprovedAt?: string | null;
  currentStageDepartment?: string | null; stageDeadline?: string | null; completedAt?: string | null;
  totalDurationMinutes?: number | null; elapsedMinutes?: number | null; stageSlaStatus?: string; isPriority?: boolean;
  workflowStatus?: string; isCustomSpecPending?: boolean;
  createdBy?: { fullName?: string };
};
type UserOption = { id: number; fullName: string; username: string };
const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const apiHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` });

export default function RfqHistoryTable({ onDetail, onRevise, detailLabel = "Mở chi tiết", largeOrPending = false, approvalStatusOverride }: {
  onDetail?: (id: number) => void; onRevise?: (id: number) => void; detailLabel?: string; largeOrPending?: boolean; approvalStatusOverride?: string;
} = {}) {
  const [rows, setRows] = useState<Quotation[]>([]);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [summaryId, setSummaryId] = useState<number | null>(null);
  const [summaryDetail, setSummaryDetail] = useState<Quotation | null>(null);
  const [salesUsers, setSalesUsers] = useState<UserOption[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [documentPreview, setDocumentPreview] = useState<{ id: number; code: string; kind: "pdf" | "quotation-excel"; details: { customerName: string; productCategory: string; specType: string; woodFaceType: string; areaSqm: number; proposedPriceVnd?: number } } | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [filters, setFilters] = useState({ search: "", productCategory: "", approvalStatus: "", slaStatus: "", stageSlaStatus: "", startDate: "", endDate: "", minPrice: "", maxPrice: "", salesUserId: "", sortBy: "createdAt", sortOrder: "desc", limit: "10" });
  useEffect(() => { setFilters((current) => current.approvalStatus === (approvalStatusOverride ?? "") ? current : { ...current, approvalStatus: approvalStatusOverride ?? "" }); }, [approvalStatusOverride]);
  useRfqDeepLink((id, action) => {
    if (action === "REVISION" || action === "DETAIL") return;
    if (onDetail) { onDetail(id); return; }
    setSummaryId(id);
    const listed = rows.find((row) => row.id === id);
    if (listed) { setSummaryDetail(listed); return; }
    setSummaryDetail(null);
    fetch(`/api/v1/quotations/${id}`, { headers: apiHeaders() }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không mở được RFQ từ thông báo");
      setSummaryDetail(body as Quotation);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Không mở được RFQ từ thông báo"));
  });

  const reload = useCallback(async (page = 1) => {
    const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}");
    setRole(user.role ?? "");
    const params = new URLSearchParams({ page: String(page), limit: filters.limit });
    Object.entries(filters).forEach(([key, value]) => { if (value && key !== "limit") params.set(key, value); });
    if (largeOrPending) params.set("largeOrPending", "true");
    const response = await fetch(`/api/v1/quotations?${params}`, { headers: apiHeaders() });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được lịch sử báo giá");
    setRows(body.quotations as Quotation[]);
    setPagination(body.pagination);
  }, [filters, largeOrPending]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void reload(1).catch((cause) => setError(cause instanceof Error ? cause.message : "Không tải được lịch sử")); }, 250);
    return () => window.clearTimeout(timer);
  }, [reload]);
  useLiveRefresh(() => reload(pagination.page).catch((cause) => setError(cause instanceof Error ? cause.message : "Không tải được lịch sử")));
  useEffect(() => {
    if (!["EXECUTIVE", "SALES_MANAGER", "PRICING_MANAGER", "TECH_MANAGER", "SYSTEM_ADMIN"].includes(role)) return;
    fetch("/api/v1/quotations/sales-users", { headers: apiHeaders() }).then((response) => response.json()).then((body) => setSalesUsers(body.users ?? [])).catch(() => setSalesUsers([]));
  }, [role]);

  async function decide(id: number, decision: "APPROVE" | "REJECT") {
    setError("");
    const reason = decision === "REJECT" ? window.prompt("Nhập lý do từ chối")?.trim() : undefined;
    if (decision === "REJECT" && !reason) return;
    const previous = rows.find((row) => row.id === id);
    if (previous) {
      const now = new Date().toISOString();
      const next = { ...previous };
      if (decision === "REJECT") next.approvalStatus = "REJECTED";
      else if (previous.approvalStatus === "PENDING_SALES_MGR") next.approvalStatus = "APPROVED";
      else if (role === "PRICING_MANAGER") {
        next.pricingApprovedAt = now;
        if (previous.executiveApprovedAt) next.approvalStatus = "APPROVED";
      } else if (role === "EXECUTIVE") {
        next.executiveApprovedAt = now;
        if (previous.pricingApprovedAt) next.approvalStatus = "APPROVED";
      }
      setRows((current) => current.map((row) => row.id === id ? next : row));
    }
    try {
      const response = await fetch(`/api/v1/quotations/${id}/approve`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được trạng thái RFQ");
      setRows((current) => current.map((row) => row.id === id ? { ...row, ...body } : row));
      notifyRfqUpdated();
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(cause instanceof Error ? cause.message : "Không cập nhật được trạng thái RFQ");
    }
  }

  async function stageAction(id: number, action: "sla/fast-track" | "stage/complete" | "sla/override" | "lock" | "unlock") {
    setError("");
    const reason = action === "sla/override" ? window.prompt("Nhập lý do duyệt vượt cấp")?.trim() : undefined;
    if (action === "sla/override" && !reason) return;
    const previous = rows.find((row) => row.id === id);
    if (previous) {
      const now = new Date().toISOString();
      const optimistic = action === "lock" ? { ...previous, isLocked: true, lockedAt: now }
        : action === "unlock" ? { ...previous, isLocked: false, lockedAt: null, lockedByUserId: null }
        : action === "sla/fast-track" ? { ...previous, isPriority: true }
        : action === "sla/override" ? { ...previous, approvalStatus: "APPROVED", completedAt: now, stageSlaStatus: "COMPLETE", currentStageDepartment: null }
          : { ...previous, completedAt: now, stageSlaStatus: "COMPLETE" };
      setRows((current) => current.map((row) => row.id === id ? optimistic : row));
    }
    try {
      const response = await fetch(`/api/v1/quotations/${id}/${action}`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ ...(reason ? { reason } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được SLA");
      if (body.quotation) setRows((current) => current.map((row) => row.id === id ? { ...row, ...body.quotation } : row));
      notifyRfqUpdated();
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(cause instanceof Error ? cause.message : "Không cập nhật được SLA");
    }
  }

  async function recordDeal(id: number, status: "WON" | "LOST") {
    const choices = ["Giá cao so với đối thủ", "Trễ tiến độ báo giá", "Khách hủy dự án", "Khách đổi phương án"];
    const answer = status === "LOST" ? window.prompt(`Nhập số 1–4 hoặc lý do khác:\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join("\n")}`)?.trim() : undefined;
    const reason = answer && /^[1-4]$/.test(answer) ? choices[Number(answer) - 1] : answer;
    if (status === "LOST" && !reason) return;
    const previous = rows.find((row) => row.id === id);
    setRows((current) => current.map((row) => row.id === id ? { ...row, approvalStatus: status, dealLossReason: reason ?? null } : row));
    try {
      const response = await fetch(`/api/v1/quotations/${id}/deal`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ status, ...(reason ? { reason } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được kết quả deal");
      notifyRfqUpdated();
    } catch (cause) {
      if (previous) setRows((current) => current.map((row) => row.id === id ? previous : row));
      setError(cause instanceof Error ? cause.message : "Không cập nhật được kết quả deal");
    }
  }

  function changeFilter(key: keyof typeof filters, value: string) { setFilters((current) => ({ ...current, [key]: value })); }
  const showFinancials = role !== "TECH_STAFF" && role !== "TECH_MANAGER";
  const columnCount = showFinancials ? 10 : 8;
  const selectClass = "rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
  return <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 px-5 py-5"><div><p className="text-xs font-semibold uppercase tracking-widest text-blue-700">RFQ Workspace</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{largeOrPending ? "Đơn hàng lớn & chờ duyệt" : "Lịch sử báo giá"}</h2><p className="mt-1 text-sm text-slate-500">Tìm kiếm, lọc và xem hồ sơ theo quyền truy cập · {pagination.total.toLocaleString("vi-VN")} RFQ</p></div><label className="text-xs font-medium text-slate-500">Số dòng<select className={`${selectClass} ml-2`} value={filters.limit} onChange={(event) => changeFilter("limit", event.target.value)}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select></label></div>
    <div className="flex flex-wrap gap-3 border-b border-slate-100 bg-white px-4 py-3">
      <label className="text-xs font-medium text-slate-500">Sắp xếp theo<select aria-label="Sắp xếp theo" className={`${selectClass} ml-2`} value={filters.sortBy} onChange={(event) => changeFilter("sortBy", event.target.value)}><option value="createdAt">Ngày tạo</option><option value="rfqCode">Mã RFQ</option><option value="customerName">Khách hàng</option><option value="proposedPriceVnd">Đơn giá</option><option value="areaSqm">Diện tích</option><option value="slaDeadline">Hạn SLA</option><option value="approvalStatus">Trạng thái duyệt</option></select></label>
      <label className="text-xs font-medium text-slate-500">Thứ tự<select aria-label="Thứ tự sắp xếp" className={`${selectClass} ml-2`} value={filters.sortOrder} onChange={(event) => changeFilter("sortOrder", event.target.value)}><option value="desc">Giảm dần / mới trước</option><option value="asc">Tăng dần / cũ trước</option></select></label>
    </div>
    <div className="grid gap-3 border-b border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
      <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4 xl:col-span-5">Danh sách tự lọc sau khi bạn thay đổi tiêu chí.</p>
      <input aria-label="Tìm RFQ, khách hàng hoặc Sales" placeholder="Mã RFQ, khách hàng, Sales" className={selectClass} value={filters.search} onChange={(event) => changeFilter("search", event.target.value)} />
      <select aria-label="Nhóm sản phẩm" className={selectClass} value={filters.productCategory} onChange={(event) => changeFilter("productCategory", event.target.value)}><option value="">Tất cả sản phẩm</option><option value="INDOOR_FLOORING">Ván sàn trong nhà</option><option value="INDOOR_WALL_CEILING">Vách / trần trong nhà</option><option value="OUTDOOR_WALL">Vách / trần ngoài nhà Thermo</option><option value="OUTDOOR_DECKING">Decking ngoài trời</option></select>
      <select aria-label="Trạng thái duyệt" className={selectClass} value={filters.approvalStatus} onChange={(event) => changeFilter("approvalStatus", event.target.value)}><option value="">Tất cả trạng thái duyệt</option>{["CUSTOM_SPEC_PENDING", "AUTO_APPROVED", "PENDING_SALES_MGR", "PENDING_PRICING", "PENDING_EXEC", "PENDING_PRICING_AND_EXEC", "APPROVED", "REJECTED", "WON", "LOST"].map((status) => <option key={status}>{status}</option>)}</select>
      <select aria-label="Trạng thái SLA" className={selectClass} value={filters.slaStatus} onChange={(event) => changeFilter("slaStatus", event.target.value)}><option value="">Tất cả SLA</option>{["GREEN", "YELLOW", "RED"].map((status) => <option key={status}>{status}</option>)}</select>
      {salesUsers.length > 0 && <select aria-label="Sales phụ trách" className={selectClass} value={filters.salesUserId} onChange={(event) => changeFilter("salesUserId", event.target.value)}><option value="">Tất cả Sales</option>{salesUsers.map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.username}</option>)}</select>}
      <label className="text-xs text-slate-500">Từ ngày<input aria-label="Từ ngày" type="date" className={`${selectClass} mt-1 block w-full`} value={filters.startDate} onChange={(event) => changeFilter("startDate", event.target.value)} /></label>
      <label className="text-xs text-slate-500">Đến ngày<input aria-label="Đến ngày" type="date" className={`${selectClass} mt-1 block w-full`} value={filters.endDate} onChange={(event) => changeFilter("endDate", event.target.value)} /></label>
      <input aria-label="Giá trị đơn hàng tối thiểu" type="number" min="0" placeholder="Giá trị đơn từ (₫)" className={selectClass} value={filters.minPrice} onChange={(event) => changeFilter("minPrice", event.target.value)} />
      <input aria-label="Giá trị đơn hàng tối đa" type="number" min="0" placeholder="Giá trị đơn đến (₫)" className={selectClass} value={filters.maxPrice} onChange={(event) => changeFilter("maxPrice", event.target.value)} />
      <select aria-label="Stage SLA" className={selectClass} value={filters.stageSlaStatus} onChange={(event) => changeFilter("stageSlaStatus", event.target.value)}><option value="">Tất cả công đoạn</option><option value="GREEN">🟢 Trong hạn (&gt; 12h)</option><option value="YELLOW">🟡 Sắp trễ (&lt; 12h)</option><option value="RED">🔴 Quá hạn</option><option value="COMPLETE">Hoàn tất</option></select>
    </div>
    {error && <p role="alert" className="m-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <div className="max-h-[68vh] overflow-auto"><table className="w-full min-w-[1120px] text-left text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2"><thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{["Mã RFQ", "Khách hàng / Sales", "Sản phẩm", "Diện tích", ...(showFinancials ? ["Giá chào/m²", "Giá trị đơn"] : []), "SLA", "Phê duyệt", "Ngày tạo", "Thao tác"].map((label) => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map((row) => {
        const canDecide = (role === "SALES_MANAGER" && row.approvalStatus === "PENDING_SALES_MGR") || (role === "EXECUTIVE" && ((row.approvalStatus === "PENDING_PRICING_AND_EXEC" && !row.executiveApprovedAt) || row.approvalStatus === "PENDING_EXEC")) || (role === "PRICING_MANAGER" && row.approvalStatus === "PENDING_PRICING_AND_EXEC" && !row.pricingApprovedAt);
        const value = row.proposedPriceVnd === undefined ? null : row.proposedPriceVnd * row.areaSqm;
        const urgent = row.stageSlaStatus === "RED" || row.stageSlaStatus === "YELLOW";
        const canFastTrack = ["SALES_MANAGER", "TECH_MANAGER", "PRICING_MANAGER", "EXECUTIVE"].includes(role) && !row.completedAt && (row.stageSlaStatus === "YELLOW" || row.stageSlaStatus === "RED");
        const canOverride = ["PRICING_MANAGER", "EXECUTIVE"].includes(role) && row.stageSlaStatus === "RED" && ["TECHNICAL", "PRICING"].includes(row.currentStageDepartment ?? "");
        const canCompleteStage = (role === "TECH_MANAGER" && row.currentStageDepartment === "TECHNICAL") || (role === "PRICING_MANAGER" && row.currentStageDepartment === "PRICING") || (role === "SALES_MANAGER" && row.currentStageDepartment === "SALES");
        const canTrackDeal = ["SALES_STAFF", "SALES_MANAGER"].includes(role) && ["APPROVED", "AUTO_APPROVED"].includes(row.approvalStatus);
        const canViewHistory = ["SALES_STAFF", "SALES_MANAGER", "TECH_STAFF", "TECH_MANAGER", "EXECUTIVE"].includes(role);
        const canRevise = ["SALES_STAFF", "SALES_MANAGER"].includes(role) && Boolean(onRevise) && !row.isLocked;
        const canManageLock = role === "PRICING_MANAGER";
        const canDecideInMenu = canDecide && role !== "SALES_MANAGER";
        const canExportInMenu = role === "SALES_MANAGER" && ["AUTO_APPROVED", "APPROVED"].includes(row.approvalStatus);
        const hasSecondaryActions = canViewHistory || canRevise || canDecideInMenu || canTrackDeal || canExportInMenu || canFastTrack || canCompleteStage || canOverride || canManageLock;
        return <Fragment key={row.id}>
          <tr className={`border-t border-slate-100 hover:bg-blue-50/40 ${urgent ? "border-l-4 border-l-amber-500" : ""} ${row.stageSlaStatus === "RED" ? "bg-rose-50/50" : ""}`}>
            <td className="px-4 py-3 font-mono font-medium text-blue-800">{row.rfqCode}{row.isPriority && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">Ưu tiên</span>}{row.isLocked && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-700">Đã khóa</span>}</td>
            <td className="px-4 py-3"><div className="font-medium text-slate-800">{row.customerName}</div>{row.projectName && <div className="mt-0.5 text-xs text-blue-700">{row.projectName}</div>}<div className="mt-0.5 text-xs text-slate-500">{row.createdBy?.fullName ?? "Sales"}</div></td>
            <td className="px-4 py-3"><div>{row.productCategory.replaceAll("_", " ")}</div><div className="text-xs text-slate-500">{row.specType} · {row.woodFaceType}</div></td>
            <td className="px-4 py-3">{formatQuantity(row.areaSqm)} m²</td>
            {showFinancials && <><td className="px-4 py-3">{row.proposedPriceVnd === undefined ? "—" : `${money.format(roundVND(row.proposedPriceVnd))} ₫`}</td><td className="px-4 py-3 font-medium">{value === null ? "—" : `${money.format(roundVND(value))} ₫`}</td></>}
            <td className="px-4 py-3"><span title="Trạng thái thời hạn xử lý SLA" className={`rounded-full px-2.5 py-1 text-xs font-semibold ${row.slaStatus === "GREEN" ? "bg-emerald-50 text-emerald-700" : row.slaStatus === "YELLOW" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>{row.slaStatus === "GREEN" ? "Đúng hạn" : row.slaStatus === "YELLOW" ? "Sắp đến hạn" : "Quá hạn"}</span><div className="mt-1 text-[11px] text-slate-500">{row.stageSlaStatus === "COMPLETE" ? "Hoàn tất" : `${row.currentStageDepartment ?? "Chưa phân công"} · ${row.stageSlaStatus ?? ""}`}{row.elapsedMinutes != null ? ` · ${Math.floor(row.elapsedMinutes / 60)}h ${row.elapsedMinutes % 60}m${row.completedAt ? " / hạn 48h" : ""}` : ""}</div></td>
            <td className="px-4 py-3 text-xs font-medium">{(row.workflowStatus ?? row.approvalStatus).replaceAll("_", " ")}{row.dealLossReason && <div className="text-[11px] text-rose-700">{row.dealLossReason}</div>}</td>
            <td className="px-4 py-3 text-xs text-slate-500">{formatIctDate(row.createdAt)}</td>
            <td className="px-4 py-3"><div className="flex flex-wrap items-start gap-2">
              {onDetail ? <button onClick={() => onDetail(row.id)} className="rounded-md border border-indigo-200 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">{detailLabel}</button> : <button onClick={() => { setSummaryId(row.id); setSummaryDetail(row); }} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50">{summaryId === row.id ? "Đang xem" : "Chi tiết"}</button>}
              {hasSecondaryActions && <details className="min-w-24">
                <summary className="cursor-pointer list-none rounded-md border border-slate-200 px-2.5 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-50">Thao tác</summary>
                <div className="mt-2 flex min-w-48 flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
                  {canViewHistory && <button onClick={() => setHistoryId(row.id)} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-medium text-blue-800">Lịch sử phiên bản</button>}
                  {canRevise && <button onClick={() => onRevise?.(row.id)} className="rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">Sửa RFQ</button>}
                  {canManageLock && <button onClick={() => void stageAction(row.id, row.isLocked ? "unlock" : "lock")} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800">{row.isLocked ? "Mở khóa báo giá" : "Khóa báo giá"}</button>}
                  {canDecideInMenu && <><button onClick={() => void decide(row.id, "APPROVE")} className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white">Duyệt</button><button onClick={() => void decide(row.id, "REJECT")} className="rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700">Từ chối</button></>}
                  {canTrackDeal && <><button onClick={() => void recordDeal(row.id, "WON")} className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white">🏆 Chốt deal</button><button onClick={() => void recordDeal(row.id, "LOST")} className="rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700">❌ Thua deal</button></>}
                  {canExportInMenu && <><button onClick={() => setDocumentPreview({ id: row.id, code: row.rfqCode, kind: "pdf", details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } })} className="rounded-md bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white">Tải PDF</button><button onClick={() => setDocumentPreview({ id: row.id, code: row.rfqCode, kind: "quotation-excel", details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } })} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-800">Xuất Excel</button></>}
                  {canFastTrack && <button onClick={() => void stageAction(row.id, "sla/fast-track")} className="rounded-md border border-amber-300 px-2.5 py-1.5 text-xs font-semibold text-amber-800">⚡ Hối thúc</button>}
                  {canCompleteStage && <button onClick={() => void stageAction(row.id, "stage/complete")} className="rounded-md bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white">Hoàn tất công đoạn</button>}
                  {canOverride && <button onClick={() => void stageAction(row.id, "sla/override")} className="rounded-md bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white">🚨 Vượt cấp</button>}
                </div>
              </details>}
            </div></td>
          </tr>
        </Fragment>;
      })}{rows.length === 0 && !error && <tr><td colSpan={columnCount} className="px-5 py-12 text-center text-slate-500">Không tìm thấy báo giá phù hợp với bộ lọc.</td></tr>}</tbody>
    </table></div>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 text-sm"><span className="text-slate-500">Trang {pagination.page} / {pagination.pages} · {pagination.total.toLocaleString("vi-VN")} kết quả</span><div className="flex gap-2"><button disabled={pagination.page <= 1} onClick={() => void reload(pagination.page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Trước</button><button disabled={pagination.page >= pagination.pages} onClick={() => void reload(pagination.page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Tiếp</button></div></footer>
    {documentPreview && <DocumentPreviewModal kind={documentPreview.kind} quotationId={documentPreview.id} rfqCode={documentPreview.code} details={documentPreview.details} onClose={() => setDocumentPreview(null)} />}
    {summaryId !== null && (() => { const row = summaryDetail?.id === summaryId ? summaryDetail : rows.find((item) => item.id === summaryId); if (!row) return null;
      const isSales = role === "SALES_STAFF" || role === "SALES_MANAGER";
      const canExport = isSales && ["AUTO_APPROVED", "APPROVED"].includes(row.approvalStatus);
      const canShowPending = isSales && (row.approvalStatus.startsWith("PENDING_") || row.approvalStatus === "CUSTOM_SPEC_PENDING");
      const preview = (kind: "pdf" | "quotation-excel") => setDocumentPreview({ id: row.id, code: row.rfqCode, kind, details: { customerName: row.customerName, productCategory: row.productCategory, specType: row.specType, woodFaceType: row.woodFaceType, areaSqm: row.areaSqm, proposedPriceVnd: row.proposedPriceVnd } });
       return <RfqDetailShell label={`Tổng quan RFQ ${row.rfqCode}`} title={`${row.rfqCode} · Tổng quan`} subtitle={row.customerName} version={row.quoteVersion} status={row.approvalStatus} sla={row.slaStatus} masterVersions={row.masterVersions} activeTab="overview" onTabChange={() => undefined} availableTabs={["overview"]} onClose={() => { setSummaryId(null); setSummaryDetail(null); }}
        footer={isSales ? <div className="flex flex-wrap items-center justify-end gap-2">{canExport ? <><button onClick={() => preview("pdf")} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white">📄 Tải Báo Giá PDF</button><button onClick={() => preview("quotation-excel")} className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-800">📊 Xuất Excel</button></> : canShowPending ? <span className="text-sm font-medium text-amber-800">Chờ hoàn tất phê duyệt để xuất Báo giá</span> : null}</div> : undefined}>
         <div className="grid gap-3 sm:grid-cols-2"><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Sản phẩm</p><p className="mt-1 font-medium">{row.productCategory.replaceAll("_", " ")} · {row.specType} · {row.woodFaceType}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Loại khách hàng</p><p className="mt-1 font-medium">{row.customerType === "INDIVIDUAL" ? "Cá nhân" : "Doanh nghiệp"}</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Diện tích</p><p className="mt-1 font-medium">{formatQuantity(row.areaSqm)} m²</p></article>
        {showFinancials && row.proposedPriceVnd !== undefined && <><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Giá chào mong muốn</p><p className="mt-1 font-semibold">{money.format(roundVND(row.proposedPriceVnd))} ₫/m²</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Giá niêm yết gốc</p><p className="mt-1 font-semibold">{money.format(roundVND(row.baseTargetPriceVnd ?? (row.salesMultiplier ? row.proposedPriceVnd / row.salesMultiplier : row.proposedPriceVnd)))} ₫/m²</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Hệ số kinh doanh · Chiết khấu</p><p className="mt-1 font-semibold">×{(row.salesMultiplier ?? 1).toFixed(2)} · {roundPercent(row.discountPercent ?? Math.max(0, (1 - (row.salesMultiplier ?? 1)) * 100)).toFixed(2)}%</p></article><article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Giảm giá toàn đơn · Tổng giá trị</p><p className="mt-1 font-semibold">{money.format(roundVND(row.discountAmountVnd ?? 0))} ₫ · {money.format(roundVND(row.proposedTotalVnd ?? row.proposedPriceVnd * row.areaSqm))} ₫</p></article></>}
         <article className="rounded-xl border bg-slate-50 p-4"><p className="text-xs text-slate-500">Công đoạn SLA</p><p className="mt-1 font-medium">{row.currentStageDepartment ?? "Hoàn tất"} · {row.stageSlaStatus ?? row.slaStatus}</p></article>{row.rejectionReason && <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800 sm:col-span-2">Lý do phản hồi: {row.rejectionReason}</p>}</div>
      </RfqDetailShell>;
    })()}
     {historyId !== null && (() => { const historyRow = rows.find((row) => row.id === historyId); return <RfqDetailShell label={`Lịch sử phiên bản RFQ ${historyRow?.rfqCode ?? "RFQ"}`} title={`${historyRow?.rfqCode ?? "RFQ"} · Lịch sử thay đổi`} subtitle={historyRow?.customerName ?? "Nhật ký báo giá"} version={historyRow?.quoteVersion} status={historyRow?.approvalStatus} sla={historyRow?.slaStatus} masterVersions={historyRow?.masterVersions} activeTab="history" onTabChange={() => undefined} availableTabs={["history"]} onClose={() => setHistoryId(null)}><RfqVersionHistoryPanel quotationId={historyId} /></RfqDetailShell>; })()}
  </section>;
}
