import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import type { AddressInfo, Server } from "node:net";
import test, { after, before, mock } from "node:test";
import express from "express";
import { sign } from "jsonwebtoken";
import { bigintJsonReplacer } from "../utils/json";
import { ELIGIBILITY_MANAGED_WORKBOOKS, parseImportEligibilityManifest } from "../services/importEligibility";
import { parseCostingWorkbooks, type ImportedCostingProfile } from "../services/costingWorkbook";
import { sourceWorkbookPath } from "../services/sourceWorkbookPaths";
import { confirmedTdswLengthRange, tdswSpecificationLengthChoices, tdswSupportedTreatments } from "../../shared/tdswProductSpecifications";
import type { TdswProductSpecification } from "../../shared/tdswProductSpecifications";

type MockProfile = ImportedCostingProfile & { id: bigint };
type DbDelegate = {
  findMany?: (args?: Record<string, unknown>) => Promise<unknown[]>;
  findUnique?: (args?: Record<string, unknown>) => Promise<unknown>;
  findFirst?: (args?: Record<string, unknown>) => Promise<unknown>;
  create?: (args: { data: Record<string, unknown> }) => Promise<unknown>;
  upsert?: (args: Record<string, unknown>) => Promise<unknown>;
};

const state: {
  profiles: MockProfile[];
  createdQuotationData: Record<string, unknown> | null;
  versionHistoryData: Record<string, unknown> | null;
  createError: (Error & { code?: string; meta?: Record<string, unknown> }) | null;
  reviseError: (Error & { code?: string; meta?: Record<string, unknown> }) | null;
  revisionQuotation: Record<string, unknown> | null;
  logEvents: Record<string, unknown>[];
  specificationSourceWorkbook: string;
  specificationSurfaceVariants: Array<{
    options: string[];
    hasCostingMappings: boolean;
    treatmentOptions?: string[];
  }> | null;
} = {
  profiles: [], createdQuotationData: null, versionHistoryData: null, createError: null,
  reviseError: null, revisionQuotation: null, logEvents: [],
  specificationSourceWorkbook: "approved-sql-specification-catalog",
  specificationSurfaceVariants: null,
};

function getCreatedQuotationData(): Record<string, unknown> | null {
  return state.createdQuotationData;
}

function getVersionHistoryData(): Record<string, unknown> | null {
  return state.versionHistoryData;
}

function specificationRowsFromProfiles(profiles: MockProfile[], sourceWorkbook: string) {
  const grouped = new Map<string, { specification: TdswProductSpecification; profiles: MockProfile[] }>();
  for (const profile of profiles) {
    let catalogProductCode: unknown;
    try {
      catalogProductCode = (JSON.parse(profile.bomJson) as { catalogProductCode?: unknown }).catalogProductCode;
    } catch {
      continue;
    }
    if (typeof catalogProductCode !== "string" || !/^(INT|OUT)_\d+(?:\.\d+)?$/i.test(catalogProductCode)) continue;
    const code = catalogProductCode.toLocaleUpperCase("en-US");
    const lengthSpecification = profile.lengthMm === null
      ? confirmedTdswLengthRange(code, profile.productCategory)
      : String(profile.lengthMm / 1000);
    const existing = grouped.get(code);
    if (existing) {
      existing.profiles.push(profile);
      continue;
    }
    const specification: TdswProductSpecification = {
      id: String(grouped.size + 1),
      productCode: code,
      productName: profile.productName,
      productCategory: profile.productCategory,
      thicknessMm: profile.thicknessMm,
      finishedWidthMm: profile.widthMm,
      overallWidthMm: profile.widthMm,
      lengthOptionsMm: profile.lengthMm === null ? undefined : [profile.lengthMm],
      lengthSpecification,
      woodMaterial: profile.woodSpecies ?? "",
      finishLayer: "",
      treatment: "",
      treatmentOptions: code === "OUT_01.1" ? ["Thermo S"] : [],
      surfaceOptions: [],
      imageCode: null,
      imageSrc: null,
      sourceWorkbook,
      sourceWorkbookSha256: "a".repeat(64),
      sourceWorksheet: "TDSW - TEST",
      sourceRow: grouped.size + 12,
      specificationVersion: "sha256:test",
    };
    grouped.set(code, { specification, profiles: [profile] });
  }
  return [...grouped.values()].flatMap(({ specification, profiles: mappedProfiles }) => {
    const lengthOptions = tdswSpecificationLengthChoices(specification);
    const row = {
      id: BigInt(specification.id!),
      productCode: specification.productCode,
      productName: specification.productName,
      productCategory: specification.productCategory,
      structureType: null,
      thicknessMm: specification.thicknessMm,
      finishedWidthMm: specification.finishedWidthMm,
      overallWidthMm: specification.overallWidthMm,
      lengthSpecification: specification.lengthSpecification,
      lengthOptionsJson: JSON.stringify(lengthOptions),
      woodSpecies: specification.woodMaterial,
      finishLayer: specification.finishLayer,
      treatment: specification.treatment,
      treatmentOptionsJson: JSON.stringify(tdswSupportedTreatments(specification)),
      surfaceOptionsJson: JSON.stringify(specification.surfaceOptions),
      imageCode: specification.imageCode,
      sourceWorkbook: specification.sourceWorkbook!,
      sourceWorkbookSha256: specification.sourceWorkbookSha256!,
      sourceWorksheet: specification.sourceWorksheet,
      sourceRow: specification.sourceRow,
      specificationVersion: specification.specificationVersion!,
      costingMappings: mappedProfiles.flatMap((profile) => {
        const lengths = profile.lengthMm === null ? lengthOptions : [profile.lengthMm];
        return lengths.map((mappedLengthMm) => ({
          productSpecificationId: BigInt(specification.id!),
          productCostingProfileId: profile.id,
          mappedLengthMm,
          finishingOption: profile.finishType === "NONE" ? "UNFINISHED" : "FINISHED",
          effectiveVersion: profile.profileVersion,
          lengthMatchPolicy: profile.lengthMm === null ? "APPROVED_LENGTH_INDEPENDENT" : "EXACT",
          status: "ACTIVE",
          isActive: true,
          productCostingProfile: profile,
        }));
      }),
    };
    if (!state.specificationSurfaceVariants) return [row];
    return state.specificationSurfaceVariants.map((variant, index) => {
      const id = row.id * 100n + BigInt(index + 1);
      return {
        ...row,
        id,
        sourceRow: row.sourceRow + index,
        surfaceOptionsJson: JSON.stringify(variant.options),
        treatmentOptionsJson: JSON.stringify(variant.treatmentOptions ?? JSON.parse(row.treatmentOptionsJson)),
        costingMappings: variant.hasCostingMappings
          ? row.costingMappings.map((mapping) => ({ ...mapping, productSpecificationId: id }))
          : [],
      };
    });
  });
}

