"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { roundVND } from "../../server/services/mathUtils";

export type CurrencyCode = "VND" | "USD";
type CurrencyContextValue = { currency: CurrencyCode; rate: number; setCurrency: (currency: CurrencyCode) => void; format: (amountVnd: number, exchangeRateOverride?: number) => string };
const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState<CurrencyCode>("VND");
  const [rate, setRate] = useState(26_100);
  useEffect(() => {
    const saved = localStorage.getItem("tdh_display_currency");
    if (saved === "USD" || saved === "VND") setCurrencyState(saved);
    const refresh = () => fetch("/api/v1/quotations/currency-rate", { headers: { Authorization: `Bearer ${sessionStorage.getItem("tdh_access_token") ?? ""}` } })
      .then((response) => response.ok ? response.json() : null)
      .then((body) => { if (Number.isFinite(body?.exchangeRateUsd) && body.exchangeRateUsd > 0) setRate(body.exchangeRateUsd); })
      .catch(() => undefined);
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("tdh-auth-changed", refresh);
    window.addEventListener("focus", refresh);
    const onRateChanged = (event: Event) => {
      const value = (event as CustomEvent<{ rate?: number }>).detail?.rate;
      if (Number.isFinite(value) && value! > 0) setRate(value!);
      else void refresh();
    };
    window.addEventListener("tdh-currency-rate-updated", onRateChanged);
    return () => { window.clearInterval(timer); window.removeEventListener("tdh-currency-rate-updated", onRateChanged); window.removeEventListener("tdh-auth-changed", refresh); window.removeEventListener("focus", refresh); };
  }, []);
  const setCurrency = (value: CurrencyCode) => { setCurrencyState(value); localStorage.setItem("tdh_display_currency", value); };
  const format = (amountVnd: number, exchangeRateOverride?: number) => currency === "USD"
    ? `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(roundVND(amountVnd) / (exchangeRateOverride && exchangeRateOverride > 0 ? exchangeRateOverride : rate))} USD`
    : `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(roundVND(amountVnd))} VNĐ`;
  const value = useMemo(() => ({ currency, rate, setCurrency, format }), [currency, rate]);
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (!context) throw new Error("useCurrency must be used inside CurrencyProvider");
  return context;
}

export function CurrencySelector() {
  const { currency, setCurrency } = useCurrency();
  return <div className="inline-flex items-center gap-2" title="Chỉ đổi cách xem số tiền trong ứng dụng, không đổi tiền tệ trên báo giá gửi khách.">
    <span className="text-xs text-slate-500">Hiển thị</span>
    <div role="group" aria-label="Đơn vị xem số tiền trong ứng dụng" className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs">
      {(["VND", "USD"] as const).map((code) => <button key={code} type="button" aria-pressed={currency === code} onClick={() => setCurrency(code)} className={`rounded-md px-3 py-1.5 font-semibold ${currency === code ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{code === "USD" ? "USD $" : "VND"}</button>)}
    </div>
  </div>;
}
