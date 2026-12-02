import { mkdir } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { API_BASE_URL, loginViaUi } from "./support/session";

test("Sales calculates a configured TDSW quote, keeps costs masked, and persists the RFQ", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  test.skip(testInfo.project.name.includes("mobile"), "The full quotation workflow runs in the desktop project.");
  const pageErrors: string[] = [];
  const apiFailures: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.url().includes("/api/v1/") && response.status() >= 500) apiFailures.push(`${response.status()} ${response.url()}`);
  });

  await loginViaUi(page, "sales_staff", "/sales");
  const form = page.locator("main form").first();
  await expect(form.getByLabel("Tên khách hàng")).toBeVisible();
  await form.getByLabel("Tên khách hàng").fill(`QA TDSW ${new Date().toISOString()}`);
  await form.getByLabel("Tên dự án / hạng mục (tùy chọn)").fill("E2E isolated quotation");
  const category = form.getByLabel("Nhóm sản phẩm");
  await expect.poll(() => category.locator('option[value="INDOOR_FLOORING"]').count(), { timeout: 30_000 }).toBe(1);
  if (await category.inputValue() !== "INDOOR_FLOORING") await category.selectOption("INDOOR_FLOORING");

  const wood = form.locator("label").filter({ hasText: "Gỗ mặt / veneer" }).locator("select");
  await expect.poll(async () => wood.locator("option").count(), { timeout: 30_000 }).toBeGreaterThan(1);
  const woodOptions = await wood.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value).filter(Boolean));
  expect(woodOptions.length).toBeGreaterThan(0);
  await wood.selectOption(woodOptions[0]);

  const structure = form.getByLabel("Cấu trúc ván");
  await expect.poll(async () => structure.locator("option").count(), { timeout: 30_000 }).toBeGreaterThan(1);
  const structureOptions = await structure.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value).filter(Boolean));
  await structure.selectOption(structureOptions[0]);

  const dimension = form.getByLabel("Quy cách tiêu chuẩn");
  await expect.poll(async () => dimension.locator("option").count(), { timeout: 30_000 }).toBeGreaterThan(1);
  const dimensions = await dimension.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value).filter(Boolean));
  await dimension.selectOption(dimensions[0]);
  const finishing = form.locator('input[name="primary-finishing"]:enabled').first();
  await finishing.check();
  const quantity = form.locator("label").filter({ hasText: "Diện tích (" }).locator('input[type="number"]');
  await quantity.fill("12");

  const calculateResponsePromise = page.waitForResponse((response) => response.url().includes("/api/v1/quotations/calculate"));
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();
  const calculateResponse = await calculateResponsePromise;
  expect(calculateResponse.ok(), `calculation returned HTTP ${calculateResponse.status()}`).toBeTruthy();
  const calculated = await calculateResponse.json() as Record<string, unknown>;
  expect(calculated.isCalculated).toBe(true);
  expect(calculated).toHaveProperty("baseTargetPriceVnd");
  for (const blockedField of ["calculatedFactoryCost", "woodYieldFactor", "grossMarginPercent", "baselineCostPriceRatio", "costBreakdown"]) {
    expect(calculated).not.toHaveProperty(blockedField);
  }
  await expect(page.getByText(/SLA \d{2}:\d{2}/)).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Factory Cost|Giá vốn xưởng|Gross Margin|Yield factor/i);
  await expect(page.getByLabel("Hệ số kinh doanh toàn RFQ")).toBeVisible();

  const saveResponsePromise = page.waitForResponse((response) => response.url().includes("/api/v1/quotations/create"));
  await page.locator("main").getByRole("button", { name: /Lưu RFQ|Gửi yêu cầu bóc tách/i }).click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(201);
  const saved = await saveResponse.json() as Record<string, unknown>;
  expect(saved).not.toHaveProperty("calculatedFactoryCost");
  const rfqCode = String(saved.rfqCode ?? (saved.quotation as Record<string, unknown> | undefined)?.rfqCode ?? "");
  expect(rfqCode).toMatch(/^TDSW-\d{4}-[A-Z0-9]+$/);
  await expect(page.getByText(rfqCode, { exact: false }).first()).toBeVisible();

  const token = await page.evaluate(() => sessionStorage.getItem("tdh_access_token"));
  expect(token).toBeTruthy();
  const listResponse = await page.request.get(`${API_BASE_URL}/api/v1/quotations?search=${encodeURIComponent(rfqCode)}&limit=10`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(listResponse.ok()).toBeTruthy();
  const listPayload = await listResponse.json() as { quotations: Array<{ rfqCode: string; customerName: string; projectName?: string }> };
  expect(listPayload.quotations.some((quote) => quote.rfqCode === rfqCode)).toBe(true);

  const evidenceDirectory = path.resolve("test-results/e2e");
  await mkdir(evidenceDirectory, { recursive: true });
  await page.screenshot({
    path: path.join(evidenceDirectory, `sales-quote-${testInfo.project.name}.png`),
    fullPage: true,
    style: ".sticky.top-0 { position: static !important; }",
  });

  await page.reload();
  await expect(page.getByRole("heading", { name: "Báo giá nhanh" })).toBeVisible();
  const persistedResponse = await page.request.get(`${API_BASE_URL}/api/v1/quotations?search=${encodeURIComponent(rfqCode)}&limit=10`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(persistedResponse.ok()).toBeTruthy();
  const persisted = await persistedResponse.json() as { quotations: Array<{ rfqCode: string; customerName: string }> };
  expect(persisted.quotations.find((quote) => quote.rfqCode === rfqCode)?.rfqCode).toBe(rfqCode);
  expect(pageErrors).toEqual([]);
  expect(apiFailures).toEqual([]);
});