function userFor(id: unknown) {
  if (id === 100n) return {
    id: 100n, isActive: true, role: "SALES_STAFF", departmentCode: "SALES", positionLevel: "LEVEL_3",
    identityVersion: 0, mustChangePassword: false, passwordChangedAt: null, managerId: 200n,
  };
  if (id === 200n) return {
    id: 200n, isActive: true, role: "SALES_TEAM_LEAD", departmentCode: "SALES", positionLevel: "LEVEL_2",
    identityVersion: 0, mustChangePassword: false, passwordChangedAt: null, managerId: null,
  };
  return null;
}

const database = {
  user: {
    findUnique: async (args?: Record<string, unknown>) =>
      userFor((args?.where as Record<string, unknown> | undefined)?.id),
    findFirst: async () => ({ id: 200n, role: "SALES_TEAM_LEAD", departmentCode: "SALES", isActive: true }),
  } satisfies DbDelegate,
  systemSetting: {
    findMany: async () => [],
    findUnique: async () => null,
  } satisfies DbDelegate,
  productCostingProfile: {
    findMany: async () => state.profiles,
  } satisfies DbDelegate,
  productSpecification: {
    findMany: async (args?: Record<string, unknown>) => {
      let rows = specificationRowsFromProfiles(state.profiles, state.specificationSourceWorkbook);
      const where = args?.where as Record<string, unknown> | undefined;
      if (typeof where?.sourceWorkbook === "string") {
        rows = rows.filter((row) => row.sourceWorkbook === where.sourceWorkbook);
      }
      const productCodes = (where?.productCode as { in?: string[] } | undefined)?.in;
      if (productCodes) rows = rows.filter((row) => productCodes.includes(row.productCode));
      return rows;
    },
  } satisfies DbDelegate,
  priceBank: {
    findMany: async () => [],
  } satisfies DbDelegate,
  rfqQuotation: {
    findMany: async () => [],
    findUnique: async (args?: Record<string, unknown>) => {
      const id = (args?.where as Record<string, unknown> | undefined)?.id;
      if (id === 600n) return state.revisionQuotation;
      return null;
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (state.createError) {
        const error = state.createError;
        state.createError = null;
        throw error;
      }
      state.createdQuotationData = data;
      return {
        ...data,
        id: 500n,
        rfqCode: data.rfqCode,
        quoteVersion: "v1.0",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      };
    },
  } satisfies DbDelegate,
  rfqStatusLog: { create: async () => ({}) } satisfies DbDelegate,
  rfqNotification: {
    findUnique: async () => null,
    create: async ({ data }: { data: Record<string, unknown> }) => ({ id: 700n, ...data }),
  } satisfies DbDelegate,
  notificationEmailOutbox: { create: async () => ({}), upsert: async () => ({}) } satisfies DbDelegate,
  rfqVersionHistory: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      state.versionHistoryData = data;
      return {};
    },
  } satisfies DbDelegate,
  $transaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
    if (state.reviseError) {
      const error = state.reviseError;
      state.reviseError = null;
      throw error;
    }
    return callback(database);
  },
};

