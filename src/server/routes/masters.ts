import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import multer from "multer";
import type { Response } from "express";
import { DataStatus } from "../../shared/domainEnums";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { parseId } from "../utils/ids";
import { buildPriceBankWorkbook, inferMaterialGroup, parsePriceBankWorkbook, PRICE_BANK_GROUPS } from "../services/priceBankExcel";
import { APPROVAL_POLICY_SETTING_KEYS, approvalPolicyFromSettings, DEFAULT_APPROVAL_POLICY } from "../services/approvalPolicy";

const prisma = new PrismaClient();
const router = Router();
router.use(requireAuth);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const approvalAssigneeSettings = {
  salesManager: "APPROVAL_DEFAULT_SALES_MANAGER_USER_ID",
  executive: "APPROVAL_DEFAULT_EXECUTIVE_USER_ID",
} as const;

router.get("/settings", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["SYSTEM_ADMIN", "PRICING_STAFF", "PRICING_MANAGER"])) return;
  const rows = await prisma.systemSetting.findMany({ where: { settingKey: { in: ["USD_VND_RATE", "COST_PRICE_RATIO", ...Object.values(APPROVAL_POLICY_SETTING_KEYS), ...Object.values(approvalAssigneeSettings)] } } });
  const settings = Object.fromEntries(rows.map((row) => [row.settingKey, row.numberValue]));
  const policy = approvalPolicyFromSettings(rows);
  const approvalAssigneeChoices = request.auth!.role === "SYSTEM_ADMIN" ? await Promise.all([
    prisma.user.findMany({ where: { role: "SALES_MANAGER", isActive: true }, orderBy: [{ fullName: "asc" }, { id: "asc" }], select: { id: true, username: true, fullName: true } }),
    prisma.user.findMany({ where: { role: "EXECUTIVE", isActive: true }, orderBy: [{ fullName: "asc" }, { id: "asc" }], select: { id: true, username: true, fullName: true } }),
  ]) : undefined;
  response.json({ USD_VND_RATE: settings.USD_VND_RATE ?? 26_100, COST_PRICE_RATIO: settings.COST_PRICE_RATIO ?? DEFAULT_APPROVAL_POLICY.maxBaselineCostPriceRatio,
    approvalPolicy: policy,
    ...(request.auth!.role === "SYSTEM_ADMIN" ? {
      approvalAssignees: { salesManagerUserId: settings[approvalAssigneeSettings.salesManager] ?? 0, executiveUserId: settings[approvalAssigneeSettings.executive] ?? 0 },
      ...(approvalAssigneeChoices ? { approvalAssigneeChoices: { salesManagers: approvalAssigneeChoices[0].map((user) => ({ ...user, id: user.id.toString() })), executives: approvalAssigneeChoices[1].map((user) => ({ ...user, id: user.id.toString() })) } } : {}),
    } : {}),
  });
});

