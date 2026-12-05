"use client";

import { friendlyErrorMessage } from "../../lib/friendlyErrors";

import { FormEvent, useCallback, useEffect, useState } from "react";
import RoleGate from "../../components/RoleGate";
import Link from "next/link";
import { confirmAction } from "../../lib/actionFeedback";

type UserRow = { id: string; username: string; fullName: string; role: string; departmentCode: string; positionLevel: string; managerId: string | null; isActive: boolean; mustChangePassword: boolean; lastPasswordResetAt?: string | null; manager?: { id: string; username: string; fullName: string } | null };
type TemporaryCredential = { username: string; fullName: string; temporaryPassword: string };
type NewUserForm = { username: string; fullName: string; role: string; managerId: string };
const initialForm: NewUserForm = { username: "", fullName: "", role: "SALES_STAFF", managerId: "" };
const roleAssignments: Record<string, { departmentCode: string; positionLevel: string }> = {
  SYSTEM_ADMIN: { departmentCode: "ADMIN", positionLevel: "MANAGER" },
  SALES_STAFF: { departmentCode: "SALES", positionLevel: "STAFF" }, SALES_MANAGER: { departmentCode: "SALES", positionLevel: "MANAGER" },
  TECH_STAFF: { departmentCode: "TECHNICAL", positionLevel: "STAFF" }, TECH_MANAGER: { departmentCode: "TECHNICAL", positionLevel: "MANAGER" },
  PRICING_STAFF: { departmentCode: "PRICING", positionLevel: "STAFF" }, PRICING_MANAGER: { departmentCode: "PRICING", positionLevel: "MANAGER" },
  EXECUTIVE: { departmentCode: "EXECUTIVE", positionLevel: "MANAGER" },
};

function downloadCredentials(credentials: TemporaryCredential[]) {
  const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const content = ["username,fullName,temporaryPassword", ...credentials.map((row) => [row.username, row.fullName, row.temporaryPassword].map(escape).join(","))].join("\r\n");
  const blob = new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = "tdh-temporary-user-credentials.csv"; anchor.click(); URL.revokeObjectURL(url);
}