class MockPrismaClient {
  constructor() {
    return database as unknown as MockPrismaClient;
  }
}

class MockPrismaKnownRequestError extends Error {
  code: string;
  meta?: Record<string, unknown>;
  constructor(message: string, options: { code?: string; meta?: Record<string, unknown> } = {}) {
    super(message);
    this.code = options.code ?? "MOCK";
    this.meta = options.meta;
  }
}

const prismaNamespace = {
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
  join: (values: unknown[]) => values,
  raw: (value: string) => value,
  PrismaClientKnownRequestError: MockPrismaKnownRequestError,
};

const moduleMock = mock as unknown as {
  module: (specifier: string, options: { namedExports: Record<string, unknown> }) => unknown;
  restoreAll: () => void;
};
let server: Server | undefined;
let apiBaseUrl = "";
let token = "";
let requestCounter = 0;
let readyProfile: MockProfile;
let engineerOakProfile: MockProfile;
let lengthIndependentProfile: MockProfile;
let readyCase: ReturnType<typeof parseImportEligibilityManifest>["cases"][number];
let goldenCase: {
  expectedUnitPriceVndAtMultiplier1: number;
  expectedFactoryCostVnd: number;
};

before(async () => {
  const secret = "offline-pricing-api-test-secret";
  process.env.JWT_SECRET = secret;
  moduleMock.module("@prisma/client", {
    namedExports: { PrismaClient: MockPrismaClient, Prisma: prismaNamespace },
  });
  moduleMock.module("../services/tdswProductSpecifications", {
    namedExports: {
      getTdswProductSpecifications: async () => {
        throw new Error("Runtime quotation APIs must not read the specification workbook");
      },
    },
  });
  moduleMock.module("../utils/logger", {
    namedExports: {
      logger: {
        info: () => undefined,
        warn: (fields: Record<string, unknown>) => state.logEvents.push(fields),
        error: () => undefined,
      },
    },
  });

  const rawManifest = await readFile("IMPORT_ELIGIBILITY.json", "utf8");
  const manifest = parseImportEligibilityManifest(rawManifest);
  const workbookFiles = await Promise.all(ELIGIBILITY_MANAGED_WORKBOOKS.map(async (filename) => ({
    filename,
    buffer: await readFile(sourceWorkbookPath(filename)),
  })));
  const parsed = await parseCostingWorkbooks(workbookFiles);
  readyCase = manifest.cases.find((item) => item.readiness === "READY" && item.specification.lengthMm !== null)!;
  assert.ok(readyCase);
  readyProfile = {
    ...parsed.profiles.find((profile) =>
      profile.profileCode === readyCase.profileCode && profile.profileVersion === readyCase.profileVersion)!,
    id: 1n,
  };
  engineerOakProfile = {
    ...parsed.profiles.find((profile) =>
      profile.profileCode === "WB-2D535A0C7D3774E4" && profile.profileVersion === "workbook_3012")!,
    id: 3n,
  };
  const parsedLengthIndependentProfile = parsed.profiles.find((profile) => {
    const metadata = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
    return metadata.catalogProductCode === "OUT_01.1" && profile.lengthMm === null;
  });
  assert.ok(parsedLengthIndependentProfile);
  lengthIndependentProfile = { ...parsedLengthIndependentProfile, id: 5n };
  assert.ok(engineerOakProfile.profileCode);
  assert.ok(readyProfile.profileCode);
  const golden = JSON.parse(await readFile("GOLDEN_TEST_CASES.json", "utf8")) as {
    cases: Array<{
      profileCode: string;
      profileVersion: string;
      expectedUnitPriceVndAtMultiplier1: number;
      expectedFactoryCostVnd: number;
    }>;
  };
  goldenCase = golden.cases.find((item) =>
    item.profileCode === readyCase.profileCode && item.profileVersion === readyCase.profileVersion)!;
  assert.ok(goldenCase);
  state.profiles = [readyProfile];

  const { default: quotationsRouter } = await import("../routes/quotations");
  const { default: salesApiRouter } = await import("../routes/salesApi");
  const app = express();
  app.set("json replacer", bigintJsonReplacer);
  app.use(express.json());
  app.use(quotationsRouter);
  app.use("/api/rfq", salesApiRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  apiBaseUrl = `http://127.0.0.1:${address.port}`;
  token = sign({
    userId: "100",
    role: "SALES_STAFF",
    departmentCode: "SALES",
    positionLevel: "LEVEL_3",
    identityVersion: 0,
  }, secret, { expiresIn: "5m" });
});

after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
  moduleMock.restoreAll();
});