router.put("/settings", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["SYSTEM_ADMIN", "PRICING_MANAGER"])) return;
  const { usdVndRate, costPriceRatio } = request.body ?? {};
  const approvalAssignees = request.body?.approvalAssignees;
  if (approvalAssignees !== undefined && request.auth!.role !== "SYSTEM_ADMIN") {
    response.status(403).json({ error: "Chỉ Quản trị viên được chọn người duyệt mặc định." }); return;
  }
  if (typeof usdVndRate !== "number" || !Number.isFinite(usdVndRate) || usdVndRate <= 0
    || typeof costPriceRatio !== "number" || !Number.isFinite(costPriceRatio) || costPriceRatio <= 0 || costPriceRatio > 1) {
    response.status(400).json({ error: "usdVndRate must be positive and costPriceRatio must be in (0, 1]" });
    return;
  }
  const assigneeInputs: Array<{ role: "SALES_MANAGER" | "EXECUTIVE"; settingKey: string; rawId: unknown }> = [
    { role: "SALES_MANAGER", settingKey: approvalAssigneeSettings.salesManager, rawId: approvalAssignees?.salesManagerUserId },
    { role: "EXECUTIVE", settingKey: approvalAssigneeSettings.executive, rawId: approvalAssignees?.executiveUserId },
  ];
  if (approvalAssignees !== undefined) {
    for (const input of assigneeInputs) {
      const raw = input.rawId;
      const numericId = raw === null || raw === "" ? 0 : typeof raw === "string" ? Number(raw) : raw;
      if (typeof numericId !== "number" || !Number.isSafeInteger(numericId) || numericId < 0) {
        response.status(400).json({ error: "Mã tài khoản người duyệt không hợp lệ." }); return;
      }
      if (numericId > 0) {
        const user = await prisma.user.findFirst({ where: { id: BigInt(numericId), role: input.role, isActive: true }, select: { id: true } });
        if (!user) { response.status(400).json({ error: `Tài khoản được chọn phải đang hoạt động và có vai trò ${input.role}.` }); return; }
      }
      input.rawId = numericId;
    }
  }
  const settingRows = await prisma.systemSetting.findMany({ where: { settingKey: { in: Object.values(APPROVAL_POLICY_SETTING_KEYS) } } });
  const existingPolicy = approvalPolicyFromSettings(settingRows);
  const bodyPolicy = request.body?.approvalPolicy && typeof request.body.approvalPolicy === "object" ? request.body.approvalPolicy : {};
  const approvalPolicy = approvalPolicyFromSettings([
    { settingKey: APPROVAL_POLICY_SETTING_KEYS.maxBaselineCostPriceRatio, numberValue: typeof bodyPolicy.maxBaselineCostPriceRatio === "number" ? bodyPolicy.maxBaselineCostPriceRatio : costPriceRatio },
    { settingKey: APPROVAL_POLICY_SETTING_KEYS.executiveMinMultiplier, numberValue: typeof bodyPolicy.executiveMinMultiplier === "number" ? bodyPolicy.executiveMinMultiplier : existingPolicy.executiveMinMultiplier },
    { settingKey: APPROVAL_POLICY_SETTING_KEYS.executiveMinContractVnd, numberValue: typeof bodyPolicy.executiveMinContractVnd === "number" ? bodyPolicy.executiveMinContractVnd : existingPolicy.executiveMinContractVnd },
    { settingKey: APPROVAL_POLICY_SETTING_KEYS.managerMaxFactoryCostIncreasePercent, numberValue: typeof bodyPolicy.managerMaxFactoryCostIncreasePercent === "number" ? bodyPolicy.managerMaxFactoryCostIncreasePercent : existingPolicy.managerMaxFactoryCostIncreasePercent },
  ]);
  const updatedAt = new Date();
  const result = await prisma.$transaction([
    prisma.systemSetting.upsert({ where: { settingKey: "USD_VND_RATE" }, update: { numberValue: usdVndRate, updatedAt }, create: { settingKey: "USD_VND_RATE", numberValue: usdVndRate } }),
    prisma.systemSetting.upsert({ where: { settingKey: "COST_PRICE_RATIO" }, update: { numberValue: costPriceRatio, updatedAt }, create: { settingKey: "COST_PRICE_RATIO", numberValue: costPriceRatio } }),
    ...Object.entries(APPROVAL_POLICY_SETTING_KEYS).map(([policyKey, settingKey]) => prisma.systemSetting.upsert({
      where: { settingKey }, update: { numberValue: approvalPolicy[policyKey as keyof typeof approvalPolicy], updatedAt },
      create: { settingKey, numberValue: approvalPolicy[policyKey as keyof typeof approvalPolicy] },
    })),
    ...(approvalAssignees !== undefined ? assigneeInputs.map((input) => prisma.systemSetting.upsert({
      where: { settingKey: input.settingKey }, update: { numberValue: input.rawId as number, updatedAt },
      create: { settingKey: input.settingKey, numberValue: input.rawId as number },
    })) : []),
  ]);
  response.json({ USD_VND_RATE: result[0].numberValue, COST_PRICE_RATIO: result[1].numberValue, approvalPolicy });
});

function allow(request: AuthenticatedRequest, response: Response, roles: string[]): boolean {
  if (!request.auth || !roles.includes(request.auth.role)) {
    response.status(403).json({ error: "Insufficient role permissions" });
    return false;
  }
  return true;
}

router.get("/prices", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_STAFF", "PRICING_MANAGER"])) return;
  const page = positiveInteger(request.query.page, 1, 1_000_000);
  const limit = positiveInteger(request.query.limit, 10, 100);
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 100) : "";
  const group = typeof request.query.group === "string" ? request.query.group : "";
  const status = typeof request.query.status === "string" ? request.query.status : "";
  if (group && !["WOOD", "PLYWOOD", "GLUE", "PAINT", "HARDWARE_VTP", "PACKAGING", "OTHER"].includes(group)) {
    response.status(400).json({ error: "Invalid material group" }); return;
  }
  const where = {
    ...(search ? { OR: [{ materialCode: { contains: search } }, { materialName: { contains: search } }] } : {}),
    ...(group ? { materialGroup: group } : {}),
    ...(status === "PUBLISHED" ? { status: DataStatus.ACTIVE, isActive: true } : status === "DRAFT" ? { status: DataStatus.DRAFT } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.priceBank.findMany({ where, orderBy: [{ materialCode: "asc" }, { updatedAt: "desc" }], skip: (page - 1) * limit, take: limit }),
    prisma.priceBank.count({ where }),
  ]);
  response.json({ items, page, limit, total, pageCount: Math.ceil(total / limit) });
});

