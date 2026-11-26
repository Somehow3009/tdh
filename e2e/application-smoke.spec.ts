import { test, expect } from "@playwright/test";
import { loginViaUi } from "./support/session";

test("login screen renders usable Vietnamese labels without a client crash", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Đăng nhập" })).toBeVisible();
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
  await expect(page.getByLabel("Mật khẩu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Đăng nhập" })).toBeEnabled();
  expect(pageErrors).toEqual([]);
  await page.screenshot({ path: `test-results/e2e/login-${testInfo.project.name}.png`, fullPage: true });
});

test("invalid credentials are rejected with an inline message", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Tên đăng nhập").fill("tdh_qa_missing_user");
  await page.getByLabel("Mật khẩu").fill("invalid-test-password");
  const responsePromise = page.waitForResponse((response) => response.url().includes("/api/v1/auth/login"));
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(401);
  await expect(page.locator('p[role="alert"]')).toContainText("Invalid username or password");
});

test("Sales can open the portal on a mobile viewport without horizontal overflow", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"), "This viewport check runs in the mobile Chromium project.");
  await loginViaUi(page, "sales_staff", "/sales");
  await expect(page.getByRole("heading", { name: "Báo giá nhanh" })).toBeVisible();
  const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
  expect(dimensions.content, `document is ${dimensions.content}px wide in a ${dimensions.viewport}px viewport`).toBeLessThanOrEqual(dimensions.viewport + 1);
  await page.screenshot({ path: "test-results/e2e/sales-mobile-viewport.png", fullPage: true });
});
