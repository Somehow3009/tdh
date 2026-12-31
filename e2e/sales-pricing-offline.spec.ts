import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  ELIGIBILITY_MANAGED_WORKBOOKS,
  parseImportEligibilityManifest,
} from "../src/server/services/importEligibility";
import { parseCostingWorkbooks, type ImportedCostingProfile } from "../src/server/services/costingWorkbook";
import { getTdswProductSpecifications } from "../src/server/services/tdswProductSpecifications";
import { sourceWorkbookPath } from "../src/server/services/sourceWorkbookPaths";

type OfflineFixture = {
  profile: ImportedCostingProfile & {
    catalogProductCode: string;
    coreMaterial: string;
    isConfigured: true;
    isSelectable: true;
  };
  specification: Awaited<ReturnType<typeof getTdswProductSpecifications>>[number];
  specificationOptions: Awaited<ReturnType<typeof getTdswProductSpecifications>>;
  unitPriceVnd: number;
};

function withTwoFinishingOptions(fixture: OfflineFixture): OfflineFixture {
  const sourceMapping = fixture.specification.costingProfiles?.[0];
  assert.ok(sourceMapping, "Expected the selected SQL specification to have a costing mapping");
  const costingProfiles = [
    { ...sourceMapping, finishingOption: "UNFINISHED" as const },
    { ...sourceMapping, finishingOption: "FINISHED" as const },
  ];
  const specification = { ...fixture.specification, costingProfiles };
  return {
    ...fixture,
    specification,
    specificationOptions: fixture.specificationOptions.map((option) =>
      option.productCode === specification.productCode ? { ...option, costingProfiles } : option),
  };
}

function withSurfacePriceVariant(fixture: OfflineFixture): OfflineFixture {
  const mappedSpecification = {
    ...fixture.specification,
    surfaceOptions: ["Cào cước"],
  };
  const selectedSurfaceWithoutOwnMapping = {
    ...fixture.specification,
    surfaceOptions: ["Tự nhiên"],
    costingProfiles: [],
  };
  return {
    ...fixture,
    specification: selectedSurfaceWithoutOwnMapping,
    specificationOptions: [
      ...fixture.specificationOptions.filter((option) => option.productCode !== fixture.specification.productCode),
      selectedSurfaceWithoutOwnMapping,
      mappedSpecification,
    ],
  };
}

function withSingleChoiceSpecification(fixture: OfflineFixture): OfflineFixture {
  const specification = {
    ...fixture.specification,
    thicknessMm: fixture.profile.thicknessMm,
    finishedWidthMm: fixture.profile.widthMm,
    overallWidthMm: fixture.profile.widthMm,
    lengthOptionsMm: [fixture.profile.lengthMm ?? 1_200],
    treatment: "Thermo S",
    treatmentOptions: ["Thermo S"],
    surfaceOptions: [fixture.specification.surfaceOptions[0] ?? "Cào cước"],
  };
  return { ...fixture, specification, specificationOptions: [specification] };
}

function withTreatmentSpecificSurfaces(fixture: OfflineFixture): OfflineFixture {
  const singleChoiceFixture = withSingleChoiceSpecification(fixture);
  const mappedSpecification = {
    ...singleChoiceFixture.specification,
    treatment: "Thermo S",
    treatmentOptions: ["Thermo S"],
    surfaceOptions: ["Cào cước"],
  };
  const otherTreatmentSpecification = {
    ...singleChoiceFixture.specification,
    treatment: "Thermo D",
    treatmentOptions: ["Thermo D"],
    surfaceOptions: ["Tự nhiên"],
    costingProfiles: [],
  };
  return {
    ...singleChoiceFixture,
    specification: mappedSpecification,
    specificationOptions: [mappedSpecification, otherTreatmentSpecification],
  };
}

