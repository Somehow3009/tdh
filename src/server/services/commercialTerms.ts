export const FORM_BG_TERMS = [
  "Giá trị vật tư chưa bao gồm chi phí vận chuyển và lắp đặt.",
  "Đơn giá được áp dụng tại Nhà máy Trần Đức Homes - KCN Nam Tân Uyên",
  "Điều kiện thanh toán",
  "Chính sách bảo hành: Dựa theo quy chế bảo hành sản phẩm được phát hành bởi Trần Đức Homes.",
  "Tiến độ giao hàng: Xác nhận ngay sau khi đồng ý triển khai thực hiện.",
] as const;

export type SalesTerms = {
  transportTerms: string;
  progressTerms: string;
  paymentTerms: string;
  deposit1Percent: number | null;
  deposit2Percent: number | null;
  deposit3Percent: number | null;
  quoteValidityDays: number;
  advanceGuaranteeTerms: string;
  otherTerms: string[];
  paymentTermsEnabled: boolean;
};

export const SYSTEM_DEFAULT_SALES_TERMS: SalesTerms = {
  transportTerms: FORM_BG_TERMS[0],
  progressTerms: FORM_BG_TERMS[4],
  paymentTerms: FORM_BG_TERMS[2],
  deposit1Percent: 50,
  deposit2Percent: 50,
  deposit3Percent: null,
  quoteValidityDays: 30,
  advanceGuaranteeTerms: FORM_BG_TERMS[3],
  otherTerms: [FORM_BG_TERMS[1]],
  paymentTermsEnabled: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function copyDefaultSalesTerms(): SalesTerms {
  return { ...SYSTEM_DEFAULT_SALES_TERMS, otherTerms: [...SYSTEM_DEFAULT_SALES_TERMS.otherTerms] };
}

export function salesTermsFromInput(value: unknown): SalesTerms {
  if (!isRecord(value)) return copyDefaultSalesTerms();
  const text = (key: string, fallback: string) => typeof value[key] === "string" ? value[key].trim().slice(0, 4000) : fallback;
  const percent = (key: string, fallback: number | null) => {
    const raw = value[key];
    if (raw === null || raw === "") return null;
    if (raw === undefined) return fallback;
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 100) {
      throw new TypeError(`${key} must be between 0 and 100`);
    }
    return raw;
  };
  const validity = value.quoteValidityDays === undefined ? SYSTEM_DEFAULT_SALES_TERMS.quoteValidityDays : value.quoteValidityDays;
  if (typeof validity !== "number" || !Number.isInteger(validity) || validity < 1 || validity > 3650) {
    throw new TypeError("quoteValidityDays must be a whole number between 1 and 3650");
  }
  const otherTerms = Array.isArray(value.otherTerms)
    ? value.otherTerms.filter((term): term is string => typeof term === "string").slice(0, 20).map((term) => term.trim().slice(0, 4000)).filter(Boolean)
    : [...SYSTEM_DEFAULT_SALES_TERMS.otherTerms];
  return {
    transportTerms: text("transportTerms", SYSTEM_DEFAULT_SALES_TERMS.transportTerms),
    progressTerms: text("progressTerms", SYSTEM_DEFAULT_SALES_TERMS.progressTerms),
    paymentTerms: text("paymentTerms", SYSTEM_DEFAULT_SALES_TERMS.paymentTerms),
    deposit1Percent: percent("deposit1Percent", SYSTEM_DEFAULT_SALES_TERMS.deposit1Percent),
    deposit2Percent: percent("deposit2Percent", SYSTEM_DEFAULT_SALES_TERMS.deposit2Percent),
    deposit3Percent: percent("deposit3Percent", SYSTEM_DEFAULT_SALES_TERMS.deposit3Percent),
    quoteValidityDays: validity,
    advanceGuaranteeTerms: text("advanceGuaranteeTerms", SYSTEM_DEFAULT_SALES_TERMS.advanceGuaranteeTerms),
    otherTerms,
    paymentTermsEnabled: value.paymentTermsEnabled !== false,
  };
}

export function salesTermsForQuotation(value: unknown): SalesTerms {
  const parsed = salesTermsFromInput(value);
  const deposit1Percent = parsed.deposit1Percent ?? SYSTEM_DEFAULT_SALES_TERMS.deposit1Percent ?? 50;
  return {
    ...parsed,
    paymentTermsEnabled: true,
    deposit1Percent,
    deposit2Percent: 100 - deposit1Percent,
    deposit3Percent: null,
  };
}

export function legalTermsFromSalesTerms(terms: SalesTerms): string[] {
  const paymentTerms = terms.paymentTermsEnabled
    ? [`${terms.paymentTerms || FORM_BG_TERMS[2]}\n- Tạm ứng ${terms.deposit1Percent ?? 50}% giá trị hợp đồng (không bao gồm thuế GTGT) ngay sau khi ký hợp đồng\n- Thanh toán phần giá trị còn lại trước khi giao hàng.`]
    : [];
  return [
    terms.transportTerms || FORM_BG_TERMS[0],
    ...(terms.otherTerms.length ? terms.otherTerms : [FORM_BG_TERMS[1]]),
    ...paymentTerms,
    terms.advanceGuaranteeTerms || FORM_BG_TERMS[3],
    terms.progressTerms || FORM_BG_TERMS[4],
  ];
}

export function requiresSalesManagerPaymentApproval(terms: SalesTerms): boolean {
  return terms.paymentTermsEnabled && terms.deposit1Percent !== null && terms.deposit1Percent < 50;
}

export function applyPaymentApprovalRoute<T extends string>(approvalStatus: T, terms: SalesTerms): T | "PENDING_SALES_MGR" {
  return requiresSalesManagerPaymentApproval(terms) && (approvalStatus === "AUTO_APPROVED" || approvalStatus === "APPROVED")
    ? "PENDING_SALES_MGR"
    : approvalStatus;
}

export function salesTermsFromPreset(preset: {
  transportTerms: string | null;
  progressTerms: string | null;
  paymentTerms: string | null;
  deposit1Percent: number | null;
  quoteValidityDays: number | null;
  advanceGuaranteeTerms: string | null;
  otherTermsJson: string | null;
}): SalesTerms {
  const otherTerms: unknown = preset.otherTermsJson ? JSON.parse(preset.otherTermsJson) : undefined;
  return salesTermsForQuotation({
    transportTerms: preset.transportTerms,
    progressTerms: preset.progressTerms,
    paymentTerms: preset.paymentTerms,
    deposit1Percent: preset.deposit1Percent,
    quoteValidityDays: preset.quoteValidityDays ?? SYSTEM_DEFAULT_SALES_TERMS.quoteValidityDays,
    advanceGuaranteeTerms: preset.advanceGuaranteeTerms,
    otherTerms,
    paymentTermsEnabled: true,
  });
}