function itemForProfile(profile: MockProfile) {
  const bomMetadata = JSON.parse(profile.bomJson) as { catalogProductCode?: unknown };
  return {
    id: "line-1",
    profileCode: profile.profileCode,
    profileVersion: profile.profileVersion,
    ...(typeof bomMetadata.catalogProductCode === "string" && /^(INT|OUT)_/i.test(bomMetadata.catalogProductCode)
      ? { specificationCode: bomMetadata.catalogProductCode }
      : {}),
    productCategory: profile.productCategory,
    woodSpecies: profile.woodSpecies ?? "",
    structureType: profile.structureType ?? "",
    coreMaterial: "",
    ...(profile.thicknessMm !== null && profile.widthMm !== null && profile.lengthMm !== null
      ? { specificationDimensions: {
        thicknessMm: profile.thicknessMm,
        widthMm: profile.widthMm,
        lengthMm: profile.lengthMm,
      } }
      : profile.thicknessMm !== null && profile.widthMm !== null && profile.profileCode === lengthIndependentProfile?.profileCode
        ? { specificationDimensions: {
          thicknessMm: profile.thicknessMm,
          widthMm: profile.widthMm,
          lengthMm: 3_000,
        } }
      : {}),
    quantity: 12,
    quantityUnit: profile.unit!,
    multiplier: 1,
    lineDiscountPercent: 0,
    finishingOption: profile.finishType === "NONE" ? "UNFINISHED" : "FINISHED",
    subFramePackage: "NONE",
  };
}

async function getJson(path: string) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return { response, payload: await response.json() as Record<string, unknown> };
}

async function postJson(path: string, body: Record<string, unknown>) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "x-idempotency-key": `offline-${path.slice(1).replaceAll("/", "-")}-${++requestCounter}`,
    },
    body: JSON.stringify(body),
  });
  return { response, payload: await response.json() as Record<string, unknown> };
}

test("product specifications are returned from the SQL specification catalog", async () => {
  state.profiles = [engineerOakProfile];
  const { response, payload } = await getJson("/product-profiles");
  assert.equal(response.status, 200);
  const specifications = payload.specifications as Array<Record<string, unknown>>;
  const oak = specifications.find((specification) => specification.productCode === "INT_04.4");
  assert.ok(oak);
  assert.equal(oak.productName, "Sàn Engineer Oak");
  assert.equal(oak.thicknessMm, 18);
  assert.equal(oak.finishedWidthMm, 115);
  assert.deepEqual(oak.lengthSpecification, "1.5");
  assert.equal(oak.sourceWorkbook, state.specificationSourceWorkbook);
});

test("Sales calculation resolves the exact Engineer Oak profile and database price", async () => {
  state.profiles = [engineerOakProfile];
  const { response, payload } = await postJson("/calculate", {
    items: [{ ...itemForProfile(engineerOakProfile), productCode: "OUT_99.9" }],
    salesMultiplier: 1,
    orderDiscountPercent: 0,
    vatRate: 0.08,
  });
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.status, "CALCULATED");
  const items = payload.items as Array<Record<string, unknown>>;
  assert.equal(items[0].profileCode, "WB-2D535A0C7D3774E4");
  assert.equal(items[0].profileVersion, "workbook_3012");
  assert.equal(items[0].baseUnitPrice, 1_738_000);
  assert.equal(items[0].quantityUnit, "M2");
  assert.equal(items[0].productCode, "INT_04.4", "catalog product code must come from the selected SQL profile");
});

