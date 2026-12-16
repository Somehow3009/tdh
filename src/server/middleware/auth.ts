import type { NextFunction, Request, Response } from "express";
import { PrismaClient } from "@prisma/client";
import jwt from "jsonwebtoken";
import { SystemRole } from "../../shared/domainEnums";
import { parseId } from "../utils/ids";
import { isPasswordVersionCurrent } from "../services/passwordSession";

const prisma = new PrismaClient();

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: bigint;
    role: SystemRole;
    departmentCode?: string;
    positionLevel?: "STAFF" | "MANAGER";
  };
}

const roles = new Set<SystemRole>([
  "SYSTEM_ADMIN",
  "SALES_STAFF", "SALES_MANAGER", "TECH_STAFF", "TECH_MANAGER",
  "PRICING_STAFF", "PRICING_MANAGER", "EXECUTIVE",
]);

export async function requireAuth(request: AuthenticatedRequest, response: Response, next: NextFunction): Promise<void> {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    response.status(503).json({ error: "Authentication is not configured" });
    return;
  }
  const header = request.header("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    response.status(401).json({ error: "Bearer token required" });
    return;
  }
  let payload: string | jwt.JwtPayload;
  try { payload = jwt.verify(token, secret); }
  catch { response.status(401).json({ error: "Invalid or expired token" }); return; }
  const userId = typeof payload === "string" ? null : parseId(payload.userId ?? payload.sub);
  if (typeof payload === "string" || userId === null || !roles.has(payload.role as SystemRole)) {
    response.status(401).json({ error: "Invalid token claims" });
    return;
  }
  request.auth = {
    userId,
    role: payload.role as SystemRole,
    departmentCode: typeof payload.departmentCode === "string" ? payload.departmentCode : undefined,
    positionLevel: payload.positionLevel === "STAFF" || payload.positionLevel === "MANAGER" ? payload.positionLevel : undefined,
  };
  try {
    let activeUser: { isActive: boolean; role: string; departmentCode: string; positionLevel: string; mustChangePassword?: boolean; passwordChangedAt?: Date | null } | null;
    try {
      activeUser = await prisma.user.findUnique({ where: { id: userId }, select: {
        isActive: true, role: true, departmentCode: true, positionLevel: true, mustChangePassword: true, passwordChangedAt: true,
      } });
    } catch {
      // Older local SQLite files do not yet contain password-rotation columns.
      // Keep authentication usable until the reviewed schema sync is applied.
      activeUser = await prisma.user.findUnique({ where: { id: userId }, select: {
        isActive: true, role: true, departmentCode: true, positionLevel: true,
      } });
    }
    if (!activeUser?.isActive) {
      response.status(401).json({ error: "Account is inactive or no longer exists" });
      return;
    }
    if (activeUser.role !== payload.role || activeUser.departmentCode !== payload.departmentCode
      || activeUser.positionLevel !== payload.positionLevel) {
      response.status(401).json({ error: "Account permissions changed; please sign in again", code: "SESSION_ROLE_CHANGED" });
      return;
    }
    if (!isPasswordVersionCurrent(payload.passwordChangedAt, activeUser.passwordChangedAt)) {
      response.status(401).json({ error: "Mật khẩu đã được thay đổi; vui lòng đăng nhập lại.", code: "SESSION_PASSWORD_CHANGED" });
      return;
    }
    const isPasswordChangeRequest = request.originalUrl.split("?")[0] === "/api/v1/auth/change-password";
    if (activeUser.mustChangePassword && !isPasswordChangeRequest) {
      response.status(403).json({ error: "Password change required", code: "PASSWORD_CHANGE_REQUIRED" });
      return;
    }
    next();
  } catch {
    response.status(503).json({ error: "Unable to verify account status" });
  }
}

