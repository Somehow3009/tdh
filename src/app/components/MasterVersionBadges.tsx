"use client";

export type MasterVersionItem = { label: string; version: string; state: "CURRENT" | "HISTORICAL" };
export type MasterVersions = { pricing: MasterVersionItem[]; technical: MasterVersionItem[] };

export default function MasterVersionBadges({ versions }: { versions?: MasterVersions }) {
  if (!versions || (!versions.pricing.length && !versions.technical.length)) return null;
  const entries = [
    ...versions.pricing.map((item) => ({ ...item, domain: "Đơn giá" })),
    ...versions.technical.map((item) => ({ ...item, domain: "Định mức" })),
  ];
  return <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Phiên bản master áp dụng">
    {entries.map((item, index) => <span key={`${item.domain}-${item.label}-${item.version}-${index}`} title={`${item.domain}: ${item.label} · ${item.state === "CURRENT" ? "đang áp dụng" : "phiên bản lịch sử"}`} className={`rounded-full border px-2 py-1 text-[10px] font-medium ${item.state === "CURRENT" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
      {item.domain} · {item.label} {item.version} · {item.state === "CURRENT" ? "Hiện hành" : "Lịch sử"}
    </span>)}
  </div>;
}
