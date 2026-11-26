"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { clearLocalSession, destinationForRole, readSessionUser, tokenExpiresAt } from "./lib/authSession";

export default function HomePage() {
  const router = useRouter();
  useEffect(() => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    const user = readSessionUser();
    const expiresAt = tokenExpiresAt(token);
    if (!token || !user || (expiresAt !== null && expiresAt <= Date.now())) {
      clearLocalSession();
      router.replace("/login");
      return;
    }
    router.replace(destinationForRole(user));
  }, [router]);

  return <main className="grid min-h-screen place-items-center bg-slate-50"><div className="text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-blue-700 font-bold text-white">TD</div><p className="mt-4 text-sm font-medium text-slate-700">Đang mở không gian làm việc…</p></div></main>;
}
