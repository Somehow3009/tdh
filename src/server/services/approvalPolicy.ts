import type { PrismaClient } from "@prisma/client";

export const APPROVAL_POLICY_SETTING_KEYS = {
  maxBaselineCostPriceRatio: "APPROVAL_MAX_BASELINE_COST_PRICE_RATIO",
  executiveMinMultiplier: "APPROVAL_EXECUTIVE_MIN_MULTIPLIER",
  executiveMinContractVnd: "APPROVAL_EXECUTIVE_MIN_CONTRACT_VND",
  managerMaxFactoryCostIncreasePercent: "APPROVAL_MANAGER_MAX_FACTORY_COST_INCREASE_PERCENT",
} as const;

export type ApprovalPolicy = {
  maxBaselineCostPriceRatio: number;
  executiveMinMultiplier: number;
  executiveMinContractVnd: number;
  managerMaxFactoryCostIncreasePercent: number;
};

export function canSalesManagerDecide(approvalStatus: string, currentStageDepartment: string | null | undefined): boolean {
  return approvalStatus === "PENDING_SALES_MGR" && currentStageDepartment === "SALES";
}

/** Compatibility defaults for databases that have not yet been seeded with policy settings. */
export const DEFAULT_APPROVAL_POLICY: Readonly<ApprovalPolicy> = Object.freeze({
  maxBaselineCostPriceRatio: 0.54,
  executiveMinMultiplier: 0.95,
  executiveMinContractVnd: 500_000_000,
  managerMaxFactoryCostIncreasePercent: 5,
});

export function approvalPolicyFromSettings(
  rows: readonly { settingKey: string; numberValue: number }[],
): ApprovalPolicy {
  const values = new Map(rows.map((row) => [row.settingKey, row.numberValue]));
  const value = (key: keyof typeof APPROVAL_POLICY_SETTING_KEYS): number => {
    const candidate = values.get(APPROVAL_POLICY_SETTING_KEYS[key]);
    return candidate !== undefined && Number.isFinite(candidate) ? candidate : DEFAULT_APPROVAL_POLICY[key];
  };
  const policy = {
    maxBaselineCostPriceRatio: value("maxBaselineCostPriceRatio"),
    executiveMinMultiplier: value("executiveMinMultiplier"),
    executiveMinContractVnd: value("executiveMinContractVnd"),
    managerMaxFactoryCostIncreasePercent: value("managerMaxFactoryCostIncreasePercent"),
  };
  if (policy.maxBaselineCostPriceRatio < 0 || policy.maxBaselineCostPriceRatio > 1
    || policy.executiveMinMultiplier <= 0 || policy.executiveMinMultiplier >= 1
    || policy.executiveMinContractVnd < 0 || policy.managerMaxFactoryCostIncreasePercent < 0) {
    throw new RangeError("Approval policy settings are outside the supported range");
  }
  return policy;
}

/** Loads live policy values while keeping the domain engine independent of Prisma. */
export async function loadApprovalPolicy(prisma: Pick<PrismaClient, "systemSetting">): Promise<ApprovalPolicy> {
  const rows = await prisma.systemSetting.findMany({
    where: { settingKey: { in: [...Object.values(APPROVAL_POLICY_SETTING_KEYS), "COST_PRICE_RATIO"] } },
    select: { settingKey: true, numberValue: true },
  });
  const explicitBaseline = rows.some((row) => row.settingKey === APPROVAL_POLICY_SETTING_KEYS.maxBaselineCostPriceRatio);
  const masterBaseline = rows.find((row) => row.settingKey === "COST_PRICE_RATIO")?.numberValue;
  return approvalPolicyFromSettings(explicitBaseline || masterBaseline === undefined
    ? rows
    : [...rows, { settingKey: APPROVAL_POLICY_SETTING_KEYS.maxBaselineCostPriceRatio, numberValue: masterBaseline }]);
}