test("valid surfaces across treatments share SQL price mapping and missing application metadata does not block pricing", async () => {
  state.profiles = [engineerOakProfile];
  state.specificationSurfaceVariants = [
    { options: ["Cào cước"], hasCostingMappings: true, treatmentOptions: ["Thermo S"] },
    { options: ["Tự nhiên"], hasCostingMappings: false, treatmentOptions: ["Thermo D"] },
  ];
  try {
    const results = [];
    for (const surfaceFinish of ["Cào cước", "Tự nhiên"]) {
      const { response, payload } = await postJson("/calculate", {
        items: [{
          ...itemForProfile(engineerOakProfile),
          treatmentOption: "Thermo S",
          surfaceFinish,
          productApplication: "ignored",
        }],
        salesMultiplier: 1,
        vatRate: 0.08,
      });
      assert.equal(response.status, 200, JSON.stringify(payload));
      const items = payload.items as Array<Record<string, unknown>>;
      assert.equal(items[0].surfaceFinish, surfaceFinish);
      assert.equal("productApplication" in items[0], false);
      assert.equal(
        "application" in (items[0].productSpecificationSnapshot as Record<string, unknown>),
        false,
      );
      results.push({ profileCode: items[0].profileCode, baseUnitPrice: items[0].baseUnitPrice });
    }
    const { response, payload } = await postJson("/calculate", {
      items: [{ ...itemForProfile(engineerOakProfile), treatmentOption: "Thermo S" }],
      salesMultiplier: 1,
      vatRate: 0.08,
    });
    assert.equal(response.status, 200, JSON.stringify(payload));
    const items = payload.items as Array<Record<string, unknown>>;
    assert.equal(items[0].surfaceFinish, undefined);
    results.push({ profileCode: items[0].profileCode, baseUnitPrice: items[0].baseUnitPrice });
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(results[0], results[2]);
  } finally {
    state.specificationSurfaceVariants = null;
  }
});

test("a specification code that does not map to the selected SQL profile is UNCONFIGURED", async () => {
  state.profiles = [engineerOakProfile];
  const { response, payload } = await postJson("/calculate", {
    items: [{ ...itemForProfile(engineerOakProfile), specificationCode: "INT_99.9" }],
    salesMultiplier: 1,
    vatRate: 0.08,
  });
  assert.equal(response.status, 422);
  assert.equal(payload.status, "UNCONFIGURED");
  assert.equal(payload.isCalculated, false);
});

test("the confirmed OUT_01.1 length-independent profile accepts only its approved range", async () => {
  state.profiles = [lengthIndependentProfile];
  const profileItem = itemForProfile(lengthIndependentProfile);
  const item = {
    ...profileItem,
    specificationCode: "OUT_01.1",
    treatmentOption: "Thermo S",
    customDimensions: {
      thicknessMm: lengthIndependentProfile.thicknessMm!,
      widthMm: lengthIndependentProfile.widthMm!,
      lengthMm: 3_000,
    },
  };
  const allowed = await postJson("/calculate", { items: [item], salesMultiplier: 1, vatRate: 0.08 });
  assert.equal(allowed.response.status, 200, JSON.stringify(allowed.payload));
  assert.equal(allowed.payload.status, "CALCULATED");

  const outsideRange = await postJson("/calculate", {
    items: [{ ...item, customDimensions: { ...item.customDimensions, lengthMm: 7_000 } }],
    salesMultiplier: 1,
    vatRate: 0.08,
  });
  assert.equal(outsideRange.response.status, 422);
  assert.equal(outsideRange.payload.status, "UNCONFIGURED");
});

test("calculate API resolves a READY profile and returns the Golden Test prices", async () => {
  state.profiles = [readyProfile];
  const { response, payload } = await postJson("/calculate", {
    items: [itemForProfile(readyProfile)],
    salesMultiplier: 1,
    orderDiscountPercent: 0,
    vatRate: 0.08,
  });
  assert.equal(response.status, 200);
  assert.equal(payload.status, "CALCULATED");
  assert.equal(payload.isCalculated, true);
  const items = payload.items as Array<Record<string, unknown>>;
  assert.equal(items.length, 1);
  assert.equal(items[0].profileCode, readyProfile.profileCode);
  assert.equal(items[0].profileVersion, readyProfile.profileVersion);
  assert.equal(items[0].baseUnitPrice, goldenCase.expectedUnitPriceVndAtMultiplier1, JSON.stringify(items[0]));
  assert.equal("factoryCostVnd" in items[0], false, "Sales pricing API must keep internal factory costs masked");
});

test("ambiguous profile versions return AMBIGUOUS_PROFILE instead of selecting one", async () => {
  state.profiles = [readyProfile, { ...readyProfile, id: 4n }];
  const { response, payload } = await postJson("/calculate", {
    items: [{ ...itemForProfile(readyProfile), profileVersion: undefined }],
    salesMultiplier: 1,
    vatRate: 0.08,
  });
  assert.equal(response.status, 422);
  assert.equal(payload.status, "AMBIGUOUS_PROFILE");
  assert.equal(payload.isCalculated, false);
});

test("legacy PriceBank calculation route is disabled", async () => {
  const { response, payload } = await postJson("/api/rfq/calculate", {});
  assert.equal(response.status, 410);
  assert.match(String(payload.error), /legacy pricing route is disabled/i);

  const legacyQuotationCalculation = await postJson("/calculate", { lookupFromCatalog: true });
  assert.equal(legacyQuotationCalculation.response.status, 410);
  assert.match(String(legacyQuotationCalculation.payload.error), /legacy catalog pricing is disabled/i);

  state.createdQuotationData = null;
  const legacyQuotationCreate = await postJson("/create", {
    lookupFromCatalog: true,
    customerName: "Legacy route isolation test",
  });
  assert.equal(legacyQuotationCreate.response.status, 410);
  assert.equal(state.createdQuotationData, null);
});