async function loadFixture(): Promise<OfflineFixture> {
  const manifest = parseImportEligibilityManifest(await readFile("IMPORT_ELIGIBILITY.json", "utf8"));
  const workbookFiles = await Promise.all(ELIGIBILITY_MANAGED_WORKBOOKS.map(async (filename) => ({
    filename,
    buffer: await readFile(sourceWorkbookPath(filename)),
  })));
  const parsed = await parseCostingWorkbooks(workbookFiles);
  const golden = JSON.parse(await readFile("GOLDEN_TEST_CASES.json", "utf8")) as {
    cases: Array<{
      profileCode: string;
      profileVersion: string;
      expectedUnitPriceVndAtMultiplier1: number;
      expectedFactoryCostVnd: number;
    }>;
  };
  const selectedCase = manifest.cases.find((item) =>
    item.readiness === "READY"
    && item.productCode === "INT_04.7"
    && item.specification.lengthMm === 1_200);
  assert.ok(selectedCase, "Expected READY Sales fixture INT_04.7, length 1200 mm");
  const sourceProfile = parsed.profiles.find((item) =>
    item.profileCode === selectedCase.profileCode && item.profileVersion === selectedCase.profileVersion);
  assert.ok(sourceProfile, "Golden fixture must have a parsed source profile");
  const goldenCase = golden.cases.find((item) =>
    item.profileCode === selectedCase.profileCode && item.profileVersion === selectedCase.profileVersion);
  assert.ok(goldenCase, "Golden fixture must have independent expected values");
  const allSpecifications = await getTdswProductSpecifications();
  const sourceSpecification = allSpecifications.find((item) => item.productCode === selectedCase.productCode);
  assert.ok(sourceSpecification, "Sales fixture must exist in the source product specification catalog");
  const specificationOptions = allSpecifications
    .filter((item) => item.productName === sourceSpecification.productName)
    .map((item) => item.productCode === selectedCase.productCode
      ? {
        ...item,
        costingProfiles: [{
          profileCode: selectedCase.profileCode,
          profileVersion: selectedCase.profileVersion,
          finishingOption: selectedCase.finishingOption,
          mappedLengthMm: selectedCase.specification.lengthMm!,
          lengthMatchPolicy: "EXACT" as const,
        }],
      }
      : item);
  const specification = specificationOptions.find((item) => item.productCode === selectedCase.productCode);
  assert.ok(specification, "Sales fixture must exist in the SQL-backed specification response");
  assert.ok(specificationOptions.some((item) => item.productCode === "INT_04.7"));
  assert.equal(sourceProfile.thicknessMm, specification.thicknessMm);
  assert.ok(sourceProfile.widthMm === specification.finishedWidthMm
    || sourceProfile.widthMm === specification.overallWidthMm);
  assert.equal(sourceProfile.lengthMm, selectedCase.specification.lengthMm);

  return {
    profile: {
      ...sourceProfile,
      catalogProductCode: selectedCase.productCode,
      coreMaterial: "Thermo S",
      isConfigured: true,
      isSelectable: true,
    },
    specification,
    specificationOptions,
    unitPriceVnd: goldenCase.expectedUnitPriceVndAtMultiplier1,
  };
}

function jwtForOfflineUi(): string {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1_000) + 60 * 60 }))
    .toString("base64url");
  return `e30.${payload}.offline-signature`;
}

function vnd(value: number): string {
  return new Intl.NumberFormat("vi-VN").format(value);
}

async function prepareSession(page: Page) {
  await page.addInitScript((token: string) => {
    sessionStorage.setItem("tdh_access_token", token);
    sessionStorage.setItem("tdh_user", JSON.stringify({
      id: "100",
      username: "offline-sales",
      fullName: "Offline Sales",
      role: "SALES_STAFF",
      departmentCode: "SALES",
      positionLevel: "LEVEL_3",
    }));
  }, jwtForOfflineUi());
}

