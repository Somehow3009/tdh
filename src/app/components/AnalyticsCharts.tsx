"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { roundPercent } from "../../server/services/mathUtils";
import { approvalStatusLabel } from "../lib/uiLabels";

export type AnalyticsData = {
  revenueByProductGroup: Array<{ category: string; label: string; revenue: number }>;
  wonRevenueByProductGroup?: Array<{ category: string; label: string; revenue: number }>;
  wonMonthlyTrend?: Array<{ month: string; revenueVnd: number }>;
  approvalStatusDistribution: Array<{ status: string; count: number }>;
  monthlyTrend: Array<{ month: string; revenueVnd: number; grossMarginPercent: number; ebitPercent: number }>;
};

const colors = ["#F47920", "#1E293B", "#64748B", "#94A3B8", "#CBD5E1"];
const money = (value: number) => `${new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value)} ₫`;
const shortApprovalLabels: Record<string, string> = {
  PENDING_SALES_MGR: "Chờ duyệt Sales",
  PENDING_PRICING_AND_EXEC: "Chờ nhiều cấp",
  CUSTOM_SPEC_PENDING: "Chờ kỹ thuật",
  AUTO_APPROVED: "Tự động duyệt",
  PENDING_EXEC: "Chờ Tổng Giám đốc",
  PENDING_PRICING: "Chờ Báo giá",
  APPROVED: "Đã duyệt",
  REJECTED: "Cần chỉnh sửa",
  WON: "Đã chốt",
  LOST: "Không chốt",
  DRAFT: "Bản nháp",
};

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4"><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div>{children}</section>;
}

export default function AnalyticsCharts({ data }: { data: AnalyticsData }) {
  const trend = data.monthlyTrend.map((item) => ({ ...item, month: item.month.slice(5) }));
  const wonTrend = (data.wonMonthlyTrend ?? []).map((item) => ({ ...item, month: item.month.slice(5) }));
  const approvalDistribution = data.approvalStatusDistribution.map((item) => ({
    ...item,
    label: shortApprovalLabels[item.status] ?? approvalStatusLabel(item.status),
  })).sort((a, b) => b.count - a.count);
  return <div className="grid gap-5 lg:grid-cols-2">
    <ChartCard title="Pipeline theo nhóm sản phẩm" subtitle="Tổng giá trị RFQ đang xử lý hoặc đã duyệt · VNĐ">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.revenueByProductGroup} margin={{ top: 8, right: 10, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 12 }} /><YAxis tickFormatter={money} width={72} tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => [money(Number(value)), "Pipeline"]} /><Bar dataKey="revenue" name="Pipeline" radius={[7, 7, 0, 0]}>{data.revenueByProductGroup.map((entry, index) => <Cell key={entry.category} fill={colors[index % colors.length]} />)}</Bar></BarChart></ResponsiveContainer></div>
    </ChartCard>
    <ChartCard title="Doanh thu hợp đồng đã chốt" subtitle="RFQ trạng thái WON theo tháng ghi nhận · VNĐ">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={wonTrend} margin={{ top: 8, right: 10, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis tickFormatter={money} width={72} tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => [money(Number(value)), "Doanh thu WON"]} /><Bar dataKey="revenueVnd" name="Doanh thu WON" fill="#15803D" radius={[7, 7, 0, 0]} /></BarChart></ResponsiveContainer></div>
      <div className="mt-4 border-t pt-3"><p className="mb-2 text-xs font-semibold text-slate-600">Cơ cấu theo nhóm sản phẩm</p><div className="flex flex-wrap gap-2">{(data.wonRevenueByProductGroup ?? []).map((item) => <span key={item.category} className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs text-emerald-800">{item.label}: {money(item.revenue)}</span>)}{!(data.wonRevenueByProductGroup ?? []).length && <span className="text-xs text-slate-500">Chưa có RFQ WON.</span>}</div></div>
    </ChartCard>
    <ChartCard title="Hồ sơ theo trạng thái" subtitle="Số lượng RFQ tại thời điểm hiện tại · hồ sơ">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={approvalDistribution} layout="vertical" margin={{ top: 8, right: 16, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="label" width={142} interval={0} tick={{ fontSize: 11 }} /><Tooltip formatter={(value, _name, item) => [value, approvalStatusLabel(String(item.payload.status))]} /><Bar dataKey="count" name="Số hồ sơ" fill="#F47920" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer></div>
    </ChartCard>
    <ChartCard title="Xu hướng biên lợi nhuận" subtitle="Tỷ lệ trên giá chào khách: Lợi nhuận gộp / Giá chào và Lợi nhuận trước thuế / Giá chào">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis unit="%" /><Tooltip formatter={(value, name) => [`${roundPercent(Number(value)).toFixed(2)}%`, name]} /><Legend /><Area type="monotone" dataKey="grossMarginPercent" name="Biên lợi nhuận gộp / Giá chào khách" stroke="#1e5b44" fill="#bfdfce" fillOpacity={0.7} /><Area type="monotone" dataKey="ebitPercent" name="Lợi nhuận trước thuế / Giá chào khách" stroke="#c65e1b" fill="#fed7aa" fillOpacity={0.65} /></AreaChart></ResponsiveContainer></div>
    </ChartCard>
  </div>;
}

export function CostCompositionChart({ data }: { data: { directMaterialVnd: number; laborVnd: number; overheadVnd: number } }) {
  const parts = [{ name: "Nguyên vật liệu trực tiếp", value: data.directMaterialVnd }, { name: "Nhân công · 7.5% / Chi phí NVLVT trực tiếp", value: data.laborVnd }, { name: "Sản xuất chung · 3.5% / Chi phí NVLVT trực tiếp", value: data.overheadVnd }];
  return <div className="h-64"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={parts} dataKey="value" nameKey="name" innerRadius={58} outerRadius={88} paddingAngle={3}>{parts.map((part, index) => <Cell key={part.name} fill={colors[index]} />)}</Pie><Tooltip formatter={(value) => [`${money(Number(value))} /m²`, "Chi phí bình quân"]} /><Legend /></PieChart></ResponsiveContainer></div>;
}

export function YieldFactorChart({ data }: { data: Array<{ component: string; averageYieldFactor: number }> }) {
  const labels: Record<string, string> = { WOOD_FACE: "Mặt gỗ", PLYWOOD: "Plywood", THERMO_CORE: "Lõi Thermo", SOLID: "Solid" };
  return <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.map((entry) => ({ ...entry, label: labels[entry.component] ?? entry.component }))} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis /><Tooltip formatter={(value) => [Number(value).toFixed(2), "Hệ số phôi gỗ thô (/ m³ gỗ tinh thành phẩm)"]} /><Bar dataKey="averageYieldFactor" name="Hệ số phôi gỗ thô (/ m³ gỗ tinh thành phẩm)" fill="#F47920" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>;
}