router.post("/prices", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_STAFF", "PRICING_MANAGER"])) return;
  const { materialCode, materialName, unit, unitPriceVnd, unitPriceUsd, priceCurrency = "VND", priceVersion, materialGroup } = request.body ?? {};
  if (![materialCode, materialName, unit, priceVersion].every((value) => typeof value === "string" && value.trim())
    || !["VND", "USD"].includes(priceCurrency)
    || (priceCurrency === "VND" ? typeof unitPriceVnd !== "number" || !Number.isFinite(unitPriceVnd) || unitPriceVnd < 0
      : typeof unitPriceUsd !== "number" || !Number.isFinite(unitPriceUsd) || unitPriceUsd < 0)) {
    response.status(400).json({ error: "materialCode, materialName, unit, priceVersion and a valid VND or USD price are required" });
    return;
  }
  if (materialGroup !== undefined && (typeof materialGroup !== "string" || !PRICE_BANK_GROUPS.includes(materialGroup as typeof PRICE_BANK_GROUPS[number]))) {
    response.status(400).json({ error: "Invalid material group" }); return;
  }
  const manager = request.auth!.role === "PRICING_MANAGER";
  try {
    const row = await prisma.priceBank.create({
      data: {
        materialCode: materialCode.trim(), materialName: materialName.trim(), unit: unit.trim(),
        materialGroup: typeof materialGroup === "string" ? materialGroup : inferMaterialGroup(materialCode, materialName),
        unitPriceVnd: priceCurrency === "VND" ? unitPriceVnd : null,
        unitPriceUsd: priceCurrency === "USD" ? unitPriceUsd : null,
        priceCurrency,
        priceVersion: priceVersion.trim(),
        status: manager ? DataStatus.ACTIVE : DataStatus.DRAFT,
        isActive: manager,
        createdById: request.auth!.userId,
        approvedById: manager ? request.auth!.userId : null,
      },
    });
    response.status(201).json(row);
  } catch {
    response.status(409).json({ error: "This material version already exists or could not be saved" });
  }
});