async function mockSalesApi(
  page: Page,
  fixture: OfflineFixture,
  calculateStatus: "CALCULATED" | "UNCONFIGURED",
  requests: Array<{ path: string; body: Record<string, unknown> }>,
) {
  await page.route("**/api/v1/**", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const body = request.method() === "POST"
      ? request.postDataJSON() as Record<string, unknown>
      : {};

    if (path.endsWith("/product-profiles")) {
      await route.fulfill({ json: { profiles: [fixture.profile], specifications: fixture.specificationOptions } });
      return;
    }
    if (path.endsWith("/currency-rate")) {
      await route.fulfill({ json: { exchangeRateUsd: 26_000 } });
      return;
    }
    if (path.endsWith("/terms-presets")) {
      await route.fulfill({
        json: {
          systemDefault: {
            id: "SYSTEM_DEFAULT",
            name: "Offline default",
            terms: {
              transportTerms: "",
              progressTerms: "",
              paymentTerms: "",
              deposit1Percent: 50,
              deposit2Percent: 50,
              deposit3Percent: null,
              quoteValidityDays: 30,
              advanceGuaranteeTerms: "",
              otherTerms: [],
              paymentTermsEnabled: true,
            },
          },
          personalPresets: [],
          preferredPresetId: null,
        },
      });
      return;
    }
    if (path.endsWith("/quotations/calculate")) {
      requests.push({ path, body });
      if (calculateStatus === "UNCONFIGURED") {
        await route.fulfill({
          status: 422,
          json: { status: "UNCONFIGURED", isCalculated: false, message: "No active costing profile is available." },
        });
        return;
      }

      const requestItems = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
      const item = requestItems[0] ?? {};
      if (item.profileCode !== fixture.profile.profileCode) {
        await route.fulfill({
          status: 422,
          json: { status: "UNCONFIGURED", isCalculated: false, message: "No exact READY profile was selected." },
        });
        return;
      }
      const quantity = Number(item.quantity ?? 12);
      const subtotal = fixture.unitPriceVnd * quantity;
      const vat = Math.round(subtotal * 0.08);
      await route.fulfill({
        json: {
          status: "CALCULATED",
          isCalculated: true,
          isDemo: false,
          baseTargetPriceVnd: fixture.unitPriceVnd,
          proposedPriceVnd: fixture.unitPriceVnd,
          subtotalVnd: subtotal,
          vatRate: 0.08,
          vatVnd: vat,
          grandTotalVnd: subtotal + vat,
          items: [{
            ...item,
            id: "offline-line-1",
            profileCode: fixture.profile.profileCode,
            profileVersion: fixture.profile.profileVersion,
            productFamily: fixture.profile.productCategory,
            productSpec: `${fixture.profile.thicknessMm} x ${fixture.profile.widthMm} x ${fixture.profile.lengthMm} mm`,
            finishingOption: "FINISHED",
            quantity,
            quantityUnit: fixture.profile.unit,
            baseUnitPrice: fixture.unitPriceVnd,
            quotedUnitPrice: fixture.unitPriceVnd,
            subtotalAmountVnd: subtotal,
          }],
        },
      });
      return;
    }
    if (path.endsWith("/quotations/create")) {
      requests.push({ path, body });
      const manual = body.manualReviewRequest === true;
      await route.fulfill({
        status: 201,
        json: manual
          ? {
            id: "offline-manual-1",
            rfqCode: "OFFLINE-MANUAL-001",
            status: "UNCONFIGURED",
            approvalStatus: "PENDING_TECHNICAL",
            isCalculated: false,
          }
          : {
            id: "offline-quotation-1",
            rfqCode: "OFFLINE-QUOTE-001",
            quoteVersion: "v1.0",
            status: "CALCULATED",
            approvalStatus: "PENDING_SALES_MGR",
            isCalculated: true,
            isDemo: false,
            baseTargetPriceVnd: fixture.unitPriceVnd,
            proposedPriceVnd: fixture.unitPriceVnd,
            items: [{
              id: "offline-line-1",
              profileCode: fixture.profile.profileCode,
              quantity: 12,
              quantityUnit: fixture.profile.unit,
              baseUnitPrice: fixture.unitPriceVnd,
              quotedUnitPrice: fixture.unitPriceVnd,
              subtotalAmountVnd: fixture.unitPriceVnd * 12,
              finishingOption: "FINISHED",
            }],
          },
      });
      return;
    }

    await route.fulfill({ json: {} });
  });
}

