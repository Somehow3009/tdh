"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { clearLocalSession, destinationForRole, inspectSession } from "./lib/authSession";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const session = inspectSession();
    if (session.status !== "valid") {
      clearLocalSession();
      router.replace(session.status === "expired" ? "/login?reason=expired" : "/login");
      return;
    }

    const destination = destinationForRole(session.user);
    if (destination === "/login") {
      clearLocalSession();
      router.replace("/login");
      return;
    }

    router.replace(destination);
  }, [router]);

  return (
    <main aria-busy="true" className="grid min-h-screen place-items-center bg-slate-50 px-4">
      <div role="status" aria-live="polite" className="flex items-center gap-3 text-sm font-medium text-slate-700">
        <svg aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin text-tdh-700" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z"/>
        </svg>
        <span>Đang kiểm tra phiên đăng nhập…</span>
      </div>
    </main>
  );
}