router.patch("/prices/:id", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_STAFF", "PRICING_MANAGER"])) return;
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid id" }); return; }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.priceBank.findUnique({ where: { id } });
      if (!current) throw new Error("NOT_FOUND");
      const isManager = request.auth!.role === "PRICING_MANAGER";
      if (!isManager && (current.status !== DataStatus.DRAFT || current.createdById !== request.auth!.userId)) throw new Error("FORBIDDEN");
      const { materialName, unit, unitPriceVnd, unitPriceUsd, priceCurrency, materialGroup, status } = request.body ?? {};
      if (materialName !== undefined && (typeof materialName !== "string" || !materialName.trim())) throw new Error("INVALID");
      if (unit !== undefined && (typeof unit !== "string" || !unit.trim())) throw new Error("INVALID");
      if (unitPriceVnd !== undefined && (typeof unitPriceVnd !== "number" || !Number.isFinite(unitPriceVnd) || unitPriceVnd < 0)) throw new Error("INVALID");
      if (unitPriceUsd !== undefined && (typeof unitPriceUsd !== "number" || !Number.isFinite(unitPriceUsd) || unitPriceUsd < 0)) throw new Error("INVALID");
      if (priceCurrency !== undefined && !["VND", "USD"].includes(priceCurrency)) throw new Error("INVALID");
      if (materialGroup !== undefined && !["WOOD", "PLYWOOD", "GLUE", "PAINT", "HARDWARE_VTP", "PACKAGING", "OTHER"].includes(materialGroup)) throw new Error("INVALID");
      if (status !== undefined && (!isManager || !["DRAFT", "PUBLISHED", "ACTIVE"].includes(status))) throw new Error("FORBIDDEN");
      const nextUnit = unit?.trim() ?? current.unit;
      const nextCurrency = priceCurrency ?? current.priceCurrency;
      const nextPriceVnd = nextCurrency === "VND" ? unitPriceVnd ?? current.unitPriceVnd : null;
      const nextPriceUsd = nextCurrency === "USD" ? unitPriceUsd ?? current.unitPriceUsd : null;
      if ((status === "PUBLISHED" || status === "ACTIVE") && (!nextUnit || (nextPriceVnd === null && nextPriceUsd === null))) throw new Error("INCOMPLETE");
      if (current.unit !== nextUnit || current.unitPriceVnd !== nextPriceVnd || current.unitPriceUsd !== nextPriceUsd || current.priceCurrency !== nextCurrency) {
        await tx.priceHistory.create({ data: { priceBankId: id, materialCode: current.materialCode,
          oldUnitPriceVnd: current.unitPriceVnd, newUnitPriceVnd: nextPriceVnd,
          oldUnitPriceUsd: current.unitPriceUsd, newUnitPriceUsd: nextPriceUsd,
          oldCurrency: current.priceCurrency, newCurrency: nextCurrency,
          oldUnit: current.unit, newUnit: nextUnit, changedByUserId: request.auth!.userId } });
      }
      return tx.priceBank.update({ where: { id }, data: {
        ...(materialName === undefined ? {} : { materialName: materialName.trim() }),
        unit: nextUnit,
        unitPriceVnd: nextPriceVnd,
        unitPriceUsd: nextPriceUsd,
        priceCurrency: nextCurrency,
        ...(materialGroup === undefined ? {} : { materialGroup }),
        ...(status === undefined ? {} : { status: status === "PUBLISHED" || status === "ACTIVE" ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: status === "PUBLISHED" || status === "ACTIVE", ...(status === "PUBLISHED" || status === "ACTIVE" ? { approvedById: request.auth!.userId } : {}) }),
      } });
    });
    response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "ERROR";
    const statusCode = message === "NOT_FOUND" ? 404 : message === "INVALID" || message === "INCOMPLETE" ? 400 : message === "FORBIDDEN" ? 403 : 500;
    response.status(statusCode).json({ error: message === "NOT_FOUND" ? "Price row not found" : message === "INVALID" ? "Invalid price update" : message === "INCOMPLETE" ? "A unit and price are required before publishing" : message === "FORBIDDEN" ? "Only a manager can publish or edit another user's row" : "Unable to update price" });
  }
});

router.get("/prices/:id/history", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_STAFF", "PRICING_MANAGER"])) return;
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid id" }); return; }
  const rows = await prisma.priceHistory.findMany({ where: { priceBankId: id }, include: { changedBy: { select: { username: true, fullName: true } } }, orderBy: { changedAt: "desc" }, take: 10 });
  response.json(rows);
});

router.get("/prices/export.xlsx", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_STAFF", "PRICING_MANAGER"])) return;
  const rows = await prisma.priceBank.findMany({ orderBy: [{ materialCode: "asc" }, { updatedAt: "desc" }] });
  const workbook = buildPriceBankWorkbook(rows);
  const buffer = await workbook.xlsx.writeBuffer();
  response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  response.setHeader("Content-Disposition", "attachment; filename=tdh-price-bank.xlsx");
  response.send(Buffer.from(buffer));
});