test("create API recalculates from the mock database and stores price, BOM, and cost snapshots", async () => {
  state.profiles = [readyProfile];
  state.createdQuotationData = null;
  state.versionHistoryData = null;
  const { response, payload } = await postJson("/create", {
    customerName: "Offline API pricing test",
    items: [{ ...itemForProfile(readyProfile), productCode: "OUT_99.9" }],
    salesMultiplier: 1,
    orderDiscountPercent: 0,
    vatRate: 0.08,
    status: "CALCULATED",
    isCalculated: true,
    proposedPriceVnd: 1,
  });
  assert.equal(response.status, 201, JSON.stringify(payload));
  const createdQuotation = getCreatedQuotationData();
  assert.ok(createdQuotation);
  assert.equal(createdQuotation.proposedPriceVnd, goldenCase.expectedUnitPriceVndAtMultiplier1 * 12);
  const quotationSnapshot = JSON.parse(String(createdQuotation.costingProfileSnapshotJson)) as {
    metadata: { multiItemQuote: { items: Array<Record<string, unknown>> } };
  };
  const savedItem = quotationSnapshot.metadata.multiItemQuote.items[0];
  assert.equal(savedItem.profileCode, readyProfile.profileCode);
  assert.equal(savedItem.profileVersion, readyProfile.profileVersion);
  assert.equal(savedItem.baseUnitPrice, goldenCase.expectedUnitPriceVndAtMultiplier1);
  assert.equal(savedItem.productCode, JSON.parse(readyProfile.bomJson).catalogProductCode);
  assert.equal(savedItem.directMaterialCostVnd, goldenCase.expectedFactoryCostVnd);
  assert.ok(typeof savedItem.factoryCostVnd === "number"
    && savedItem.factoryCostVnd > (savedItem.directMaterialCostVnd as number));
  const bomCreate = createdQuotation.bomItems as { create?: unknown[] } | undefined;
  const costCreate = createdQuotation.costBreakdown as { create?: Record<string, unknown> } | undefined;
  assert.ok((bomCreate?.create?.length ?? 0) > 0);
  assert.equal(
    createdQuotation.calculatedFactoryCost,
    costCreate?.create?.totalFactoryCostVnd,
    "quotation and cost breakdown must store the same factory cost",
  );
  assert.equal(
    costCreate?.create?.totalDirectMaterialCostVnd,
    goldenCase.expectedFactoryCostVnd * 12,
    "the Excel expected cost is the direct-material basis before factory labor and overhead",
  );
  const versionHistory = getVersionHistoryData();
  assert.ok(versionHistory);
  const versionSnapshot = JSON.parse(String(versionHistory.snapshotJson)) as {
    metadata: { multiItemQuote: { items: Array<Record<string, unknown>> } };
  };
  assert.equal(versionSnapshot.metadata.multiItemQuote.items[0].profileCode, readyProfile.profileCode);
});

test("quotation create resolves the SQL specification mapping and snapshots its source and price", async () => {
  state.profiles = [engineerOakProfile];
  state.createdQuotationData = null;
  state.versionHistoryData = null;
  const { response, payload } = await postJson("/create", {
    customerName: "SQL specification snapshot test",
    items: [{
      ...itemForProfile(engineerOakProfile),
      profileCode: "WB-UNTRUSTED",
      profileVersion: "untrusted-version",
      productCode: "OUT_99.9",
      proposedPriceVnd: 1,
      baseUnitPrice: 1,
    }],
    orderDiscountPercent: 0,
    vatRate: 0.08,
  });
  assert.equal(response.status, 201, JSON.stringify(payload));
  const createdQuotation = getCreatedQuotationData();
  assert.ok(createdQuotation);
  const saved = JSON.parse(String(createdQuotation.costingProfileSnapshotJson)) as {
    metadata: { multiItemQuote: { items: Array<Record<string, unknown>> } };
  };
  const item = saved.metadata.multiItemQuote.items[0];
  assert.equal(item.profileCode, engineerOakProfile.profileCode);
  assert.equal(item.profileVersion, engineerOakProfile.profileVersion);
  assert.equal(item.baseUnitPrice, 1_738_000);
  assert.equal(item.productCode, "INT_04.4");
  assert.equal((item.productSpecificationSnapshot as Record<string, unknown>).productCode, "INT_04.4");
  assert.equal(
    (item.productSpecificationSnapshot as Record<string, unknown>).sourceWorkbook,
    state.specificationSourceWorkbook,
  );
});