export function salesDataMask<T>(value: T, role: SystemRole): T {
  if (role !== "SALES_STAFF" && role !== "SALES_MANAGER") return value;
  const blockedKeys = new Set([
    "calculatedFactoryCost", "calculated_factory_cost", "woodYieldFactor", "wood_yield_factor",
    "yieldFactor", "yield_factor", "grossMarginPercent", "gross_margin_percent",
    "factoryCostPerSqm", "factory_cost_per_sqm", "woodCostPerSqm", "wood_cost_per_sqm",
    "factoryCostVnd", "directMaterialCostVnd", "baselineCostPriceRatio", "baselineCostPriceRatioVnd",
    "glueCostPerSqm", "glue_cost_per_sqm", "directCostPerSqm", "direct_cost_per_sqm",
    "laborCostPerSqm", "labor_cost_per_sqm", "overheadCostPerSqm", "overhead_cost_per_sqm",
    "costBreakdown", "cost_breakdown",
    "unitCostVnd", "unit_cost_vnd", "totalCostVnd", "total_cost_vnd",
    "woodCostVnd", "wood_cost_vnd", "plywoodCostVnd", "plywood_cost_vnd",
    "thermoCostVnd", "thermo_cost_vnd", "h3TreatmentCostVnd", "h3_treatment_cost_vnd",
    "glueCostVnd", "glue_cost_vnd", "paintCostVnd", "paint_cost_vnd",
    "packagingCostVnd", "packaging_cost_vnd", "totalDirectMaterialCostVnd", "total_direct_material_cost_vnd",
    "directLaborCostVnd", "direct_labor_cost_vnd", "factoryOverheadCostVnd", "factory_overhead_cost_vnd",
    "totalFactoryCostVnd", "total_factory_cost_vnd",
    "operatingCostVnd", "operating_cost_vnd", "indirectSalaryCostVnd", "indirect_salary_cost_vnd",
    "financialCostVnd", "financial_cost_vnd", "depreciationCostVnd", "depreciation_cost_vnd",
    "contingencyCostVnd", "contingency_cost_vnd", "ebitCostVnd", "ebit_cost_vnd",
    "costingProfileSnapshotJson", "baselineCostVnd", "baselineCostUsd", "baselineUnitPriceVnd", "baselineUnitPriceUsd", "profileSnapshot",
    "bomItems", "accessoryItems",
  ]);
  const blockedNormalizedKeys = new Set([
    "rawwoodcost", "directmaterialcost", "directlabor", "directlaborcost",
    "overhead", "overheadcost", "factoryoverhead", "factoryoverheadcost", "cogs", "totalcogs", "factorycost", "totalfactorycost",
    "grossmargin", "grossmarginpercent", "margin", "marginpercent", "ebit", "ebitpercent",
    "unitcost", "totalcost", "costbreakdown", "directcost", "directcostpersqm",
  ]);
  const isBlockedKey = (key: string) => {
    const normalized = key.toLowerCase().replace(/[_-]/g, "");
    return blockedKeys.has(key) || blockedNormalizedKeys.has(normalized)
      || ["rawwoodcost", "directmaterialcost", "directlabor", "overhead", "cogs", "factorycost", "grossmargin", "ebit"]
        .some((prefix) => normalized.startsWith(prefix));
  };

  const walk = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(walk);
    if (!item || typeof item !== "object" || item instanceof Date) return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .filter(([key]) => !isBlockedKey(key))
      .map(([key, nested]) => [key, walk(nested)]));
  };
  return walk(value) as T;
}

export function technicalDataMask<T>(value: T, role: SystemRole): T {
  if (role !== "TECH_STAFF" && role !== "TECH_MANAGER") return value;
  const blockedKeys = new Set([
    "proposedPriceVnd", "proposed_price_vnd", "calculatedFactoryCost", "calculated_factory_cost",
    "baseUnitPrice", "quotedUnitPrice", "subtotalAmountVnd", "baselineCostPriceRatio", "directMaterialCostVnd", "factoryCostVnd",
    "proposedPrice", "priceVnd", "factoryCost", "factoryCostVnd", "factoryCostVndPerSqm", "costVnd", "amountVnd", "profitVnd",
    "totalOrderValueVnd", "totalRevenueVnd", "revenueVnd", "revenue", "totalValueVnd",
    "salesMultiplier", "sales_multiplier", "unitCostVnd", "unit_cost_vnd", "totalCostVnd", "total_cost_vnd",
    "costBreakdown", "cost_breakdown", "ratioAssessment", "ratio_assessment", "processSteps", "process_steps",
    "costPriceRatio", "cost_price_ratio", "grossMarginPercent", "gross_margin_percent", "ebitPercent", "ebit_percent",
    "grossMargin", "grossProfitVnd", "margin", "marginPercent", "estimatedNetMarginPercent", "recognizedRevenueVnd", "pipelineForecastVnd",
    "ebitCostVnd", "ebit_cost_vnd", "factoryCostPerSqm", "factory_cost_per_sqm", "directCostPerSqm", "direct_cost_per_sqm",
    "woodCostVnd", "wood_cost_vnd", "plywoodCostVnd", "plywood_cost_vnd", "thermoCostVnd", "thermo_cost_vnd",
    "h3TreatmentCostVnd", "h3_treatment_cost_vnd", "glueCostVnd", "glue_cost_vnd", "paintCostVnd", "paint_cost_vnd",
    "packagingCostVnd", "packaging_cost_vnd", "totalDirectMaterialCostVnd", "total_direct_material_cost_vnd",
    "directLaborCostVnd", "direct_labor_cost_vnd", "factoryOverheadCostVnd", "factory_overhead_cost_vnd",
    "totalFactoryCostVnd", "total_factory_cost_vnd", "operatingCostVnd", "operating_cost_vnd",
    "indirectSalaryCostVnd", "indirect_salary_cost_vnd", "financialCostVnd", "financial_cost_vnd",
    "depreciationCostVnd", "depreciation_cost_vnd", "contingencyCostVnd", "contingency_cost_vnd",
    "exchangeRateUsd", "exchange_rate_usd", "usdVndRate", "usd_vnd_rate",
    "costingProfileSnapshotJson", "baselineCostVnd", "baselineCostUsd", "baselineUnitPriceVnd", "baselineUnitPriceUsd", "profileSnapshot",
  ]);
  const walk = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(walk);
    if (!item || typeof item !== "object" || item instanceof Date) return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .filter(([key]) => !blockedKeys.has(key))
      .map(([key, nested]) => [key, walk(nested)]));
  };
  return walk(value) as T;
}