router.post("/prices/import.xlsx", (request: AuthenticatedRequest, response, next) => {
  if (!allow(request, response, ["PRICING_MANAGER"])) return;
  next();
}, upload.single("file"), async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_MANAGER"])) return;
  if (!request.file || !request.file.originalname.toLowerCase().endsWith(".xlsx")) { response.status(400).json({ error: "Upload one .xlsx file" }); return; }
  try {
    const rows = await parsePriceBankWorkbook(request.file.buffer);
    const version = process.env.PRICE_BANK_IMPORT_VERSION ?? "price_v2026.1";
    let inserted = 0;
    let updated = 0;
    for (let offset = 0; offset < rows.length; offset += 100) {
      const batch = rows.slice(offset, offset + 100);
      const count = await prisma.$transaction(async (tx) => {
        let added = 0;
        let changed = 0;
        for (const row of batch) {
          const where = { materialCode_priceVersion: { materialCode: row.materialCode, priceVersion: version } };
          const existing = await tx.priceBank.findUnique({ where, select: { id: true, unit: true, unitPriceVnd: true } });
          const published = row.unit !== null && row.unitPriceVnd !== null;
          if (existing) {
            if (existing.unit !== row.unit || existing.unitPriceVnd !== row.unitPriceVnd) await tx.priceHistory.create({ data: { priceBankId: existing.id, materialCode: row.materialCode, oldUnitPriceVnd: existing.unitPriceVnd, newUnitPriceVnd: row.unitPriceVnd, oldUnit: existing.unit, newUnit: row.unit, changedByUserId: request.auth!.userId } });
            changed += 1;
          } else added += 1;
          await tx.priceBank.upsert({
            where,
            update: { materialName: row.materialName, unit: row.unit, unitPriceVnd: row.unitPriceVnd, materialGroup: row.materialGroup, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, approvedById: published ? request.auth!.userId : null },
            create: { materialCode: row.materialCode, materialName: row.materialName, unit: row.unit, unitPriceVnd: row.unitPriceVnd, materialGroup: row.materialGroup, priceVersion: version, status: published ? DataStatus.ACTIVE : DataStatus.DRAFT, isActive: published, createdById: request.auth!.userId, approvedById: published ? request.auth!.userId : null },
          });
        }
        return { added, changed };
      }, { timeout: 60_000 });
      inserted += count.added;
      updated += count.changed;
    }
    const missingPriceOrUnit = rows.filter((row) => row.unit === null || row.unitPriceVnd === null).length;
    response.json({ success: true, totalRows: rows.length, inserted, updated, published: rows.length - missingPriceOrUnit, draftsMissingPriceOrUnit: missingPriceOrUnit });
  } catch (error) {
    response.status(422).json({ error: error instanceof Error ? error.message : "Invalid workbook" });
  }
});

router.post("/prices/:id/approve", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["PRICING_MANAGER"])) return;
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid id" }); return; }
  try {
    const existing = await prisma.priceBank.findUnique({ where: { id }, select: { unit: true, unitPriceVnd: true, unitPriceUsd: true } });
    if (!existing) { response.status(404).json({ error: "Price proposal not found" }); return; }
    if (!existing.unit || (existing.unitPriceVnd === null && existing.unitPriceUsd === null)) { response.status(400).json({ error: "A unit and price are required before publishing" }); return; }
    const row = await prisma.priceBank.update({
      where: { id },
      data: { status: DataStatus.ACTIVE, isActive: true, approvedById: request.auth!.userId },
    });
    response.json(row);
  } catch {
    response.status(404).json({ error: "Price proposal not found" });
  }
});

function positiveInteger(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

router.get("/norms", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["TECH_STAFF", "TECH_MANAGER"])) return;
  const rows = await prisma.technicalNorm.findMany({ orderBy: [{ structureType: "asc" }, { updatedAt: "desc" }] });
  response.json(rows);
});

router.post("/norms", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["TECH_STAFF", "TECH_MANAGER"])) return;
  const { structureType, woodYieldFactor, glueNormKgSqm, normVersion } = request.body ?? {};
  if (typeof structureType !== "string" || !structureType.trim() || typeof normVersion !== "string" || !normVersion.trim()
    || typeof woodYieldFactor !== "number" || !Number.isFinite(woodYieldFactor) || woodYieldFactor < 0
    || typeof glueNormKgSqm !== "number" || !Number.isFinite(glueNormKgSqm) || glueNormKgSqm < 0) {
    response.status(400).json({ error: "structureType, normVersion and non-negative woodYieldFactor/glueNormKgSqm are required" });
    return;
  }
  const manager = request.auth!.role === "TECH_MANAGER";
  try {
    const row = await prisma.technicalNorm.create({
      data: {
        structureType: structureType.trim(), normVersion: normVersion.trim(), woodYieldFactor, glueNormKgSqm,
        status: manager ? DataStatus.ACTIVE : DataStatus.DRAFT,
        isActive: manager,
        createdById: request.auth!.userId,
        approvedById: manager ? request.auth!.userId : null,
      },
    });
    response.status(201).json(row);
  } catch {
    response.status(409).json({ error: "This structure norm version already exists or could not be saved" });
  }
});

router.post("/norms/:id/approve", async (request: AuthenticatedRequest, response) => {
  if (!allow(request, response, ["TECH_MANAGER"])) return;
  const id = parseId(request.params.id);
  if (id === null) { response.status(400).json({ error: "Invalid id" }); return; }
  try {
    const row = await prisma.technicalNorm.update({
      where: { id },
      data: { status: DataStatus.ACTIVE, isActive: true, approvedById: request.auth!.userId },
    });
    response.json(row);
  } catch {
    response.status(404).json({ error: "Technical norm proposal not found" });
  }
});

export default router;
