import { PrismaClient } from "@prisma/client";

export const MANUAL_COSTING_MESSAGE =
  "Sản phẩm/Quy cách này chưa có định mức tính giá tự động. Hệ thống đã gửi yêu cầu bóc tách tới Phòng Báo giá.";

export type SalesUnit = "m2" | "m3" | "m_dai" | "thanh";

export type UomConversionInput = {
  quantity: number;
  unit: string;
  widthMm: number;
  lengthMm: number;
  thicknessMm: number;
};

export function convertQuantityToAreaSqm(input: UomConversionInput): number {
  const { quantity, unit, widthMm, lengthMm, thicknessMm } = input;
  if (!Number.isFinite(quantity) || quantity < 0) throw new RangeError("quantity must be a non-negative finite number");

  switch (unit.trim().toLowerCase()) {
    case "m2":
      return quantity;
    case "m3":
      if (!Number.isFinite(thicknessMm) || thicknessMm <= 0) throw new RangeError("thicknessMm must be greater than zero for m3");
      return quantity / (thicknessMm / 1000);
    case "m_dai":
      if (!Number.isFinite(widthMm) || widthMm < 0) throw new RangeError("widthMm must be non-negative");
      return quantity * (widthMm / 1000);
    case "thanh":
      if (!Number.isFinite(widthMm) || widthMm < 0 || !Number.isFinite(lengthMm) || lengthMm < 0) {
        throw new RangeError("widthMm and lengthMm must be non-negative");
      }
      return quantity * (widthMm / 1000) * (lengthMm / 1000);
    default:
      throw new RangeError(`Unsupported sales unit: ${unit}`);
  }
}

type BomComponentRow = {
  values?: unknown[];
};

type PriceCalculationInput = {
  salesSku: string;
  quantity: number;
  unit: string;
  widthMm: number;
  lengthMm: number;
  thicknessMm: number;
  surfaceFinishCode?: string | null;
  baselineMarginMultiplier?: number;
  rfqId?: bigint;
};

export type PriceCalculationResult =
  | {
      isCalculated: true;
      status: "CALCULATED";
      areaSqm: number;
      basePriceVndPerSqm: number;
      proposedPriceVndPerSqm: number;
      isManualCostingRequired: false;
      bomCostVndPerSqm: number;
      surfaceCostVndPerSqm: number;
      costBreakdown: Array<{ componentName: string; quantity: number; unitCostVnd: number; totalCostVnd: number }>;
    }
  | {
      isCalculated: false;
      status: "PENDING_MANUAL_COSTING";
      areaSqm: number;
      isManualCostingRequired: true;
      message: typeof MANUAL_COSTING_MESSAGE;
    };

