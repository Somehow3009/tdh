"use client";

import { friendlyErrorMessage } from "../../lib/friendlyErrors";

import { FormEvent, useCallback, useEffect, useState } from "react";
import RoleGate from "../../components/RoleGate";
import { confirmAction } from "../../lib/actionFeedback";

type UserRow = { id: string; username: string; recipientEmail?: string | null; fullName: string; role: string; departmentCode: string; positionLevel: string; managerId: string | null; isActive: boolean; mustChangePassword: boolean; lastPasswordResetAt?: string | null; deletedAt?: string | null; deletedBy?: { id: string; username: string; fullName: string } | null; manager?: { id: string; username: string; fullName: string } | null };
type UserOption = Pick<UserRow, "id" | "fullName" | "username">;
type TemporaryCredential = { username: string; fullName: string; temporaryPassword: string };
type NewUserForm = { username: string; fullName: string; role: string; managerId: string };
type EditUserForm = { username: string; recipientEmail: string; fullName: string; role: string; managerId: string; reason: string };
type UserAuditEntry = { id: string; action: string; reason?: string | null; oldValuesJson?: string | null; newValuesJson: string; createdAt: string; actor: { username: string; fullName: string } };
const initialForm: NewUserForm = { username: "", fullName: "", role: "SALES_STAFF", managerId: "" };
const roleAssignments: Record<string, { departmentCode: string; positionLevel: string }> = {
  SYSTEM_ADMIN: { departmentCode: "ADMIN", positionLevel: "LEVEL_1" },
  SALES_STAFF: { departmentCode: "SALES", positionLevel: "LEVEL_3" },
  SALES_TEAM_LEAD: { departmentCode: "SALES", positionLevel: "LEVEL_2" }, SALES_DIRECTOR: { departmentCode: "SALES", positionLevel: "LEVEL_1" },
  TECH_STAFF: { departmentCode: "TECHNICAL", positionLevel: "LEVEL_3" }, TECH_MANAGER: { departmentCode: "TECHNICAL", positionLevel: "LEVEL_2" },
  PRICING_STAFF: { departmentCode: "PRICING", positionLevel: "LEVEL_3" }, PRICING_MANAGER: { departmentCode: "PRICING", positionLevel: "LEVEL_1" },
  EXECUTIVE: { departmentCode: "EXECUTIVE", positionLevel: "LEVEL_1" },
};
const roleLabels: Record<string, string> = {
  SYSTEM_ADMIN: "Quản trị hệ thống",
  SALES_STAFF: "Nhân viên kinh doanh",
  SALES_TEAM_LEAD: "Trưởng nhóm kinh doanh",
  SALES_DIRECTOR: "Giám đốc vận hành và kinh doanh",
  SALES_MANAGER: "Giám đốc vận hành và kinh doanh",
  TECH_STAFF: "Nhân viên kỹ thuật",
  TECH_MANAGER: "Quản lý kỹ thuật",
  PRICING_STAFF: "Nhân viên báo giá",
  PRICING_MANAGER: "Quản lý báo giá",
  EXECUTIVE: "Tổng Giám đốc",
};
const auditActionLabels: Record<string, string> = {
  UPDATE: "Chỉnh sửa tài khoản",
  LOCK: "Khóa tài khoản",
  ACTIVATE: "Kích hoạt tài khoản",
  RESET_PASSWORD: "Cấp lại mật khẩu",
  SOFT_DELETE: "Xóa tài khoản",
  RESTORE: "Khôi phục tài khoản",
  CHANGE_TEAM_LEAD: "Thay đổi trưởng nhóm",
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
  const [salesTeamLeads, setSalesTeamLeads] = useState<UserOption[]>([]);
  const [teamAssignments, setTeamAssignments] = useState<Record<string, string>>({});
  const [form, setForm] = useState(initialForm);
  const [department, setDepartment] = useState("");
  const [positionLevel, setPositionLevel] = useState("");
  const [activeStatus, setActiveStatus] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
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
  const [editingUser, setEditingUser] = useState<{ user: UserRow; form: EditUserForm } | null>(null);
  const [auditUser, setAuditUser] = useState<{ user: UserRow; entries: UserAuditEntry[] } | null>(null);
  const [deleteUser, setDeleteUser] = useState<{ user: UserRow; reason: string } | null>(null);
  const [restoreUser, setRestoreUser] = useState<{ user: UserRow; reason: string; managerId: string } | null>(null);

  const load = useCallback(async (jwt: string, requestedPage = 1) => {
    const query = new URLSearchParams({ page: String(requestedPage), limit: String(limit), includeDeleted: String(includeDeleted), ...(department ? { departmentCode: department } : {}), ...(positionLevel ? { positionLevel } : {}), ...(activeStatus ? { isActive: activeStatus } : {}), ...(search ? { search } : {}) });
    const headers = { Authorization: `Bearer ${jwt}` };
    const [response, leadsResponse] = await Promise.all([
      fetch(`/api/v1/admin/users?${query}`, { headers }),
      fetch("/api/v1/admin/users?role=SALES_TEAM_LEAD&isActive=true&limit=100", { headers }),
    ]);
    const [body, leadsBody] = await Promise.all([response.json(), leadsResponse.json()]);
    if (!response.ok) throw new Error(body.error ?? "Không tải được danh sách người dùng.");
    if (!leadsResponse.ok) throw new Error(leadsBody.error ?? "Không tải được danh sách Trưởng nhóm Kinh doanh.");
    const loadedUsers = body.users as UserRow[];
    setUsers(loadedUsers); setTeamAssignments(Object.fromEntries(loadedUsers.map((user) => [user.id, user.managerId ?? ""])));
    setSalesTeamLeads((leadsBody.users as UserRow[]).map(({ id, fullName, username }) => ({ id, fullName, username })));
    setPage(body.pagination.page); setPages(body.pagination.pages); setTotal(body.pagination.total);
  }, [activeStatus, department, includeDeleted, limit, positionLevel, search]);

  useEffect(() => {
    const jwt = sessionStorage.getItem("tdh_access_token") ?? ""; setToken(jwt);
    if (jwt) void load(jwt, 1).catch((cause) => setError(friendlyErrorMessage(cause, "Không tải được dữ liệu.")));
  }, [load]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setCredentials([]);
    const assignment = roleAssignments[form.role];
    try {
      const response = await fetch("/api/v1/admin/users", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: form.username, recipientEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.username) ? form.username : undefined, fullName: form.fullName, role: form.role, ...assignment, managerId: form.managerId || null }) });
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
    } catch (cause) { setError(friendlyErrorMessage(cause, "Nhập tài khoản không thành công.")); }
    finally { setBusy(false); }
  }

  async function downloadTemplate() {
    setError("");
    const response = await fetch("/api/v1/admin/users/template.xlsx", { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) { setError("Không tải được tệp mẫu."); return; }
    const url = URL.createObjectURL(await response.blob()); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "tdh-user-import-template.xlsx"; anchor.click(); URL.revokeObjectURL(url);
  }

  async function updateUser(id: string, patch: { isActive?: boolean; resetPassword?: true }) {
    setError(""); setNotice(""); setCredentials([]);
    try {
      const response = await fetch(`/api/v1/admin/users/${id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(patch) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Không cập nhật được tài khoản.");
      if (body.temporaryPassword) setCredentials([{ username: body.user.username, fullName: body.user.fullName, temporaryPassword: body.temporaryPassword }]);
      setNotice(body.temporaryPassword ? "Đã cấp mật khẩu tạm mới. Người dùng phải đặt mật khẩu riêng ở lần đăng nhập kế tiếp; các phiên cũ đã bị thu hồi." : "Đã cập nhật tài khoản.");
      await load(token, page);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không cập nhật được tài khoản.")); }
  }

  async function assignTeamLead(user: UserRow) {
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/users/${user.id}/team-lead`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ managerId: teamAssignments[user.id] || null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được Trưởng nhóm.");
      setNotice(`Đã cập nhật Trưởng nhóm cho ${user.fullName}.`);
      await load(token, page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không cập nhật được trưởng nhóm."));
    }
  }

  async function resetPassword(user: UserRow) {
    if (!await confirmAction(`Cấp mật khẩu tạm mới cho ${user.fullName}? Các phiên hiện tại sẽ bị vô hiệu hóa. Người dùng cần đăng nhập lại bằng mật khẩu tạm và đặt mật khẩu riêng.`, {
      title: "Cấp lại mật khẩu", confirmLabel: "Cấp mật khẩu", danger: true,
    })) return;
    await updateUser(user.id, { resetPassword: true });
  }

  function openEditUser(user: UserRow) {
    setEditingUser({
      user,
      form: {
        username: user.username,
        recipientEmail: user.recipientEmail ?? (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.username) ? user.username : ""),
        fullName: user.fullName,
        role: user.role,
        managerId: user.managerId ?? "",
        reason: "",
      },
    });
  }

  async function saveUserEdit() {
    if (!editingUser) return;
    const assignment = roleAssignments[editingUser.form.role];
    if (!assignment) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/users/${editingUser.user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          username: editingUser.form.username,
          recipientEmail: editingUser.form.recipientEmail || undefined,
          fullName: editingUser.form.fullName,
          role: editingUser.form.role,
          departmentCode: assignment.departmentCode,
          positionLevel: assignment.positionLevel,
          managerId: editingUser.form.managerId || null,
          reason: editingUser.form.reason,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không cập nhật được tài khoản.");
      setEditingUser(null);
      setNotice(`Đã cập nhật tài khoản ${editingUser.user.fullName}.`);
      await load(token, page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không cập nhật được tài khoản."));
    } finally {
      setBusy(false);
    }
  }

  async function openAudit(user: UserRow) {
    setError("");
    try {
      const response = await fetch(`/api/v1/admin/users/${user.id}/audit`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không tải được lịch sử tài khoản.");
      setAuditUser({ user, entries: body.entries as UserAuditEntry[] });
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không tải được lịch sử tài khoản."));
    }
  }

  async function softDeleteUser() {
    if (!deleteUser) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/users/${deleteUser.user.id}/soft-delete`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: deleteUser.reason }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không xóa được tài khoản.");
      setDeleteUser(null);
      setNotice(`Đã xóa tài khoản ${deleteUser.user.fullName}.`);
      await load(token, page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không xóa được tài khoản."));
    } finally {
      setBusy(false);
    }
  }

  async function restoreSoftDeletedUser() {
    if (!restoreUser) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/users/${restoreUser.user.id}/restore`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          reason: restoreUser.reason,
          ...(restoreUser.user.role === "SALES_STAFF" ? { managerId: restoreUser.managerId } : {}),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Không khôi phục được tài khoản.");
      setRestoreUser(null);
      setNotice(`Đã khôi phục tài khoản ${restoreUser.user.fullName} ở trạng thái khóa để quản trị viên kích hoạt lại.`);
      await load(token, page);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không khôi phục được tài khoản."));
    } finally {
      setBusy(false);
    }
  }

  async function exportUsers() {
    setError("");
    try {
      const response = await fetch("/api/v1/admin/users/export.csv", { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("Không xuất được danh sách tài khoản.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "tdh-users.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không xuất được danh sách tài khoản."));
    }
  }

  const closeCredentials = () => { setCredentials([]); setNotice("Mật khẩu tạm đã ẩn. Nếu chưa lưu, hãy dùng chức năng Cấp lại mật khẩu để tạo mã mới."); };

  return <main className="admin-users-page board-ui-dashboard w-full"><div className="w-full">
    <style>{`
      .admin-users-page section.overflow-hidden table th:nth-child(3),
      .admin-users-page section.overflow-hidden table td:nth-child(3) { display: none; }
    `}</style>
    <header className="mb-5 flex min-h-[72px] flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Quản trị</p><h1 className="mt-1 text-xl font-semibold text-slate-900">Tài khoản</h1></div><div className="flex items-center gap-2"><button onClick={() => void exportUsers()} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700">Xuất</button><button onClick={() => { setShowCreate((value) => !value); setError(""); }} className="h-9 rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white">{showCreate ? "Đóng" : "Thêm"}</button></div></header>
    {error && <p role="alert" className="mb-4 whitespace-pre-line rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">{notice}</p>}

    {credentials.length > 0 && <section aria-label="Mật khẩu tạm mới" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-amber-950">Mật khẩu tạm · chỉ xem lần này</h2><p className="mt-1 text-xs text-amber-900">Chuyển cho đúng người dùng qua kênh riêng. Lần đăng nhập kế tiếp, họ đặt mật khẩu riêng mà không cần nhập lại mật khẩu tạm.</p></div><div className="flex gap-2"><button onClick={() => downloadCredentials(credentials)} className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm font-medium">Tải danh sách an toàn</button><button onClick={closeCredentials} className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm">Ẩn</button></div></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="text-xs text-amber-900"><th className="py-2">Tên đăng nhập</th><th>Họ tên</th><th>Mật khẩu tạm</th></tr></thead><tbody>{credentials.map((item) => <tr key={item.username} className="border-t border-amber-200"><td className="py-2 font-mono">{item.username}</td><td>{item.fullName}</td><td><code className="select-all rounded bg-white px-2 py-1 font-mono">{item.temporaryPassword}</code></td></tr>)}</tbody></table></div></section>}

    <div className="mb-5 grid gap-4 lg:grid-cols-2">
      <section className="rounded-2xl border bg-white p-4 shadow-sm"><h2 className="font-semibold">Nhập danh sách từ Excel</h2><p className="mt-1 text-xs text-slate-500">Tệp .xlsx · tối đa 500 dòng · tệp phải hợp lệ toàn bộ trước khi tạo tài khoản.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => void downloadTemplate()} className="rounded-lg border px-3 py-2 text-sm">Tải tệp mẫu</button><form onSubmit={(event) => void importUsers(event)} className="flex flex-1 flex-wrap gap-2"><input id="user-import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => setImportFile(event.target.files?.[0] ?? null)} className="min-w-48 flex-1 rounded-lg border p-2 text-sm"/><button disabled={!importFile || busy} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Đang xử lý…" : "Import tài khoản"}</button></form></div></section>
      {showCreate && <form onSubmit={(event) => void createUser(event)} className="grid gap-3 rounded-2xl border bg-white p-4 shadow-sm sm:grid-cols-2"><h2 className="font-semibold sm:col-span-2">Tạo tài khoản thủ công</h2>            <input required minLength={3} maxLength={100} placeholder="Tên đăng nhập hoặc email" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.toLowerCase() })} className="rounded-lg border p-2.5"/><input required minLength={2} maxLength={120} placeholder="Họ và tên" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} className="rounded-lg border p-2.5"/><select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value, managerId: "" })} className="rounded-lg border p-2.5">{Object.keys(roleAssignments).map((role) => <option key={role}>{role}</option>)}</select><div className="flex items-center rounded-lg bg-slate-50 px-3 text-sm text-slate-600">{roleAssignments[form.role].departmentCode} · {roleAssignments[form.role].positionLevel}</div>{form.role === "SALES_STAFF" ? <select required value={form.managerId} onChange={(event) => setForm({ ...form, managerId: event.target.value })} className="rounded-lg border p-2.5 sm:col-span-2"><option value="">Chọn Trưởng nhóm Kinh doanh</option>{salesTeamLeads.map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.username}</option>)}</select> : <select value={form.managerId} onChange={(event) => setForm({ ...form, managerId: event.target.value })} className="rounded-lg border p-2.5 sm:col-span-2"><option value="">Không gán quản lý</option>{users.filter((user) => user.positionLevel === "MANAGER" && user.isActive && user.departmentCode === roleAssignments[form.role].departmentCode).map((user) => <option key={user.id} value={user.id}>{user.fullName} · {user.role}</option>)}</select>}<p className="text-xs text-slate-500 sm:col-span-2">Tạo Trưởng nhóm trước, sau đó gán nhân viên SALES_STAFF vào Trưởng nhóm. Hệ thống tự sinh mật khẩu tạm; người dùng đặt mật khẩu riêng ở lần đăng nhập đầu.</p><button disabled={busy} className="rounded-lg bg-tdh-700 p-2.5 font-semibold text-white disabled:opacity-50 sm:col-span-2">{busy ? "Đang tạo…" : "Tạo tài khoản & sinh mật khẩu"}</button></form>}
    </div>

    <section className="overflow-hidden rounded-2xl border bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><h2 className="font-semibold">Danh sách tài khoản <span className="font-normal text-slate-500">({total})</span></h2><div className="flex flex-wrap gap-2"><input aria-label="Tìm người dùng" placeholder="Tìm tên đăng nhập / họ tên" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className="w-full rounded-lg border px-3 py-2 text-sm sm:w-auto"/><select id="department-filter" aria-label="Phòng ban" value={department} onChange={(event) => { setDepartment(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"><option value="">Tất cả phòng ban</option>{["ADMIN", "SALES", "TECHNICAL", "PRICING", "EXECUTIVE"].map((value) => <option key={value}>{value}</option>)}</select><select aria-label="Cấp bậc" value={positionLevel} onChange={(event) => { setPositionLevel(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"><option value="">Tất cả cấp bậc</option><option value="MANAGER">Quản lý</option><option value="STAFF">Nhân viên</option></select><select aria-label="Trạng thái tài khoản" value={activeStatus} onChange={(event) => { setActiveStatus(event.target.value); setPage(1); }} className="rounded-lg border px-3 py-2 text-sm"><option value="">Mọi trạng thái</option><option value="true">Đang hoạt động</option><option value="false">Đã khóa</option></select><label className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><input type="checkbox" checked={includeDeleted} onChange={(event) => { setIncludeDeleted(event.target.checked); setPage(1); }}/>Hiển thị tài khoản đã xóa</label></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="sticky top-0 bg-slate-100 text-xs uppercase text-slate-600"><tr>{["Tên đăng nhập", "Họ tên", "Vai trò", "Phòng ban", "Quản lý / Nhóm", "Trạng thái", "Mật khẩu", "Thao tác"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead><tbody>{users.map((user) => <tr key={user.id} className="border-t"><td className="px-3 py-3 font-mono">{user.username}</td><td className="px-3 py-3">{user.fullName}</td><td className="px-3 py-3">{roleLabels[user.role] ?? user.role}</td><td className="px-3 py-3">{user.departmentCode} · {user.positionLevel}</td><td className="px-3 py-3">{user.role === "SALES_STAFF" && !user.deletedAt ? <div className="flex min-w-64 gap-2"><select aria-label={`Trưởng nhóm của ${user.fullName}`} value={teamAssignments[user.id] ?? ""} onChange={(event) => setTeamAssignments((current) => ({ ...current, [user.id]: event.target.value }))} className="min-w-0 flex-1 rounded border px-2 py-1"><option value="">Chọn Trưởng nhóm</option>{salesTeamLeads.map((lead) => <option key={lead.id} value={lead.id}>{lead.fullName}</option>)}</select><button onClick={() => void assignTeamLead(user)} disabled={!(teamAssignments[user.id] ?? "") || (teamAssignments[user.id] ?? "") === (user.managerId ?? "")} className="rounded border px-2 py-1 disabled:opacity-40">Lưu</button></div> : user.deletedAt ? "Đã xóa" : user.manager?.fullName ?? "—"}</td><td className="px-3 py-3">{user.deletedAt ? <span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700">Đã xóa</span> : <span className={`rounded-full px-2 py-1 text-xs ${user.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{user.isActive ? "Hoạt động" : "Đã khóa"}</span>}</td><td className="px-3 py-3">{user.mustChangePassword ? <span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">Chờ đổi mật khẩu</span> : <span className="text-xs text-slate-500">Đã thiết lập</span>}</td><td className="px-3 py-3"><div className="flex flex-wrap gap-2"><button onClick={() => openEditUser(user)} disabled={Boolean(user.deletedAt)} className="rounded border px-2 py-1 disabled:opacity-40">Sửa</button><button onClick={() => void openAudit(user)} className="rounded border px-2 py-1">Lịch sử</button>{user.deletedAt ? <button onClick={() => setRestoreUser({ user, reason: "", managerId: "" })} className="rounded border border-emerald-300 px-2 py-1 text-emerald-700">Khôi phục</button> : <><button onClick={() => void updateUser(user.id, { isActive: !user.isActive })} className="rounded border px-2 py-1">{user.isActive ? "Khóa" : "Kích hoạt"}</button><button onClick={() => void resetPassword(user)} className="rounded border px-2 py-1">Cấp lại mật khẩu</button>{!user.isActive && <button onClick={() => setDeleteUser({ user, reason: "" })} className="rounded border border-rose-300 px-2 py-1 text-rose-700">xóa</button>}</>}</div></td></tr>)}{users.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">Không có tài khoản phù hợp.</td></tr>}</tbody></table></div>
      <footer className="flex items-center justify-between border-t px-4 py-3 text-sm text-slate-500"><span>Trang {page} / {pages} · {limit} dòng/trang</span><div className="flex gap-2"><select aria-label="Số dòng mỗi trang" value={limit} onChange={(event) => { setLimit(Number(event.target.value)); setPage(1); }} className="rounded-lg border px-2"><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select><button disabled={page <= 1} onClick={() => void load(token, page - 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Trước</button><button disabled={page >= pages} onClick={() => void load(token, page + 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Tiếp</button></div></footer>
    </section>
    {editingUser && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditingUser(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="edit-user-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h2 id="edit-user-title" className="text-lg font-bold">Chỉnh sửa tài khoản</h2>
        <p className="mt-1 text-sm text-slate-500">{editingUser.user.username}</p>
        <div className="mt-4 grid gap-3">
          <label className="text-sm font-medium">Tên đăng nhập / email
            <input value={editingUser.form.username} onChange={(event) => setEditingUser((current) => current ? { ...current, form: { ...current.form, username: event.target.value.toLowerCase() } } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>
          </label>
          <label className="text-sm font-medium">Email người dùng
            <input type="email" value={editingUser.form.recipientEmail} onChange={(event) => setEditingUser((current) => current ? { ...current, form: { ...current.form, recipientEmail: event.target.value.toLowerCase() } } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>
          </label>
          <label className="text-sm font-medium">Họ tên
            <input value={editingUser.form.fullName} onChange={(event) => setEditingUser((current) => current ? { ...current, form: { ...current.form, fullName: event.target.value } } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>
          </label>
          <label className="text-sm font-medium">Vai trò
            <select value={editingUser.form.role} onChange={(event) => setEditingUser((current) => current ? { ...current, form: { ...current.form, role: event.target.value, managerId: "" } } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5">
              {Object.entries(roleLabels).filter(([role]) => role !== "SALES_MANAGER").map(([role, label]) => <option key={role} value={role}>{label}</option>)}
            </select>
          </label>
          {editingUser.form.role === "SALES_STAFF" && <label className="text-sm font-medium">Trưởng nhóm
            <select value={editingUser.form.managerId} onChange={(event) => setEditingUser((current) => current ? { ...current, form: { ...current.form, managerId: event.target.value } } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5">
              <option value="">Chọn trưởng nhóm kinh doanh</option>
              {salesTeamLeads.map((lead) => <option key={lead.id} value={lead.id}>{lead.fullName} · {lead.username}</option>)}
            </select>
          </label>}
          <label className="text-sm font-medium">Lý do chỉnh sửa
            <textarea required rows={3} value={editingUser.form.reason} onChange={(event) => setEditingUser((current) => current ? { ...current, form: { ...current.form, reason: event.target.value } } : current)} placeholder="Nhập lý do để lưu vào lịch sử" className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>
          </label>
        </div>
        <footer className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setEditingUser(null)} className="rounded-lg border px-4 py-2.5 text-sm">Hủy</button>
          <button type="button" disabled={busy || editingUser.form.fullName.trim().length < 2 || editingUser.form.reason.trim().length < 3 || (editingUser.form.role === "SALES_STAFF" && !editingUser.form.managerId)} onClick={() => void saveUserEdit()} className="rounded-lg bg-tdh-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Lưu thay đổi</button>
        </footer>
      </section>
    </div>}
    {deleteUser && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteUser(null); }}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="delete-user-title" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h2 id="delete-user-title" className="text-lg font-bold text-rose-800">xóa tài khoản</h2>
        <p className="mt-2 text-sm text-slate-600">Tài khoản <strong>{deleteUser.user.fullName}</strong> sẽ bị ẩn khỏi danh sách mặc định và không thể đăng nhập. Không xóa báo giá hoặc lịch sử liên quan.</p>
        <label className="mt-4 block text-sm font-medium">Lý do xóa
          <textarea rows={3} value={deleteUser.reason} onChange={(event) => setDeleteUser((current) => current ? { ...current, reason: event.target.value } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>
        </label>
        <footer className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setDeleteUser(null)} className="rounded-lg border px-4 py-2.5 text-sm">Hủy</button><button type="button" disabled={busy || deleteUser.reason.trim().length < 3} onClick={() => void softDeleteUser()} className="rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">xóa</button></footer>
      </section>
    </div>}
    {restoreUser && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRestoreUser(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="restore-user-title" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h2 id="restore-user-title" className="text-lg font-bold">Khôi phục tài khoản</h2>
        <p className="mt-2 text-sm text-slate-600">{restoreUser.user.fullName} · {roleLabels[restoreUser.user.role] ?? restoreUser.user.role}</p>
        {restoreUser.user.role === "SALES_STAFF" && <label className="mt-4 block text-sm font-medium">Trưởng nhóm Kinh doanh
          <select value={restoreUser.managerId} onChange={(event) => setRestoreUser((current) => current ? { ...current, managerId: event.target.value } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"><option value="">Chọn Trưởng nhóm</option>{salesTeamLeads.map((lead) => <option key={lead.id} value={lead.id}>{lead.fullName} · {lead.username}</option>)}</select>
        </label>}
        <label className="mt-4 block text-sm font-medium">Lý do khôi phục
          <textarea rows={3} value={restoreUser.reason} onChange={(event) => setRestoreUser((current) => current ? { ...current, reason: event.target.value } : current)} className="mt-1.5 w-full rounded-lg border px-3 py-2.5"/>
        </label>
        <footer className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setRestoreUser(null)} className="rounded-lg border px-4 py-2.5 text-sm">Hủy</button><button type="button" disabled={busy || restoreUser.reason.trim().length < 3 || (restoreUser.user.role === "SALES_STAFF" && !restoreUser.managerId)} onClick={() => void restoreSoftDeletedUser()} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Khôi phục ở trạng thái khóa</button></footer>
      </section>
    </div>}
    {auditUser && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuditUser(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="audit-user-title" className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="app-modal-header"><div><p className="text-xs font-semibold text-tdh-700">Lịch sử tài khoản</p><h2 id="audit-user-title" className="mt-1 text-lg font-bold">{auditUser.user.fullName}</h2></div><button type="button" onClick={() => setAuditUser(null)} className="rounded-lg border px-3 py-2 text-sm">Đóng</button></header>
        <div className="overflow-y-auto p-5"><ol className="space-y-3">{auditUser.entries.map((entry) => <li key={entry.id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><p className="font-semibold text-slate-800">{auditActionLabels[entry.action] ?? entry.action}</p><time className="text-xs text-slate-500">{new Date(entry.createdAt).toLocaleString("vi-VN")}</time></div><p className="mt-1 text-xs text-slate-500">{entry.actor.fullName} · {entry.actor.username}</p>{entry.reason && <p className="mt-2 text-sm text-slate-700">Lý do: {entry.reason}</p>}</li>)}</ol>{auditUser.entries.length === 0 && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Chưa có lịch sử thay đổi.</p>}</div>
      </section>
    </div>}
  </div></main>;
}

export default function AdminUsersPage() { return <RoleGate allowed={["SYSTEM_ADMIN"]}><AdminUsersPortal /></RoleGate>; }
