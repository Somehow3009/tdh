import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { getE2ETestPassword } from "../../scripts/e2e/testCredentials";

export const API_BASE_URL = "http://127.0.0.1:4001";
export const E2E_PASSWORD = getE2ETestPassword();

export async function loginViaUi(page: Page, username: string, destination: string) {
  // Keep the hydrated login page ready before clicking; raise the timeout for
  // the cold Next.js compile on isolated Windows E2E runs.
  await page.goto("/login", { waitUntil: "load", timeout: 60_000 });
  await page.getByLabel("Tên đăng nhập").fill(username);
  await page.getByLabel("Mật khẩu").fill(E2E_PASSWORD);
  const [loginResponse] = await Promise.all([
    page.waitForResponse((response) => response.url().includes("/api/v1/auth/login"), { timeout: 30_000 }),
    page.getByRole("button", { name: "Đăng nhập" }).click(),
  ]);
  expect(loginResponse.ok(), `Login API returned HTTP ${loginResponse.status()}`).toBeTruthy();
  // A cold Next.js route can compile on first navigation, especially the Technical portal.
  await page.waitForURL((url) => url.pathname === destination, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await expect(page.locator("main h1").first()).toBeVisible();
}

export async function loginViaApi(request: APIRequestContext, username: string) {
  const response = await request.post(`${API_BASE_URL}/api/v1/auth/login`, {
    data: { username, password: E2E_PASSWORD },
  });
  expect(response.ok(), `${username} authentication returned HTTP ${response.status()}`).toBeTruthy();
  const payload = await response.json() as { token: string; user: { role: string } };
  expect(payload.token).toBeTruthy();
  return payload;
}
