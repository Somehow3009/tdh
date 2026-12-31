"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clearLocalSession, destinationForRole, inspectSession, parseSessionUser, readApiPayload, type AppSessionUser } from "../lib/authSession";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [user, setUser] = useState<AppSessionUser | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const session = inspectSession();
    if (session.status !== "valid") {
      clearLocalSession();
      router.replace(session.status === "expired" ? "/login?reason=expired" : "/login");
      return;
    }
    setToken(session.token);
    setUser(session.user);
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (!user?.mustChangePassword && !currentPassword) { setError("Vui lòng nhập mật khẩu hiện tại."); return; }
    if (newPassword !== confirmation) { setError("Mật khẩu xác nhận không khớp."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/v1/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ ...(user?.mustChangePassword ? {} : { currentPassword }), newPassword }) });
      const body = await readApiPayload(response);
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Không đổi được mật khẩu.");
      const updatedUser = parseSessionUser(body.user);
      if (!updatedUser || typeof body.token !== "string") throw new Error("Máy chủ chưa xác nhận thay đổi mật khẩu.");
      const destination = destinationForRole(updatedUser);
      if (destination === "/login") throw new Error("Tài khoản chưa được cấu hình đúng vai trò.");
      sessionStorage.setItem("tdh_access_token", body.token);
      sessionStorage.setItem("tdh_user", JSON.stringify(updatedUser));
      window.dispatchEvent(new Event("tdh-auth-changed"));
      router.replace(destination);
    } catch (cause) { setError(friendlyErrorMessage(cause, "Không đổi được mật khẩu.")); }
    finally { setBusy(false); }
  }

  function logout() { clearLocalSession(); router.replace("/login?reason=logout"); }

  return <main className="flex min-h-[100dvh] items-center justify-center bg-slate-100 px-4 py-6 sm:py-10"><form onSubmit={(event) => void submit(event)} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-3xl sm:p-8">
    <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-widest text-tdh-700">Bảo mật tài khoản</p><h1 className="mt-2 text-2xl font-bold">Đặt mật khẩu mới</h1></div><button type="button" onClick={logout} className="rounded-lg border px-3 py-2 text-xs font-semibold text-slate-700">Đăng xuất</button></div>
    <p className="mt-2 text-sm text-slate-600">{user?.mustChangePassword ? "Hãy tạo mật khẩu riêng để tiếp tục. Bạn không cần nhập lại mật khẩu tạm." : "Nhập mật khẩu hiện tại và mật khẩu mới của bạn."}</p>
    {!user?.mustChangePassword && <label className="mt-6 block text-sm font-medium">Mật khẩu hiện tại<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-2 w-full rounded-xl border px-3 py-3" /></label>}
    <label className="mt-4 block text-sm font-medium">Mật khẩu mới<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-2 w-full rounded-xl border px-3 py-3" /></label>
    <label className="mt-4 block text-sm font-medium">Nhập lại mật khẩu mới<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-2 w-full rounded-xl border px-3 py-3" /></label>
    <p className="mt-2 text-xs text-slate-500">Tối thiểu 12 ký tự. Nếu quên, liên hệ Admin để được cấp mật khẩu tạm mới.</p>
    {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <button disabled={busy || !user} className="mt-6 w-full rounded-xl bg-tdh-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Đang cập nhật…" : "Lưu mật khẩu mới"}</button>
  </form></main>;
}
