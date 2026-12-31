"use client";

import { friendlyErrorMessage } from "../lib/friendlyErrors";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { destinationForRole, parseSessionUser, readApiPayload, tokenExpiresAt } from "../lib/authSession";
import { APP_VERSION } from "../../shared/appVersion";
import { TDH_BRAND_IMAGE_URL } from "../../shared/brand";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: username.trim(), password }) });
      const payload = await readApiPayload(response);
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Đăng nhập không thành công.");
      if (typeof payload.token !== "string") throw new Error("Máy chủ trả về dữ liệu đăng nhập không hợp lệ.");
      const user = parseSessionUser(payload.user);
      const expiresAt = tokenExpiresAt(payload.token);
      if (!user || expiresAt === null || expiresAt <= Date.now()) throw new Error("Máy chủ trả về dữ liệu đăng nhập không hợp lệ.");
      const destination = destinationForRole(user);
      if (destination === "/login") throw new Error("Tài khoản chưa được cấu hình đúng vai trò.");
      sessionStorage.setItem("tdh_access_token", payload.token);
      sessionStorage.setItem("tdh_user", JSON.stringify(user));
      window.dispatchEvent(new Event("tdh-auth-changed"));
      router.replace(destination);
    } catch (cause) {
      setError(friendlyErrorMessage(cause, "Không thể kết nối dịch vụ đăng nhập."));
    } finally { setBusy(false); }
  }

  return <main className="flex min-h-[100dvh] items-center justify-center bg-slate-100 px-4 py-6 sm:py-10"><form onSubmit={(event) => void login(event)} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl shadow-slate-200/60 sm:rounded-3xl sm:p-8">
    <div className="flex items-center gap-3"><img src={TDH_BRAND_IMAGE_URL} alt="Logo Trần Đức Homes" className="h-12 w-auto max-w-[180px] shrink-0 object-contain sm:max-w-[200px]"/><div className="min-w-0"><p className="text-sm font-semibold uppercase tracking-[0.18em] text-tdh-700">Trần Đức Homes</p><p className="text-xs text-slate-500">Fast Estimation</p></div></div><h1 className="mt-5 text-2xl font-bold sm:text-3xl">Đăng nhập</h1><p className="mt-2 text-sm text-slate-500">Dùng tài khoản do Quản trị hệ thống cấp.</p>
    <label className="mt-7 block text-sm font-medium">Tên đăng nhập<input required autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
    <label className="mt-5 block text-sm font-medium">Mật khẩu<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" /></label>
    <p className="mt-3 text-xs text-slate-500">Quên mật khẩu? Liên hệ Quản trị hệ thống để được cấp mật khẩu tạm mới.</p>
    {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <button disabled={busy} className="mt-7 w-full rounded-xl bg-tdh-700 px-5 py-3.5 font-semibold text-white hover:bg-tdh-800 disabled:opacity-60">{busy ? "Đang xác thực…" : "Đăng nhập"}</button>
    <div className="mt-1 flex justify-end"><span className="text-[10px] font-medium tracking-wide text-slate-400">{APP_VERSION}</span></div>
  </form></main>;
}