test("create identifies the rejected discount actor foreign key", async () => {
  state.profiles = [engineerOakProfile];
  state.createdQuotationData = null;
  state.logEvents.length = 0;
  state.createError = new MockPrismaKnownRequestError("Foreign key constraint failed", {
    code: "P2003",
    meta: { field_name: "dbo.RfqDiscountAudit_actorUserId_fkey" },
  });
  const { response, payload } = await postJson("/create", {
    customerName: "Offline foreign-key diagnostic test",
    items: [itemForProfile(engineerOakProfile)],
    orderDiscountPercent: 0,
    vatRate: 0.08,
  });

  assert.equal(response.status, 409, JSON.stringify(payload));
  assert.equal(payload.error, "Tài khoản thực hiện điều chỉnh giá không còn hợp lệ. Vui lòng đăng nhập lại.");
  assert.equal(payload.code, "QUOTATION_REFERENCE_STALE_DISCOUNT_ACTOR");
  assert.equal(state.createdQuotationData, null);
  const logged = state.logEvents[0];
  assert.equal(logged.event, "RFQ_CREATE_FOREIGN_KEY_REJECTED");
  assert.equal(logged.actorUserId, "100");
  assert.equal(logged.fieldName, "dbo.RfqDiscountAudit_actorUserId_fkey");
  assert.deepEqual(logged.prismaMeta, { field_name: "dbo.RfqDiscountAudit_actorUserId_fkey" });
  assert.equal(logged.model, "RfqQuotation");
  assert.equal(logged.operation, "create");
  assert.equal(logged.foreignKeyKind, "DISCOUNT_ACTOR");
});

test("create identifies stale costing profile foreign key", async () => {
  state.profiles = [engineerOakProfile];
  state.createdQuotationData = null;
  state.logEvents.length = 0;
  state.createError = new MockPrismaKnownRequestError("Foreign key constraint failed", {
    code: "P2003",
    meta: { field_name: "RfqQuotation_costingProfileId_fkey" },
  });
  const { response, payload } = await postJson("/create", {
    customerName: "Offline stale-profile diagnostic test",
    items: [itemForProfile(engineerOakProfile)],
    orderDiscountPercent: 0,
    vatRate: 0.08,
  });

  assert.equal(response.status, 409);
  assert.equal(payload.error, "Profile tính giá đã thay đổi hoặc không còn tồn tại. Vui lòng tải lại danh mục và tính lại.");
  assert.equal(payload.code, "QUOTATION_REFERENCE_STALE_COSTING_PROFILE");
  assert.equal(state.createdQuotationData, null);
  assert.equal(state.logEvents[0].foreignKeyKind, "COSTING_PROFILE");
});

test("create identifies order discount check constraint and preserves negative markup", async () => {
  state.profiles = [engineerOakProfile];
  state.createdQuotationData = null;
  state.logEvents.length = 0;
  state.createError = new MockPrismaKnownRequestError("Check constraint failed", {
    code: "P2003",
    meta: {
      modelName: "RfqQuotation",
      constraint: "RfqQuotation_orderDiscountPercent_ck",
    },
  });
  const { response, payload } = await postJson("/create", {
    customerName: "Offline order-markup diagnostic test",
    items: [itemForProfile(engineerOakProfile)],
    orderDiscountPercent: -5,
    vatRate: 0.08,
  });

  assert.equal(response.status, 409);
  assert.equal(payload.error, "Hệ số điều chỉnh toàn đơn không hợp lệ. Hệ số phải lớn hơn 0 và điều chỉnh trước thuế phải nhỏ hơn 100%.");
  assert.equal(payload.code, "QUOTATION_REFERENCE_STALE_ORDER_DISCOUNT_PERCENT");
  assert.equal(state.createdQuotationData, null);
  assert.equal(state.logEvents[0].foreignKeyKind, "ORDER_DISCOUNT_PERCENT");
  assert.equal(state.logEvents[0].orderDiscountPercent, -5);
  assert.equal(state.logEvents[0].transactionStep, "Prisma transaction");
});

