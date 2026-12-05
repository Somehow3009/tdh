"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { roundPercent } from "../../server/services/mathUtils";

export type AnalyticsData = {
  revenueByProductGroup: Array<{ category: string; label: string; revenue: number }>;
  wonRevenueByProductGroup?: Array<{ category: string; label: string; revenue: number }>;
  wonMonthlyTrend?: Array<{ month: string; revenueVnd: number }>;
  approvalStatusDistribution: Array<{ status: string; count: number }>;
  slaHealthBreakdown: Array<{ status: string; count: number }>;
  monthlyTrend: Array<{ month: string; revenueVnd: number; grossMarginPercent: number; ebitPercent: number }>;
  slaBottleneck?: Array<{ department: string; averageHours: number; completedStages: number; overdueNow: number }>;
};

const colors = ["#2563eb", "#0d9488", "#f59e0b", "#8b5cf6", "#64748b"];
const statusColors: Record<string, string> = { AUTO_APPROVED: "#059669", APPROVED: "#2563eb", PENDING_SALES_MGR: "#f59e0b", PENDING_PRICING: "#0ea5e9", PENDING_EXEC: "#f97316", PENDING_PRICING_AND_EXEC: "#f97316", REJECTED: "#64748b", DRAFT: "#94a3b8" };
const money = (value: number) => `${new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value)} ₫`;

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4"><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div>{children}</section>;
}