function AdminUsersPortal() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [form, setForm] = useState(initialForm);
  const [department, setDepartment] = useState("");
  const [positionLevel, setPositionLevel] = useState("");
  const [activeStatus, setActiveStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [credentials, setCredentials] = useState<TemporaryCredential[]>([]);

  const load = useCallback(async (jwt: string, requestedPage = 1) => {
    const query = new URLSearchParams({ page: String(requestedPage), limit: String(limit), ...(department ? { departmentCode: department } : {}), ...(positionLevel ? { positionLevel } : {}), ...(activeStatus ? { isActive: activeStatus } : {}), ...(search ? { search } : {}) });
    const response = await fetch(`/api/v1/admin/users?${query}`, { headers: { Authorization: `Bearer ${jwt}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Không tải được danh sách người dùng.");
    setUsers(body.users as UserRow[]); setPage(body.pagination.page); setPages(body.pagination.pages); setTotal(body.pagination.total);
  }, [activeStatus, department, limit, positionLevel, search]);

  useEffect(() => {
    const jwt = sessionStorage.getItem("tdh_access_token") ?? ""; setToken(jwt);
    if (jwt) void load(jwt, 1).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được dữ liệu.")));
  }, [load]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setCredentials([]);
    const assignment = roleAssignments[form.role];
    try {
      const response = await fetch("/api/v1/admin/users", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: form.username, fullName: form.fullName, role: form.role, ...assignment, managerId: form.managerId || null }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không tạo được tài khoản.");
      setCredentials([{ username: body.user.username, fullName: body.user.fullName, temporaryPassword: body.temporaryPassword }]);
      setForm(initialForm); setShowCreate(false); setNotice("Đã tạo tài khoản. Hãy chuyển mật khẩu tạm cho người dùng qua kênh riêng."); await load(token, 1);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không tạo được tài khoản.")); }
    finally { setBusy(false); }
  }

  async function importUsers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!importFile) return;
    setBusy(true); setError(""); setNotice(""); setCredentials([]);
    try {
      const data = new FormData(); data.append("file", importFile);
      const response = await fetch("/api/v1/admin/users/import", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: data });
      const body = await response.json();
      if (!response.ok) throw new Error([body.error, ...(body.issues ?? []).map((issue: { row: number; message: string }) => `Dòng ${issue.row}: ${issue.message}`)].filter(Boolean).join(" "));
      setCredentials(body.credentials as TemporaryCredential[]); setImportFile(null);
      const input = document.getElementById("user-import-file") as HTMLInputElement | null; if (input) input.value = "";
      setNotice(`Đã tạo ${body.createdCount} tài khoản. Mật khẩu tạm chỉ hiển thị trong phiên này.`); await load(token, 1);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Import không thành công.")); }
    finally { setBusy(false); }
  }

  async function downloadTemplate() {
    setError("");
    const response = await fetch("/api/v1/admin/users/template.xlsx", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) { setError("Không tải được file mẫu."); return; }
    const url = URL.createObjectURL(await response.blob()); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "tdh-user-import-template.xlsx"; anchor.click(); URL.revokeObjectURL(url);
  }

  async function updateUser(id: string, patch: { isActive?: boolean; resetPassword?: true }) {
    setError(""); setNotice(""); setCredentials([]);
    try {
      const response = await fetch(`/api/v1/admin/users/${id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(patch) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không cập nhật được tài khoản.");
      if (body.temporaryPassword) setCredentials([{ username: body.user.username, fullName: body.user.fullName, temporaryPassword: body.temporaryPassword }]);
      setNotice(body.temporaryPassword ? "Đã cấp mật khẩu tạm mới. Người dùng phải đổi mật khẩu ở lần đăng nhập kế tiếp." : "Đã cập nhật tài khoản.");
      await load(token, page);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không cập nhật được tài khoản.")); }
  }

  async function resetPassword(user: UserRow) {
    if (!await confirmAction(`Cấp mật khẩu tạm mới cho ${user.fullName}? Các phiên hiện tại sẽ phải đổi mật khẩu.`, {
      title: "Cấp lại mật khẩu", confirmLabel: "Cấp mật khẩu", danger: true,
    })) return;
    await updateUser(user.id, { resetPassword: true });
  }

  const closeCredentials = () => { setCredentials([]); setNotice("Mật khẩu tạm đã ẩn. Nếu chưa lưu, hãy dùng chức năng Cấp lại mật khẩu để tạo mã mới."); };

  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8"><div className="mx-auto max-w-7xl">
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-widest text-tdh-700">Quản trị hệ thống</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Tài khoản người dùng</h1><p className="mt-1 text-sm text-slate-500">Tạo thủ công hoặc nhập Excel · cấp lại mật khẩu tạm khi cần.</p></div><div className="flex gap-2"><Link href="/admin/settings" className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700">Cấu hình hệ thống</Link><button onClick={() => { setShowCreate((value) => !value); setError(""); }} className="rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white">{showCreate ? "Đóng biểu mẫu" : "+ Thêm người dùng"}</button></div></header>
    {error && <p role="alert" className="mb-4 whitespace-pre-line rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{notice}</p>}

    {credentials.length > 0 && <section aria-label="Mật khẩu tạm mới" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-amber-950">Mật khẩu tạm · chỉ xem lần này</h2><p className="mt-1 text-xs text-amber-900">Chuyển cho đúng người dùng qua kênh riêng. Người dùng buộc đổi mật khẩu sau khi đăng nhập.</p></div><div className="flex gap-2"><button onClick={() => downloadCredentials(credentials)} className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm font-medium">Tải danh sách an toàn</button><button onClick={closeCredentials} className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm">Ẩn</button></div></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="text-xs text-amber-900"><th className="py-2">Username</th><th>Họ tên</th><th>Mật khẩu tạm</th></tr></thead><tbody>{credentials.map((item) => <tr key={item.username} className="border-t border-amber-200"><td className="py-2 font-mono">{item.username}</td><td>{item.fullName}</td><td><code className="select-all rounded bg-white px-2 py-1 font-mono">{item.temporaryPassword}</code></td></tr>)}</tbody></table></div></section>}

    <div className="mb-5 grid gap-4 lg:grid-cols-2">
      <section className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="font-semibold">Nhập danh sách từ Excel</h2><p className="mt-1 text-xs text-slate-500">Tệp .xlsx · tối đa 500 dòng · file phải hợp lệ toàn bộ trước khi tạo tài khoản.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => void downloadTemplate()} className="rounded-lg border px-3 py-2 text-sm">Tải file mẫu</button><form onSubmit={(event) => void importUsers(event)} className="flex flex-1 flex-wrap gap-2"><input id="user-import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => setImportFile(event.target.files?.[0] ?? null)} className="min-w-48 flex-1 rounded-lg border p-2 text-sm"/><button disabled={!importFile || busy} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Đang xử lý…" : "Import tài khoản"}</button></form></div></section>
      {showCreate && <form onSubmit={(event) => void createUser(event)} className="grid gap-3 rounded-2xl border bg-white p-4 shadow-sm sm:grid-cols-2"><h2 className="font-semibold sm:col-span-2">Tạo tài khoản thủ công</h2><input required minLength={3} maxLength={50} pattern="[a-z0-9._-]+" placeholder="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.toLowerCase() })} className="rounded-lg border p-2.5"/><input required minLength={2} maxLength={120} placeholder="Họ và tên" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} className="rounded-lg border p-2.5"/><select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value, managerId: "" })} className="rounded-lg border p-2.5">{Object.keys(roleAssignments).map((role) => <option key={role}>{role}</option>)}</select><div className="flex items-center rounded-lg bg-slate-50 px-3 text-sm text-slate-600">{roleAssignments[form.role].departmentCode} · {roleAssignments[form.role].positionLevel}</div><select value={form.managerId} onChange={(event) => setForm({ ...form, managerId: event.target.value })} className="rounded-lg border p-2.5 sm:col-span-2"><option value="">Không gán quản lý</option>{users.filter((user) => user.positionLevel === "MANAGER" && user.isActive && user.departmentCode === roleAssignments[form.role].departmentCode).map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.role}</option>)}</select><p className="text-xs text-slate-500 sm:col-span-2">Hệ thống tự sinh mật khẩu tạm và buộc đổi ở lần đăng nhập đầu tiên.</p><button disabled={busy} className="rounded-lg bg-tdh-700 p-2.5 font-semibold text-white disabled:opacity-50 sm:col-span-2">{busy ? "Đang tạo…" : "Tạo tài khoản & sinh mật khẩu"}</button></form>}
    </div>

    <section className="overflow-hidden rounded-2xl border bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><h2 className="font-semibold">Danh sách tài khoản <span className="font-normal text-slate-500">({total})</span></h2><div className="flex flex-wrap gap-2"><input aria-label="Tìm người dùng" placeholder="Tìm username / họ tên" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"/><select id="department-filter" aria-label="Phòng ban" value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"><option value="">Tất cả phòng ban</option>{["ADMIN", "SALES", "TECHNICAL", "PRICING", "EXECUTIVE"].map((value) => <option key={value}>{value}</option>)}</select><select aria-label="Cấp bậc" value={positionLevel} onChange={(event) => { setPositionLevel(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"><option value="">Tất cả cấp bậc</option><option value="MANAGER">Quản lý</option><option value="STAFF">Nhân viên</option></select><select aria-label="Trạng thái tài khoản" value={activeStatus} onChange={(event) => { setActiveStatus(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"><option value="">Mọi trạng thái</option><option value="true">Đang hoạt động</option><option value="false">Đã khóa</option></select></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="sticky top-0 bg-slate-100 text-xs uppercase text-slate-600"><tr>{["Username", "Họ tên", "Vai trò", "Phòng ban", "Quản lý", "Trạng thái", "Mật khẩu", "Thao tác"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead><tbody>{users.map((user) => <tr key={user.id} className="border-t"><td className="px-3 py-3 font-mono">{user.username}</td><td className="px-3 py-3">{user.fullName}</td><td className="px-3 py-3">{user.role}</td><td className="px-3 py-3">{user.departmentCode} · {user.positionLevel}</td><td className="px-3 py-3">{user.manager?.fullName ?? "—"}</td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-xs ${user.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{user.isActive ? "Hoạt động" : "Đã khóa"}</span></td><td className="px-3 py-3">{user.mustChangePassword ? <span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">Chờ đổi mật khẩu</span> : <span className="text-xs text-slate-500">Đã thiết lập</span>}</td><td className="px-3 py-3"><div className="flex gap-2"><button onClick={() => void updateUser(user.id, { isActive: !user.isActive })} className="rounded border px-2 py-1">{user.isActive ? "Khóa" : "Kích hoạt"}</button><button onClick={() => void resetPassword(user)} className="rounded border px-2 py-1">Cấp lại mật khẩu</button></div></td></tr>)}{users.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">Không có tài khoản phù hợp.</td></tr>}</tbody></table></div>
      <footer className="flex items-center justify-between border-t px-4 py-3 text-sm text-slate-500"><span>Trang {page} / {pages} · {limit} dòng/trang</span><div className="flex gap-2"><select aria-label="Số dòng mỗi trang" value={limit} onChange={(event) => { setLimit(Number(event.target.value)); setPage(1); }} className="rounded-lg border px-2"><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select><button disabled={page <= 1} onClick={() => void load(token, page - 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Trước</button><button disabled={page >= pages} onClick={() => void load(token, page + 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Tiếp</button></div></footer>
    </section>
  </div></main>;
}

export default function AdminUsersPage() { return <RoleGate allowed={["SYSTEM_ADMIN"]}><AdminUsersPortal /></RoleGate>; }
