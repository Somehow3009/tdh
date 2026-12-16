"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { FormEvent, useCallback, useEffect, useState } from "react";
import RfqHistoryTable from "../components/RfqHistoryTable";
import TechnicalBomModal from "../components/TechnicalBomModal";
import ActionIcon from "../components/ActionIcon";
import { YieldFactorChart } from "../components/AnalyticsCharts";
import RoleGate from "../components/RoleGate";
import { notifyRfqUpdated, useLiveRefresh, useRfqDeepLink } from "../lib/liveRefresh";
import { formatCompactNumber } from "../lib/numberFormat";

type Norm = { id: string; structureType: string; woodYieldFactor: number; glueNormKgSqm: number; normVersion: string; status: string; isActive: boolean };
type Analytics = { technicalVolume: { netVolumeM3: number; grossVolumeM3: number }; yieldDistribution: Array<{ component: string; averageYieldFactor: number; count: number }> };

function TechnicalPortal() {
  const [rows, setRows] = useState<Norm[]>([]);
  const [normPage, setNormPage] = useState(1);
  const [normPageSize, setNormPageSize] = useState(10);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ structureType: "2_LAYER", woodYieldFactor: "3.2", glueNormKgSqm: "0.33", normVersion: "norm_v2026.2" });
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  useRfqDeepLink(setSelectedRfqId);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const api = useCallback(async (path: string, init?: RequestInit) => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const response = await fetch(path, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...init?.headers } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error ?? "Yêu cầu không thành công"); return payload;
  }, []);
  const load = useCallback(async () => {
    try { const user = JSON.parse(sessionStorage.getItem("tdh_user") ?? "{}"); setRole(user.role ?? ""); setRows(await api("/api/v1/masters/norms")); if (user.role === "TECH_MANAGER") setAnalytics(await api("/api/v1/analytics/dashboard-summary")); }
    catch (cause) { setError(friendlyErrorMessage(cause, "Không tải được TechnicalNorm")); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    try { await api("/api/v1/masters/norms", { method: "POST", body: JSON.stringify({ ...form, woodYieldFactor: Number(form.woodYieldFactor), glueNormKgSqm: Number(form.glueNormKgSqm) }) }); await load(); notifyRfqUpdated(); }
    catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được định mức")); }
  }
  async function approve(id: string) {
    try { await api(`/api/v1/masters/norms/${id}/approve`, { method: "POST" }); await load(); notifyRfqUpdated(); }
    catch (cause) { setError(friendlyErrorMessage(cause, "Không thể publish định mức")); }
  }
  const weightedYield = analytics && analytics.technicalVolume.netVolumeM3 > 0 ? analytics.technicalVolume.grossVolumeM3 / analytics.technicalVolume.netVolumeM3 : 0;
  const manager = role === "TECH_MANAGER";
  const normPages = Math.max(1, Math.ceil(rows.length / normPageSize));
  const visibleNorms = rows.slice((normPage - 1) * normPageSize, normPage * normPageSize);
  useEffect(() => { if (normPage > normPages) setNormPage(normPages); }, [normPage, normPages]);
  return <main className="w-full"><div className="w-full">
    <header className="mb-6"><p className="text-sm font-semibold uppercase tracking-widest text-tdh-700">Phòng Kỹ thuật · {manager ? "Quản lý" : "Nhân viên"}</p><h1 className="mt-2 text-3xl font-bold">{manager ? "Quản trị định mức & BOM" : "Tiếp nhận và bóc BOM"}</h1><p className="mt-2 text-slate-500">{manager ? "Theo dõi hiệu suất bóc tách, duyệt định mức và điều chỉnh phiên bản BOM." : "Tập trung xử lý báo giá, rà soát cấu hình vật liệu và mở chi tiết cách hệ thống tính BOM."}</p></header>
    {manager && <section className="mb-5 grid gap-3 sm:grid-cols-3"><article className="rounded-2xl border bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Gỗ tinh đã báo giá tháng này</p><p className="mt-2 text-2xl font-bold">{formatCompactNumber(analytics?.technicalVolume.netVolumeM3, 3)} <span className="text-sm font-medium text-slate-400">m³</span></p></article><article className="rounded-2xl border bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Gỗ thô tương đương</p><p className="mt-2 text-2xl font-bold">{formatCompactNumber(analytics?.technicalVolume.grossVolumeM3, 3)} <span className="text-sm font-medium text-slate-400">m³</span></p></article><article className="rounded-2xl border bg-white p-4 shadow-sm"><p className="text-xs text-slate-500">Hệ Số Phôi Gỗ Thô (/ m³ Gỗ Tinh Thành Phẩm)</p><p className="mt-2 text-2xl font-bold">{weightedYield ? formatCompactNumber(weightedYield, 2) : "?"}<span className="ml-1 text-sm font-medium text-slate-400">×</span></p></article></section>}
    {manager && <details className="mb-5 rounded-2xl border bg-white p-5 shadow-sm"><summary className="cursor-pointer font-semibold">Biểu đồ hệ số hao hụt theo nhóm BOM</summary><p className="mt-2 text-xs text-slate-500">Chuẩn tham chiếu: Ash/Oak 3.20, Thermo Pine 1.50, Plywood 1.03, Solid 2.00.</p>{analytics && <YieldFactorChart data={analytics.yieldDistribution} />}</details>}
    <details className="mb-5 rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer list-none px-5 py-4 font-semibold">{manager ? "Thêm / cập nhật Technical Norm" : "Gửi đề xuất định mức"}<span className="float-right text-sm font-normal text-slate-500">Mở biểu mẫu</span></summary><form onSubmit={save} className="grid gap-3 border-t p-5 sm:grid-cols-5">
      <label className="text-sm font-medium">Cấu trúc<select value={form.structureType} onChange={e => setForm({ ...form, structureType: e.target.value })} className="mt-1.5 w-full rounded-lg border p-3"><option value="2_LAYER">Ván 2 lớp</option><option value="3_LAYER">Ván 3 lớp</option><option value="SOLID">Gỗ nguyên khối</option><option value="PLYWOOD">Plywood</option></select></label>
      <label className="text-sm font-medium">Hệ số phôi gỗ thô / m³ gỗ tinh<input required type="number" min="0" step="0.01" aria-label="Hệ số phôi gỗ thô / m³ gỗ tinh" value={form.woodYieldFactor} onChange={e => setForm({ ...form, woodYieldFactor: e.target.value })} className="mt-1.5 w-full rounded-lg border p-3" /></label>
      <label className="text-sm font-medium">Định mức keo (kg/m²)<input required type="number" min="0" step="0.01" aria-label="Định mức keo (kg/m²)" value={form.glueNormKgSqm} onChange={e => setForm({ ...form, glueNormKgSqm: e.target.value })} className="mt-1.5 w-full rounded-lg border p-3" /></label>
      <label className="text-sm font-medium">Phiên bản định mức<input required aria-label="Phiên bản định mức" value={form.normVersion} onChange={e => setForm({ ...form, normVersion: e.target.value })} className="mt-1.5 w-full rounded-lg border p-3" /></label>
      <button className="rounded-lg bg-tdh-700 p-3 font-semibold text-white">{role === "TECH_MANAGER" ? "Thêm và publish" : "Gửi đề xuất"}</button>
    </form></details>
    {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-3 text-rose-700">{error}</p>}
    <details className="mb-5 rounded-2xl border bg-white shadow-sm"><summary className="cursor-pointer list-none px-5 py-4 font-semibold">Danh mục định mức hiện có <span className="ml-2 text-sm font-normal text-slate-500">{rows.length} cấu hình</span></summary><div className="overflow-x-auto border-t"><table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>{["Cấu trúc", "Hệ Số Phôi Gỗ Thô (/ m³ Gỗ Tinh Thành Phẩm)", "Keo kg/m²", "Phiên bản", "Trạng thái", ""].map(x => <th key={x} className="px-4 py-3">{x}</th>)}</tr></thead><tbody>
      {visibleNorms.map(row => <tr key={row.id} className="border-t"><td className="px-4 py-3">{row.structureType}</td><td className="px-4 py-3 tabular-nums">{row.woodYieldFactor}</td><td className="px-4 py-3 tabular-nums">{row.glueNormKgSqm}</td><td className="whitespace-nowrap px-4 py-3">{row.normVersion}</td><td className="whitespace-nowrap px-4 py-3">{row.status}{row.isActive ? " · active" : ""}</td><td className="px-4 py-3">{role === "TECH_MANAGER" && row.status === "DRAFT" && <button onClick={() => void approve(row.id)} className="rounded-lg bg-emerald-700 px-3 py-2 text-white">Duyệt</button>}</td></tr>)}
      {!rows.length && <tr><td className="px-4 py-8 text-center text-slate-500" colSpan={6}>Chưa có dữ liệu hoặc cần đăng nhập Technical.</td></tr>}
    </tbody></table></div><footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
      <span className="text-slate-500">Trang {normPage} / {normPages} · {rows.length.toLocaleString("vi-VN")} cấu hình</span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-medium text-slate-500">Hiển thị<select aria-label="Số định mức mỗi trang" value={normPageSize} onChange={(event) => { setNormPageSize(Number(event.target.value)); setNormPage(1); }} className="ml-2 rounded-lg border bg-white px-2 py-2 text-sm"><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select></label>
        <button type="button" aria-label="Trang trước" title="Trang trước" disabled={normPage <= 1} onClick={() => setNormPage((page) => page - 1)} className="grid h-9 w-9 place-items-center rounded-lg border disabled:opacity-40"><ActionIcon name="chevronLeft"/></button>
        <button type="button" aria-label="Trang tiếp theo" title="Trang tiếp theo" disabled={normPage >= normPages} onClick={() => setNormPage((page) => page + 1)} className="grid h-9 w-9 place-items-center rounded-lg border disabled:opacity-40"><ActionIcon name="chevronRight"/></button>
      </div>
    </footer></details>
    <RfqHistoryTable detailLabel="BOM kỹ thuật" onDetail={setSelectedRfqId} />
    {selectedRfqId !== null && <TechnicalBomModal quotationId={selectedRfqId} onClose={() => setSelectedRfqId(null)} />}
  </div></main>;
}

export default function TechnicalPage() {
  return <RoleGate allowed={["TECH_STAFF", "TECH_MANAGER"]}><TechnicalPortal /></RoleGate>;
}
