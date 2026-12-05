"use client";

import { friendlyErrorMessage } from "../../lib/friendlyErrors";

import { FormEvent, useEffect, useState } from "react";
import RoleGate from "../../components/RoleGate";
import { confirmAction, notifyActionComplete } from "../../lib/actionFeedback";

type Settings = {
  usdVndRate: string;
  costPriceRatio: string;
  executiveMinMultiplier: string;
  executiveMinContractVnd: string;
  managerMaxFactoryCostIncreasePercent: string;
};
type ApproverUser = { id: string; username: string; fullName: string };
type ApprovalAssignees = { salesManagerUserId: string; executiveUserId: string };
type ApprovalAssigneeChoices = { salesManagers: ApproverUser[]; executives: ApproverUser[] };
const empty: Settings = { usdVndRate: "26100", costPriceRatio: "0.54", executiveMinMultiplier: "0.95", executiveMinContractVnd: "500000000", managerMaxFactoryCostIncreasePercent: "5" };

function AdminSettings() {
  const [token, setToken] = useState("");
  const [values, setValues] = useState(empty);
  const [assignees, setAssignees] = useState<ApprovalAssignees>({ salesManagerUserId: "", executiveUserId: "" });
  const [assigneeChoices, setAssigneeChoices] = useState<ApprovalAssigneeChoices>({ salesManagers: [], executives: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const jwt = sessionStorage.getItem("tdh_access_token") ?? "";
    setToken(jwt);
    if (!jwt) { setError("Phiên đăng nhập đã hết hạn."); setLoading(false); return; }
    void fetch("/api/v1/masters/settings", { headers: { Authorization: `Bearer ${jwt}` } })
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không tải được cấu hình.");
        setValues({ usdVndRate: String(body.USD_VND_RATE), costPriceRatio: String(body.COST_PRICE_RATIO),
          executiveMinMultiplier: String(body.approvalPolicy.executiveMinMultiplier),
          executiveMinContractVnd: String(body.approvalPolicy.executiveMinContractVnd),
          managerMaxFactoryCostIncreasePercent: String(body.approvalPolicy.managerMaxFactoryCostIncreasePercent) });
        setAssignees({
          salesManagerUserId: Number(body.approvalAssignees?.salesManagerUserId) > 0 ? String(body.approvalAssignees.salesManagerUserId) : "",
          executiveUserId: Number(body.approvalAssignees?.executiveUserId) > 0 ? String(body.approvalAssignees.executiveUserId) : "",
        });
        setAssigneeChoices(body.approvalAssigneeChoices ?? { salesManagers: [], executives: [] });
      }).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được cấu hình.")))
      .finally(() => setLoading(false));
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!await confirmAction("Cấu hình phê duyệt mới áp dụng cho các RFQ xử lý sau thời điểm lưu.", {
      title: "Lưu cấu hình hệ thống?", confirmLabel: "Lưu cấu hình",
    })) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/v1/masters/settings", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ usdVndRate: Number(values.usdVndRate), costPriceRatio: Number(values.costPriceRatio), approvalPolicy: {
          maxBaselineCostPriceRatio: Number(values.costPriceRatio), executiveMinMultiplier: Number(values.executiveMinMultiplier),
          executiveMinContractVnd: Number(values.executiveMinContractVnd), managerMaxFactoryCostIncreasePercent: Number(values.managerMaxFactoryCostIncreasePercent),
        }, approvalAssignees: { salesManagerUserId: assignees.salesManagerUserId || null, executiveUserId: assignees.executiveUserId || null } }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không lưu được cấu hình.");
      notifyActionComplete("Đã lưu cấu hình hệ thống.");
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không lưu được cấu hình.")); }
    finally { setSaving(false); }
  }
  const fields: Array<[keyof Settings, string, string, string]> = [
    ["usdVndRate", "Tỷ giá USD/VNĐ", "26.100", "1"],
    ["costPriceRatio", "Tỷ trọng NVLVT trong giá xưởng gốc", "0,54 = 54%", "0.001"],
    ["executiveMinMultiplier", "Hệ số kinh doanh tối đa trước khi trình Ban Điều hành", "0,95", "0.01"],
    ["executiveMinContractVnd", "Ngưỡng giá trị hợp đồng trình Ban Điều hành (VNĐ)", "500.000.000", "1000000"],
    ["managerMaxFactoryCostIncreasePercent", "Mức tăng giá xưởng tối đa để trình Quản lý Kinh doanh (%)", "5", "0.1"],
  ];
  return <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8"><div className="mx-auto max-w-4xl">
    <header className="mb-6"><p className="text-xs font-bold uppercase tracking-widest text-tdh-700">Quản trị hệ thống</p><h1 className="mt-2 text-3xl font-bold">Cấu hình báo giá</h1><p className="mt-2 text-sm text-slate-600">Thay đổi áp dụng cho lần tính giá hoặc duyệt tiếp theo. Các bản lưu RFQ đã tạo được giữ nguyên.</p></header>
    {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <form onSubmit={(event) => void save(event)} className="rounded-2xl border bg-white p-5 shadow-sm"><div className="grid gap-4 sm:grid-cols-2">
      {fields.map(([key, label, hint, step]) => <label key={key} className="text-sm font-medium text-slate-700">{label}<span className="mt-1 block text-xs font-normal text-slate-500">{hint}</span><input required type="number" min="0" step={step} value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} className="mt-2 w-full rounded-lg border px-3 py-2.5" /></label>)}
    </div><section className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4"><h2 className="font-semibold text-slate-900">Người nhận yêu cầu duyệt</h2><p className="mt-1 text-xs text-slate-600">Chọn một tài khoản chịu trách nhiệm nhận thông báo và duyệt khi có nhiều người cùng vai trò. Nếu chỉ có một tài khoản đang hoạt động, hệ thống tự nhận diện tài khoản đó.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Người duyệt Quản lý Kinh doanh<select value={assignees.salesManagerUserId} onChange={(event) => setAssignees((current) => ({ ...current, salesManagerUserId: event.target.value }))} className="mt-2 w-full rounded-lg border bg-white px-3 py-2.5"><option value="">Tự nhận diện khi chỉ có một người</option>{assigneeChoices.salesManagers.map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.username}</option>)}</select></label>
        <label className="text-sm font-medium text-slate-700">Người duyệt Ban Điều hành mặc định<select value={assignees.executiveUserId} onChange={(event) => setAssignees((current) => ({ ...current, executiveUserId: event.target.value }))} className="mt-2 w-full rounded-lg border bg-white px-3 py-2.5"><option value="">Tự nhận diện nếu chỉ có một người</option>{assigneeChoices.executives.map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.username}</option>)}</select></label>
      </div></section><div className="mt-6 flex justify-end"><button disabled={loading || saving} className="rounded-lg bg-tdh-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Đang tải…" : saving ? "Đang lưu…" : "Lưu cấu hình"}</button></div></form>
  </div></main>;
}
export default function AdminSettingsPage() { return <RoleGate allowed={["SYSTEM_ADMIN"]}><AdminSettings /></RoleGate>; }