async function fillSalesForm(page: Page, fixture: OfflineFixture, selectSurface = true) {
  await page.goto("/sales");
  const form = page.locator("main form").first();
  await expect(form.getByLabel("Tên khách hàng")).toBeVisible();
  await form.getByLabel("Tên khách hàng").fill("Offline pricing validation");
  const direction = form.getByLabel("Chủng loại");
  await direction.selectOption("INDOOR");
  await expect(form.getByText(fixture.specification.productName, { exact: true })).toBeVisible();
  const specificationCodeSelect = form.locator('select[aria-label="Mã quy cách"]');
  if (await specificationCodeSelect.count()) {
    await specificationCodeSelect.selectOption(fixture.specification.productCode);
  } else {
    await expect(form.getByText(fixture.specification.productCode, { exact: true })).toBeVisible();
  }
  const length = form.getByLabel("Chiều dài (m)");
  await expect(length).toBeVisible();
  const lengthOptions = await length.locator("option").evaluateAll((options) =>
    options.map((option) => ({ value: (option as HTMLOptionElement).value, label: option.textContent?.trim() ?? "" })));
  const desiredLength = lengthOptions.find((option) => /1[.,]2/.test(option.label));
  assert.ok(desiredLength, "Sales should offer the source-confirmed 1.2 m length");
  await length.selectOption(desiredLength.value);

  const quantity = form.locator("label").filter({ hasText: /Diện tích \(|Số lượng/ }).locator('input[type="number"]').first();
  await quantity.fill("12");
  if (selectSurface) {
    if (fixture.specification.surfaceOptions.length > 0) {
      const surfaceSelect = form.locator("label").filter({ hasText: "Hoàn thiện · Bề mặt" }).locator("select");
      if (await surfaceSelect.count()) {
        await surfaceSelect.selectOption(fixture.specification.surfaceOptions[0]);
      }
    }
  }
  return form;
}

test("Sales uses the READY workbook profile and Golden price, then sends a commercial save request", async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = withSurfacePriceVariant(withTwoFinishingOptions(await loadFixture()));
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "CALCULATED", requests);
  const form = await fillSalesForm(page, fixture);
  const finishingOption = form.locator('select[aria-label="Phương án có bảng giá"]');
  await expect(finishingOption).toBeVisible();
  await finishingOption.selectOption("FINISHED");
  await expect(form.locator("label").filter({ hasText: "Ứng dụng sản phẩm" }).locator("select")).toHaveCount(0);
  await expect(form.getByText("Ứng dụng sản phẩm", { exact: true })).toHaveCount(0);
  const calculateResponse = page.waitForResponse((response) =>
    response.url().includes("/api/v1/quotations/calculate"));
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();
  expect((await calculateResponse).status()).toBe(200);
  await expect(page.locator("main")).toContainText(vnd(fixture.unitPriceVnd));
  await page.getByRole("dialog", { name: /Bảng giá nhanh/ })
    .getByRole("button", { name: "Đóng" }).first().click();
  const saveButton = page.locator("main").getByRole("button", { name: /Lưu báo giá/i });
  await expect(saveButton).toBeEnabled();

  const saveResponse = page.waitForResponse((response) =>
    response.url().includes("/api/v1/quotations/create"));
  await saveButton.click();
  expect((await saveResponse).status()).toBe(201);
  const calculateBody = requests.find((request) => request.path.endsWith("/calculate"))?.body;
  const createBody = requests.find((request) => request.path.endsWith("/create"))?.body;
  expect(calculateBody).toBeTruthy();
  expect(createBody).toBeTruthy();
  expect(createBody?.manualReviewRequest).not.toBe(true);
  const requestedItems = calculateBody?.items as Array<Record<string, unknown>>;
  const savedItems = createBody?.items as Array<Record<string, unknown>>;
  expect(requestedItems[0].profileCode).toBe(fixture.profile.profileCode);
  expect(requestedItems[0].specificationCode).toBe(fixture.specification.productCode);
  expect(requestedItems[0].surfaceFinish).toBe("Tự nhiên");
  expect(requestedItems[0].treatmentOption).toBe("Thermo S");
  expect(requestedItems[0]).not.toHaveProperty("productApplication");
  expect(requestedItems[0].quantity).toBe(12);
  expect(requestedItems[0].finishingOption).toBe("FINISHED");
  expect(savedItems[0].profileCode).toBe(fixture.profile.profileCode);
  expect(createBody?.isDemo).not.toBe(true);
  await expect(page.getByText("OFFLINE-QUOTE-001", { exact: false }).first()).toBeVisible();
});