export default function AnalyticsCharts({ data }: { data: AnalyticsData }) {
  const trend = data.monthlyTrend.map((item) => ({ ...item, month: item.month.slice(5) }));
  const wonTrend = (data.wonMonthlyTrend ?? []).map((item) => ({ ...item, month: item.month.slice(5) }));
  return <div className="grid gap-5 lg:grid-cols-2">
    <ChartCard title="Dự báo doanh số theo nhóm sản phẩm" subtitle="Giá trị RFQ đang xử lý hoặc đã duyệt; không bao gồm doanh thu đã chốt">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.revenueByProductGroup} margin={{ top: 8, right: 10, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 12 }} /><YAxis tickFormatter={money} width={72} tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => [money(Number(value)), "Doanh thu"]} /><Bar dataKey="revenue" name="Doanh thu" radius={[7, 7, 0, 0]}>{data.revenueByProductGroup.map((entry, index) => <Cell key={entry.category} fill={colors[index % colors.length]} />)}</Bar></BarChart></ResponsiveContainer></div>
    </ChartCard>
    <ChartCard title="Doanh thu đã chốt · WON" subtitle="Chỉ cộng RFQ trạng thái WON, theo tháng ghi nhận">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={wonTrend} margin={{ top: 8, right: 10, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis tickFormatter={money} width={72} tick={{ fontSize: 11 }} /><Tooltip formatter={(value) => [money(Number(value)), "Doanh thu WON"]} /><Bar dataKey="revenueVnd" name="Doanh thu WON" fill="#059669" radius={[7, 7, 0, 0]} /></BarChart></ResponsiveContainer></div>
      <div className="mt-4 border-t pt-3"><p className="mb-2 text-xs font-semibold text-slate-600">Cơ cấu theo nhóm sản phẩm</p><div className="flex flex-wrap gap-2">{(data.wonRevenueByProductGroup ?? []).map((item) => <span key={item.category} className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs text-emerald-800">{item.label}: {money(item.revenue)}</span>)}{!(data.wonRevenueByProductGroup ?? []).length && <span className="text-xs text-slate-500">Chưa có RFQ WON.</span>}</div></div>
    </ChartCard>
    <ChartCard title="Trạng thái phê duyệt" subtitle="Phân bổ RFQ theo trạng thái hiện tại">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.approvalStatusDistribution} dataKey="count" nameKey="status" innerRadius={62} outerRadius={96} paddingAngle={3} label={({ name, value }) => `${String(name).replaceAll("_", " ")} (${value})`}>{data.approvalStatusDistribution.map((entry) => <Cell key={entry.status} fill={statusColors[entry.status] ?? colors[0]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer></div>
    </ChartCard>
    <ChartCard title="Xu hướng biên lợi nhuận" subtitle="Tỷ lệ trên giá chào khách: Lợi nhuận gộp / Giá chào và Lợi nhuận trước thuế / Giá chào">
      <div className="h-72"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis unit="%" /><Tooltip formatter={(value, name) => [`${roundPercent(Number(value)).toFixed(2)}%`, name]} /><Legend /><Area type="monotone" dataKey="grossMarginPercent" name="Biên lợi nhuận gộp / Giá chào khách" stroke="#1e5b44" fill="#bfdfce" fillOpacity={0.7} /><Area type="monotone" dataKey="ebitPercent" name="Lợi nhuận trước thuế / Giá chào khách" stroke="#c65e1b" fill="#fed7aa" fillOpacity={0.65} /></AreaChart></ResponsiveContainer></div>
    </ChartCard>
    <ChartCard title="Sức khỏe SLA" subtitle="Phân bổ trạng thái SLA của toàn bộ RFQ">
      <div className="flex h-72 flex-col justify-center gap-5 px-2">{[{ key: "GREEN", title: "Đúng hạn", color: "bg-emerald-500" }, { key: "YELLOW", title: "Sắp đến hạn", color: "bg-amber-400" }, { key: "RED", title: "Quá hạn", color: "bg-rose-500" }].map((item) => { const count = data.slaHealthBreakdown.find((entry) => entry.status === item.key)?.count ?? 0; const total = data.slaHealthBreakdown.reduce((sum, entry) => sum + entry.count, 0); const pct = total ? (count / total) * 100 : 0; return <div key={item.key}><div className="mb-1 flex justify-between text-sm"><span className="font-medium">{item.title}</span><span className="text-slate-500">{count.toLocaleString("vi-VN")} / {total.toLocaleString("vi-VN")} RFQ · {roundPercent(pct).toFixed(2)}% trong tổng số RFQ</span></div><div className="h-3 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${item.color}`} style={{ width: `${pct}%` }} /></div></div>; })}</div>
    </ChartCard>
    <ChartCard title="SLA bottleneck theo phòng ban" subtitle="Thời gian xử lý trung bình từ log công đoạn đã đóng; số RFQ đang quá hạn">
      <div className="space-y-4 py-2">{(data.slaBottleneck ?? []).length === 0 && <p className="text-sm text-slate-500">Chưa có đủ log công đoạn để tính thời gian trung bình.</p>}{(data.slaBottleneck ?? []).map((item) => { const width = Math.min(100, item.averageHours / 12 * 100); return <div key={item.department}><div className="mb-1 flex justify-between gap-3 text-sm"><span className="font-medium">{item.department}</span><span className="text-slate-500">TB {item.averageHours.toFixed(1)}h · {item.completedStages} lượt · {item.overdueNow} quá hạn</span></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${item.overdueNow ? "bg-rose-500" : "bg-blue-500"}`} style={{ width: `${width}%` }} /></div></div>; })}</div>
    </ChartCard>
  </div>;
}

export function CostCompositionChart({ data }: { data: { directMaterialVnd: number; laborVnd: number; overheadVnd: number } }) {
  const parts = [{ name: "Nguyên vật liệu trực tiếp", value: data.directMaterialVnd }, { name: "Nhân công · 7.5% / Chi phí NVLVT trực tiếp", value: data.laborVnd }, { name: "Sản xuất chung · 3.5% / Chi phí NVLVT trực tiếp", value: data.overheadVnd }];
  return <div className="h-64"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={parts} dataKey="value" nameKey="name" innerRadius={58} outerRadius={88} paddingAngle={3}>{parts.map((part, index) => <Cell key={part.name} fill={colors[index]} />)}</Pie><Tooltip formatter={(value) => [`${money(Number(value))} /m²`, "Chi phí bình quân"]} /><Legend /></PieChart></ResponsiveContainer></div>;
}

export function YieldFactorChart({ data }: { data: Array<{ component: string; averageYieldFactor: number }> }) {
  const labels: Record<string, string> = { WOOD_FACE: "Mặt gỗ", PLYWOOD: "Plywood", THERMO_CORE: "Lõi Thermo", SOLID: "Solid" };
  return <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.map((entry) => ({ ...entry, label: labels[entry.component] ?? entry.component }))} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis /><Tooltip formatter={(value) => [Number(value).toFixed(2), "Hệ số phôi gỗ thô (/ m³ gỗ tinh thành phẩm)"]} /><Bar dataKey="averageYieldFactor" name="Hệ số phôi gỗ thô (/ m³ gỗ tinh thành phẩm)" fill="#2563eb" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>;
}
