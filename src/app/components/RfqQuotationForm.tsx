"use client";

import { useEffect, useMemo, useState } from "react";
import { salesCatalogMock2026 } from "../../mocks/salesCatalogMock";

type RfqQuotationFormProps = {
  open: boolean;
  onClose: () => void;
};

type ApprovalPreview = {
  tone: "green" | "yellow" | "red";
  label: string;
};

type RfqNotification = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
};

const surfaceOptions = ["Mặc định", "Cào cước", "Bắn cát", "Cán vân", "Cưa mặt"];

const surfaceOperationCodes: Record<string, string> = {
  "Cào cước": "WIRE_BRUSH",
  "Bắn cát": "SAND_BLAST",
  "Cán vân": "EMBOSSED",
  "Cưa mặt": "SAWCUT",
};

type SalesCatalogItem = {
  salesSku: string;
  productName: string;
  category: string;
  supportedUnitsJson: string;
};

const unitLabels: Record<string, string> = {
  m2: "m²",
  m3: "m³",
  m_dai: "m dài",
  thanh: "thanh",
};

function parseSupportedUnits(item: { supportedUnitsJson: string }): string[] {
  try {
    const units = JSON.parse(item.supportedUnitsJson) as unknown;
    return Array.isArray(units) ? units.filter((unit): unit is string => typeof unit === "string") : [];
  } catch {
    return [];
  }
}

function formatVnd(value: number): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Number.isFinite(value) ? value : 0);
}

function approvalPreview(wantedPrice: number, baselinePrice: number, defaultSalesPrice: number): ApprovalPreview {
  if (wantedPrice >= defaultSalesPrice) {
    return { tone: "green", label: "Tự động duyệt (Sales xuất ngay)" };
  }
  if (wantedPrice >= baselinePrice) {
    return { tone: "yellow", label: "Yêu cầu chị Dung (GĐ Kinh doanh & Vận hành) phê duyệt" };
  }
  return { tone: "red", label: "Yêu cầu Anh Hiếu (TGĐ) / Chủ tịch phê duyệt" };
}