const normalize = (value: unknown) => String(value ?? "").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d").replace(/Đ/g, "D")
  .toLowerCase().replace(/[^a-z0-9]/g, "");

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export class PriceCalculationEngine {
  constructor(private readonly prisma: PrismaClient) {}

  async calculate(input: PriceCalculationInput): Promise<PriceCalculationResult> {
    const areaSqm = convertQuantityToAreaSqm(input);
    const manual = async (): Promise<PriceCalculationResult> => {
      if (input.rfqId !== undefined) {
        await this.prisma.rfqQuotation.update({
          where: { id: input.rfqId },
          data: { approvalStatus: "PENDING_MANUAL_COSTING" },
        });
      }
      return {
        isCalculated: false,
        status: "PENDING_MANUAL_COSTING",
        areaSqm,
        isManualCostingRequired: true,
        message: MANUAL_COSTING_MESSAGE,
      };
    };

    if (/^(OUT_11|OUT_12|OUT_13|OUT_14|OUT_15)$/i.test(input.salesSku)) return manual();

    const catalog = await this.prisma.salesProductCatalog.findFirst({
      where: { salesSku: input.salesSku, isActive: true },
    });
    if (!catalog?.defaultCostingProfileId) return manual();

    const profile = await this.prisma.productCostingProfile.findFirst({
      where: { id: catalog.defaultCostingProfileId, isActive: true },
    });
    if (!profile) return manual();

    let bom: { componentRows?: BomComponentRow[] } | null = null;
    try {
      bom = JSON.parse(profile.bomJson) as { componentRows?: BomComponentRow[] };
    } catch {
      return manual();
    }
    const components = (bom?.componentRows ?? []).filter((row) => {
      const values = row.values ?? [];
      return typeof values[1] === "string" && String(values[1]).trim().length > 0;
    });
    if (components.length === 0) return manual();

    let bomCost = 0;
    const costBreakdown: Array<{ componentName: string; quantity: number; unitCostVnd: number; totalCostVnd: number }> = [];
    for (const component of components) {
      const values = component.values ?? [];
      const componentName = String(values[1] ?? "").trim();
      const unit = String(values[5] ?? "").trim();
      if (!componentName) continue;

      const normalizedName = normalize(componentName);
      const candidates = await this.prisma.priceBank.findMany({
        where: { isActive: true, status: "ACTIVE" },
        orderBy: [{ updatedAt: "desc" }, { priceVersion: "desc" }],
        select: { materialName: true, unit: true, unitPriceVnd: true, unitPriceUsd: true, priceCurrency: true },
      });
      const price = candidates.find((candidate) => normalize(candidate.materialName) === normalizedName)
        ?? candidates.find((candidate) => {
          const candidateName = normalize(candidate.materialName);
          return candidateName.includes(normalizedName) || normalizedName.includes(candidateName);
        });
      if (!price) return manual();

      const quantity = finiteNumber(values[7]) && normalize(unit) === "m3"
        ? finiteNumber(values[7])!
        : finiteNumber(values[6]) ?? 0;
      const vndPrice = price.unitPriceVnd
        ?? (price.unitPriceUsd !== null ? price.unitPriceUsd * (profile.sourceExchangeRate ?? 0) : null);
      if (!Number.isFinite(vndPrice) || vndPrice === null || vndPrice <= 0) return manual();
      const totalCostVnd = quantity * vndPrice;
      bomCost += totalCostVnd;
      costBreakdown.push({ componentName, quantity, unitCostVnd: vndPrice, totalCostVnd });
    }

    if (input.lengthMm > 3000) {
      const norm = await this.prisma.technicalNorm.findFirst({
        where: { isActive: true, status: "ACTIVE", structureType: profile.structureType ?? undefined },
        orderBy: { updatedAt: "desc" },
      });
      if (norm?.extraYieldFactor !== null && norm?.extraYieldFactor !== undefined) {
        bomCost *= norm.extraYieldFactor;
      }
    }

    let surfaceCost = 0;
    if (input.surfaceFinishCode?.trim()) {
      const operation = await this.prisma.surfaceOperationPrice.findFirst({
        where: { operationCode: input.surfaceFinishCode, isActive: true },
      });
      if (!operation) return manual();
      if (operation.unitPriceVndPerSqm !== null) surfaceCost = operation.unitPriceVndPerSqm;
      else if (operation.unitPriceUsdPerSqm !== null) {
        const exchangeRate = profile.sourceExchangeRate ?? 0;
        surfaceCost = operation.unitPriceUsdPerSqm * exchangeRate;
      } else {
        return manual();
      }
    }

    const margin = input.baselineMarginMultiplier
      ?? profile.baselineCostPriceRatio
      ?? 1;
    if (!Number.isFinite(margin) || margin <= 0) return manual();

    const basePriceVndPerSqm = (bomCost + surfaceCost) * margin;
    if (!Number.isFinite(basePriceVndPerSqm) || basePriceVndPerSqm <= 0) return manual();
    return {
      isCalculated: true,
      status: "CALCULATED",
      areaSqm,
      basePriceVndPerSqm,
      proposedPriceVndPerSqm: basePriceVndPerSqm * 1.05,
      isManualCostingRequired: false,
      bomCostVndPerSqm: bomCost,
      surfaceCostVndPerSqm: surfaceCost,
      costBreakdown,
    };
  }
}