test("Additional item auto-resolves single SQL cascade choices and saves with the mapped profile", async ({ page }) => {
  const fixture = withSingleChoiceSpecification(await loadFixture());
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "CALCULATED", requests);
  await page.goto("/sales");
  await page.getByRole("button", { name: "Thêm hạng mục" }).click();

  const dialog = page.getByRole("dialog", { name: "Thêm hạng mục 2" });
  await dialog.getByRole("combobox").first().selectOption("INDOOR");
  await expect(dialog.getByText(fixture.specification.productName, { exact: true })).toBeVisible();
  await expect(dialog.getByText(fixture.specification.productCode, { exact: true })).toBeVisible();
  await expect(dialog.locator("label").filter({ hasText: "Ứng dụng sản phẩm" }).locator("select")).toHaveCount(0);
  await expect(dialog.getByText("Ứng dụng sản phẩm", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Lưu hạng mục" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Lưu hạng mục" }).click();

  await expect(dialog).toHaveCount(0);
  const savedItem = page.locator("article").filter({ hasText: /Hạng mục #2/ });
  await expect(savedItem).toBeVisible();
  await expect(savedItem).not.toContainText("Ứng dụng sản phẩm");
});

test("Additional item offers and saves the database price option", async ({ page }) => {
  const fixture = withTwoFinishingOptions(withSingleChoiceSpecification(await loadFixture()));
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "CALCULATED", requests);
  await page.goto("/sales");
  await page.getByRole("button", { name: "Thêm hạng mục" }).click();

  const dialog = page.getByRole("dialog", { name: "Thêm hạng mục 2" });
  await dialog.getByRole("combobox").first().selectOption("INDOOR");
  const priceOption = dialog.getByRole("combobox", { name: "Phương án có bảng giá" });
  await expect(priceOption).toBeVisible();
  await expect(priceOption.locator("option").evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value))).resolves.toEqual(["", "UNFINISHED", "FINISHED"]);
  await priceOption.selectOption("FINISHED");
  await expect(dialog.getByRole("button", { name: "Lưu hạng mục" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Lưu hạng mục" }).click();

  const savedItem = page.locator("article").filter({ hasText: /Hạng mục #2/ });
  await expect(savedItem).toBeVisible();
  await savedItem.getByRole("button", { name: "Sửa hạng mục 2" }).click();
  await expect(page.getByRole("dialog", { name: "Chỉnh sửa hạng mục" })
    .getByRole("combobox", { name: "Phương án có bảng giá" })).toHaveValue("FINISHED");
});

test("Additional item inherits the primary item's exact SQL specification and saves", async ({ page }) => {
  const fixture = await loadFixture();
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "CALCULATED", requests);
  const form = await fillSalesForm(page, fixture);
  const calculateResponse = page.waitForResponse((response) =>
    response.url().includes("/api/v1/quotations/calculate"));
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();
  expect((await calculateResponse).status()).toBe(200);
  await expect(page.getByRole("dialog", { name: /Bảng giá nhanh/ })).toBeVisible();
  await page.getByRole("dialog", { name: /Bảng giá nhanh/ })
    .getByRole("button", { name: "Đóng" }).first().click();
  await page.getByRole("button", { name: "Thêm hạng mục" }).click();

  const dialog = page.getByRole("dialog", { name: "Thêm hạng mục 2" });
  const specificationCode = dialog.locator('select[aria-label="Mã quy cách"]');
  if (await specificationCode.count()) {
    await expect(specificationCode).toHaveValue(fixture.specification.productCode);
  } else {
    await expect(dialog.getByText(fixture.specification.productCode, { exact: true }).last()).toBeVisible();
  }
  await expect(dialog).not.toContainText("Ứng dụng sản phẩm");
  await expect(dialog.getByRole("button", { name: "Lưu hạng mục" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Lưu hạng mục" }).click();

  await expect(dialog).toHaveCount(0);
  const savedItem = page.locator("article").filter({ hasText: /Hạng mục #2/ });
  await expect(savedItem).toBeVisible();
  await expect(savedItem).not.toContainText("Ứng dụng sản phẩm");
});

test("Additional item uses the primary item's surface choices across treatment variants", async ({ page }) => {
  const fixture = withTreatmentSpecificSurfaces(await loadFixture());
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "CALCULATED", requests);
  await page.goto("/sales");
  await page.getByRole("button", { name: "Thêm hạng mục" }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm hạng mục 2" });
  await dialog.getByRole("combobox").first().selectOption("INDOOR");
  await expect(dialog.getByText(fixture.specification.productName, { exact: true })).toBeVisible();
  await expect(dialog.getByText(fixture.specification.productCode, { exact: true })).toBeVisible();
  const additionalTreatment = dialog.locator("label").filter({ hasText: "Hoàn thiện · Xử lý" }).locator("select");
  await additionalTreatment.selectOption("Thermo S");
  const additionalSurface = dialog.locator("label").filter({ hasText: "Hoàn thiện · Bề mặt" }).locator("select");
  const additionalSurfaceValues = await additionalSurface.locator("option").evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value));
  expect(additionalSurfaceValues).toEqual(["Cào cước", "Tự nhiên"]);
  await expect(dialog.getByRole("button", { name: "Lưu hạng mục" })).toBeEnabled();
});

test("Sales calculates from the exact mapping when no optional surface is selected", async ({ page }) => {
  const fixture = withSurfacePriceVariant(await loadFixture());
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "CALCULATED", requests);
  const form = await fillSalesForm(page, fixture, false);

  const calculateResponse = page.waitForResponse((response) =>
    response.url().includes("/api/v1/quotations/calculate"));
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();

  expect((await calculateResponse).status()).toBe(200);
  await expect(page.locator("main")).toContainText(vnd(fixture.unitPriceVnd));
  const calculateBody = requests.find((request) => request.path.endsWith("/calculate"))?.body;
  expect(calculateBody).toBeTruthy();
  const requestedItems = calculateBody?.items as Array<Record<string, unknown>>;
  expect(requestedItems[0].surfaceFinish ?? "").toBe("");
});

test("Sales shows UNCONFIGURED and sends a distinct manual-review request without a price", async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = await loadFixture();
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await prepareSession(page);
  await mockSalesApi(page, fixture, "UNCONFIGURED", requests);
  const form = await fillSalesForm(page, fixture);
  const calculateResponse = page.waitForResponse((response) =>
    response.url().includes("/api/v1/quotations/calculate"));
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();
  expect((await calculateResponse).status()).toBe(422);
  await expect(page.getByRole("status")).toContainText("Chưa có dữ liệu tính giá");
  await expect(form.getByRole("button", { name: /Lưu báo giá/i })).toHaveCount(0);

  await page.getByRole("button", { name: "Gửi yêu cầu thủ công" }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  const createResponse = page.waitForResponse((response) =>
    response.url().includes("/api/v1/quotations/create"));
  await confirmation.getByRole("button", { name: "Gửi yêu cầu" }).click();
  expect((await createResponse).status()).toBe(201);
  const manualBody = requests.find((request) => request.path.endsWith("/create"))?.body;
  expect(manualBody?.manualReviewRequest).toBe(true);
  expect(manualBody?.isCalculated).not.toBe(true);
  expect(manualBody?.proposedPriceVnd).toBeUndefined();
  await expect(page.getByText("OFFLINE-MANUAL-001", { exact: false })).toBeVisible();
});