export default function RfqQuotationForm({ open, onClose }: RfqQuotationFormProps) {
  const [catalogItems, setCatalogItems] = useState<SalesCatalogItem[]>([]);
  const [selectedSku, setSelectedSku] = useState(salesCatalogMock2026[0]?.salesSku ?? "");
  const selectedProduct = useMemo(
    () => catalogItems.find((item) => item.salesSku === selectedSku)
      ?? salesCatalogMock2026.find((item) => item.salesSku === selectedSku)
      ?? catalogItems[0]
      ?? salesCatalogMock2026[0],
    [catalogItems, selectedSku],
  );
  const supportedUnits = useMemo(() => selectedProduct ? parseSupportedUnits(selectedProduct) : [], [selectedProduct]);
  const mockProduct = useMemo(
    () => salesCatalogMock2026.find((item) => item.salesSku === selectedSku) ?? salesCatalogMock2026[0],
    [selectedSku],
  );
  const [unit, setUnit] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [lengthMm, setLengthMm] = useState(String(mockProduct.defaultLengthMm));
  const [widthMm, setWidthMm] = useState(String(mockProduct.defaultWidthMm));
  const [thicknessMm, setThicknessMm] = useState(String(mockProduct.defaultThicknessMm));
  const [surfaceOption, setSurfaceOption] = useState(surfaceOptions[0]);
  const [wantedPrice, setWantedPrice] = useState(String(mockProduct.baselinePriceVndPerSqm * 1.05));
  const [discountPercent, setDiscountPercent] = useState("0");
  const [isManualCostingRequired, setIsManualCostingRequired] = useState(false);
  const [notificationDrawerOpen, setNotificationDrawerOpen] = useState(false);
  const [submittedManualRequest, setSubmittedManualRequest] = useState(false);
  const [notifications, setNotifications] = useState<RfqNotification[]>([
    {
      id: "seed-1",
      title: "Báo giá chờ phê duyệt",
      message: "RFQ demo đã được gửi tới chị Dung.",
      createdAt: "27/12/2026 09:30",
    },
    {
      id: "seed-2",
      title: "Báo giá tự động duyệt",
      message: "RFQ demo đã được Sales xuất.",
      createdAt: "27/12/2026 08:45",
    },
  ]);
  const [costPreviewOpen, setCostPreviewOpen] = useState(false);
  const [calculationPreview, setCalculationPreview] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    void fetch("/api/products/sales-catalog", { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("Không tải được Sales catalog")))
      .then((body) => {
        if (Array.isArray(body.products)) setCatalogItems(body.products);
      })
      .catch(() => setCatalogItems([]));
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [open, onClose]);

  useEffect(() => {
    if (!selectedProduct) return;
    const units = parseSupportedUnits(selectedProduct);
    setUnit(units[0] ?? "");
    setLengthMm(String(mockProduct.defaultLengthMm));
    setWidthMm(String(mockProduct.defaultWidthMm));
    setThicknessMm(String(mockProduct.defaultThicknessMm));
    setWantedPrice(String(mockProduct.baselinePriceVndPerSqm * 1.05));
    setDiscountPercent("0");
  }, [selectedSku, selectedProduct, mockProduct]);

  if (!open || !selectedProduct) return null;

  const baselinePrice = mockProduct.baselinePriceVndPerSqm;
  const defaultSalesPrice = baselinePrice * 1.05;
  const numericWantedPrice = Number(wantedPrice) || 0;
  const preview = approvalPreview(numericWantedPrice, baselinePrice, defaultSalesPrice);

  const updateWantedPrice = (value: string) => {
    setWantedPrice(value);
    const numericValue = Number(value);
    setDiscountPercent(Number.isFinite(numericValue) && defaultSalesPrice > 0
      ? String(((defaultSalesPrice - numericValue) / defaultSalesPrice * 100).toFixed(2))
      : "");
  };

  const updateDiscountPercent = (value: string) => {
    setDiscountPercent(value);
    const numericDiscount = Number(value);
    if (Number.isFinite(numericDiscount)) {
      setWantedPrice(String(defaultSalesPrice * (1 - numericDiscount / 100)));
    }
  };

  const submitForReview = async () => {
    const token = sessionStorage.getItem("tdh_access_token") ?? "";
    await fetch("/api/rfq/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({
        salesSku: selectedSku,
        unit,
        quantity: Number(quantity),
        widthMm: Number(widthMm),
        lengthMm: Number(lengthMm),
        thicknessMm: Number(thicknessMm),
        surfaceFinishCode: surfaceOption === "Mặc định" ? null : surfaceOperationCodes[surfaceOption],
        wantedPriceVndPerSqm: Number(wantedPrice),
        customerName: "Khách hàng form RFQ",
      }),
    }).catch(() => undefined);
    setSubmittedManualRequest(true);
    setNotifications((current) => [
      {
        id: `rfq-${Date.now()}`,
        title: isManualCostingRequired ? "Yêu cầu bóc tách đã chuyển" : "Báo giá đã gửi",
        message: isManualCostingRequired
          ? `${selectedSku} · ${surfaceOption}: đã chuyển yêu cầu bóc tách tới Phòng Báo Giá.`
          : `${selectedSku} đã được gửi để xử lý.`,
        createdAt: new Intl.DateTimeFormat("vi-VN", {
          dateStyle: "short",
          timeStyle: "short",
        }).format(new Date()),
      },
      ...current,
    ]);
  };

  const approvalToneClasses = preview.tone === "green"
    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
    : preview.tone === "yellow"
      ? "border-amber-300 bg-amber-50 text-amber-950"
      : "border-rose-300 bg-rose-50 text-rose-950";

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-slate-950/45" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="rfq-quotation-form-title" className="relative flex h-full w-full max-w-5xl flex-col bg-slate-50 shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-tdh-700">Form báo giá</p>
            <h2 id="rfq-quotation-form-title" className="text-xl font-bold text-slate-900">RFQ Quotation</h2>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setNotificationDrawerOpen(true)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700">
              Thông báo ({notifications.length})
            </button>
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700">Đóng</button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          <div className="grid gap-5 xl:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-bold text-slate-900">Sản phẩm & quy cách</h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">
                  SKU Sales
                  <select value={selectedSku} onChange={(event) => setSelectedSku(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5">
                    {(catalogItems.length ? catalogItems : salesCatalogMock2026).map((item) => <option key={item.salesSku} value={item.salesSku}>{item.salesSku} — {item.productName}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Đơn vị tính
                  <select value={unit} onChange={(event) => setUnit(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5">
                    {supportedUnits.map((supportedUnit) => <option key={supportedUnit} value={supportedUnit}>{unitLabels[supportedUnit] ?? supportedUnit}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Số lượng
                  <input type="number" min="0" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Tùy chọn bề mặt
                  <select value={surfaceOption} onChange={(event) => setSurfaceOption(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5">
                    {surfaceOptions.map((option) => <option key={option}>{option}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Chiều dài (mm)
                  <input type="number" min="0" value={lengthMm} onChange={(event) => setLengthMm(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Chiều rộng (mm)
                  <input type="number" min="0" value={widthMm} onChange={(event) => setWidthMm(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
                  Độ dày (mm)
                  <input type="number" min="0" value={thicknessMm} onChange={(event) => setThicknessMm(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
              </div>

              <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="text-sm font-bold text-slate-800">Test định mức tự động</p>
                  <p className="text-xs text-slate-500">isManualCostingRequired = {isManualCostingRequired ? "true" : "false"}</p>
                </div>
                <button type="button" onClick={() => setIsManualCostingRequired((current) => !current)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${isManualCostingRequired ? "bg-amber-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>
                  {isManualCostingRequired ? "Đang bật thủ công" : "Bật test thủ công"}
                </button>
              </div>

              {isManualCostingRequired && (
                <div role="alert" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                  Mã sản phẩm / Tùy chọn này chưa có định mức tự động. Khi bấm gửi, hệ thống sẽ tự động chuyển Yêu cầu bóc tách tới Phòng Báo Giá.
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-bold text-slate-900">Giá & cấp phê duyệt</h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Giá cơ sở phần mềm</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{formatVnd(baselinePrice)} đ/m²</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Giá báo Sales mặc định</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{formatVnd(defaultSalesPrice)} đ/m²</p>
                  <p className="mt-1 text-xs text-slate-600">(Đã bao gồm +5% lợi nhuận tiêu chuẩn Sales)</p>
                </div>
                <label className="text-sm font-semibold text-slate-700">
                  Giá Sales muốn báo (đ/m²)
                  <span className="mt-1 block text-xs font-normal text-slate-500">(Đã bao gồm +5% lợi nhuận tiêu chuẩn Sales)</span>
                  <input type="number" min="0" step="1000" value={wantedPrice} onChange={(event) => updateWantedPrice(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  % Chiết khấu so với giá mặc định
                  <input type="number" step="0.01" value={discountPercent} onChange={(event) => updateDiscountPercent(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
                </label>
              </div>

              <div className={`mt-5 rounded-xl border p-4 ${approvalToneClasses}`} role="status">
                <p className="text-xs font-bold uppercase tracking-wide">Approval matrix preview</p>
                <p className="mt-1 font-bold">{preview.label}</p>
              </div>

              {submittedManualRequest && (
                <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                  Yêu cầu đã được ghi nhận. {isManualCostingRequired ? "Yêu cầu bóc tách đã được chuyển tới Phòng Báo Giá." : "Báo giá đã được chuyển tiếp để xử lý."}
                </div>
              )}

              <button type="button" onClick={submitForReview} className="mt-5 w-full rounded-xl bg-tdh-700 px-4 py-3 text-sm font-bold text-white hover:bg-tdh-800">
                Gửi báo giá / yêu cầu
              </button>
              <button type="button" onClick={async () => {
                const token = sessionStorage.getItem("tdh_access_token") ?? "";
                const response = await fetch("/api/rfq/calculate", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                  body: JSON.stringify({
                    salesSku: selectedSku,
                    unit,
                    quantity: Number(quantity),
                    widthMm: Number(widthMm),
                    lengthMm: Number(lengthMm),
                    thicknessMm: Number(thicknessMm),
                    surfaceFinishCode: surfaceOption === "Mặc định" ? null : surfaceOperationCodes[surfaceOption],
                  }),
                });
                if (response.ok) setCalculationPreview(await response.json());
                setCostPreviewOpen(true);
              }} className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold text-slate-700">
                Xem phân rã chi phí
              </button>
            </section>
          </div>
        </div>

        {costPreviewOpen && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-slate-950/35 p-4" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCostPreviewOpen(false);
          }}>
            <section role="dialog" aria-modal="true" aria-label="Cost breakdown preview" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-lg font-bold">Cost Breakdown Preview</h3>
                <button type="button" onClick={() => setCostPreviewOpen(false)} className="rounded-lg border px-3 py-2 text-sm">Đóng</button>
              </div>
              {calculationPreview ? (
                <div className="mt-4 space-y-2 text-sm">
                  {Array.isArray(calculationPreview.costBreakdown) && calculationPreview.costBreakdown.map((component, index) => (
                    <div key={index} className="flex justify-between gap-3 border-b pb-2">
                      <span>{String((component as { componentName?: string }).componentName ?? "")}</span>
                      <strong>{new Intl.NumberFormat("vi-VN").format(Number((component as { totalCostVnd?: number }).totalCostVnd ?? 0))} đ</strong>
                    </div>
                  ))}
                  <p className="flex justify-between gap-3"><span>Giá base/m²</span><strong>{new Intl.NumberFormat("vi-VN").format(Number(calculationPreview.basePriceVndPerSqm ?? 0))} đ</strong></p>
                  <p className="flex justify-between gap-3"><span>Giá Sales mặc định/m²</span><strong>{new Intl.NumberFormat("vi-VN").format(Number(calculationPreview.defaultSalesPriceVndPerSqm ?? 0))} đ</strong></p>
                </div>
              ) : <p className="mt-4 text-sm text-amber-800">Không thể tải preview chi phí.</p>}
            </section>
          </div>
        )}

        {notificationDrawerOpen && (
          <div className="absolute inset-0 z-10 bg-slate-950/25" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setNotificationDrawerOpen(false);
          }}>
            <aside role="dialog" aria-modal="true" aria-label="Thông báo trong ứng dụng" className="ml-auto h-full w-full max-w-md overflow-y-auto bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">Thông báo in-app</h3>
                <button type="button" onClick={() => setNotificationDrawerOpen(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Đóng</button>
              </div>
              <div className="mt-4 space-y-3">
                {notifications.map((notification) => (
                  <article key={notification.id} className="rounded-xl border border-slate-200 p-4">
                    <p className="font-bold text-slate-900">{notification.title}</p>
                    <p className="mt-1 text-sm text-slate-600">{notification.message}</p>
                    <p className="mt-2 text-xs text-slate-400">{notification.createdAt}</p>
                  </article>
                ))}
              </div>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