test("revise identifies P2003 foreign key and transaction operation", async () => {
  state.profiles = [engineerOakProfile];
  state.logEvents.length = 0;
  const previousItem = {
    ...itemForProfile(engineerOakProfile),
    productFamily: engineerOakProfile.productCategory,
    quotedUnitPrice: 1_738_000,
  };
  state.revisionQuotation = {
    id: 600n,
    rfqCode: "TDSW-2026-E2E600",
    quoteVersion: "v1.0",
    approvalStatus: "PENDING_SALES_MGR",
    dealStatus: null,
    isLocked: false,
    createdByUserId: 100n,
    createdBy: { departmentCode: "SALES", role: "SALES_STAFF", managerId: 200n },
    salesMultiplier: 1,
    orderDiscountPercent: 0,
    discountReason: null,
    customerNotes: null,
    internalNotes: null,
    costingProfileCode: engineerOakProfile.profileCode,
    costingProfileSnapshotJson: JSON.stringify({
      metadata: { multiItemQuote: {
        schemaVersion: 1,
        vatRate: 0.08,
        orderDiscountPercent: 0,
        orderDiscountAmountVnd: 0,
        subtotalVnd: 20_856_000,
        vatVnd: 1_668_480,
        grandTotalVnd: 22_524_480,
        items: [previousItem],
      } },
      multiItemQuote: {
        schemaVersion: 1,
        vatRate: 0.08,
        orderDiscountPercent: 0,
        orderDiscountAmountVnd: 0,
        subtotalVnd: 20_856_000,
        vatVnd: 1_668_480,
        grandTotalVnd: 22_524_480,
        items: [previousItem],
      },
    }),
    bomItems: [],
    costBreakdown: null,
  };
  state.reviseError = new MockPrismaKnownRequestError("Foreign key constraint failed", {
    code: "P2003",
    meta: { field_name: "RfqQuotation_assignedManagerId_fkey" },
  });

  const { response, payload } = await postJson("/600/revise", {
    customerName: "E2E stale approver test",
    revisionReason: "Controlled P2003 revision probe",
    items: [itemForProfile(engineerOakProfile)],
    salesMultiplier: 1,
    orderDiscountPercent: 0,
    vatRate: 0.08,
  });

  assert.equal(response.status, 409, JSON.stringify(payload));
  assert.equal(payload.error, "Người duyệt hoặc trưởng nhóm đã thay đổi. Vui lòng tải lại trang và chọn lại.");
  assert.equal(payload.code, "QUOTATION_REFERENCE_STALE_ASSIGNED_MANAGER");
  const logged = state.logEvents[0];
  assert.equal(logged.event, "RFQ_REVISION_FOREIGN_KEY_REJECTED");
  assert.equal(logged.fieldName, "RfqQuotation_assignedManagerId_fkey");
  assert.equal(logged.operation, "revise");
  assert.equal(logged.foreignKeyKind, "ASSIGNED_MANAGER");
});

test("BLOCKED and missing profiles return UNCONFIGURED without saving or creating a price", async () => {
  const manifest = parseImportEligibilityManifest(await readFile("IMPORT_ELIGIBILITY.json", "utf8"));
  const blockedCase = manifest.cases.find((item) => item.readiness === "BLOCKED")!;
  const parsed = await parseCostingWorkbooks(await Promise.all(ELIGIBILITY_MANAGED_WORKBOOKS.map(async (filename) => ({
    filename,
    buffer: await readFile(sourceWorkbookPath(filename)),
  }))));
  const blockedProfile = {
    ...parsed.profiles.find((profile) =>
      profile.profileCode === blockedCase.profileCode && profile.profileVersion === blockedCase.profileVersion)!,
    id: 2n,
  };
  state.profiles = [blockedProfile];
  state.createdQuotationData = null;
  const blocked = await postJson("/calculate", {
    items: [itemForProfile(blockedProfile)],
    salesMultiplier: 1,
    vatRate: 0.08,
  });
  assert.equal(blocked.response.status, 422, JSON.stringify(blocked.payload));
  assert.equal(blocked.payload.status, "UNCONFIGURED");
  assert.equal(blocked.payload.isCalculated, false);

  state.profiles = [blockedProfile];
  const blockedCreate = await postJson("/create", {
    customerName: "Offline blocked profile create test",
    items: [itemForProfile(blockedProfile)],
    salesMultiplier: 1,
    isCalculated: true,
    status: "CALCULATED",
    proposedPriceVnd: 1,
  });
  assert.equal(blockedCreate.response.status, 422, JSON.stringify(blockedCreate.payload));
  assert.equal(blockedCreate.payload.status, "UNCONFIGURED");
  assert.equal(blockedCreate.payload.isCalculated, false);
  assert.equal(state.createdQuotationData, null);

  state.profiles = [];
  const missing = await postJson("/create", {
    customerName: "Offline blocked profile test",
    items: [itemForProfile(readyProfile)],
    salesMultiplier: 1,
    vatRate: 0.08,
  });
  assert.equal(missing.response.status, 422, JSON.stringify(missing.payload));
  assert.equal(missing.payload.status, "UNCONFIGURED");
  assert.equal(missing.payload.isCalculated, false);
  assert.equal(state.createdQuotationData, null);
});
