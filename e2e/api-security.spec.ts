import { test, expect } from "@playwright/test";
import { API_BASE_URL, loginViaApi } from "./support/session";

test("API rejects anonymous and out-of-role requests and returns a masked Sales catalog", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "API authorization checks run once in the desktop project.");

  const anonymous = await request.get(`${API_BASE_URL}/api/v1/quotations`);
  expect(anonymous.status()).toBe(401);

  const sales = await loginViaApi(request, "sales_staff");
  const profilesResponse = await request.get(`${API_BASE_URL}/api/v1/quotations/product-profiles`, {
    headers: { Authorization: `Bearer ${sales.token}` },
  });
  expect(profilesResponse.ok()).toBeTruthy();
  const profilesPayload = await profilesResponse.json() as { profiles: Array<Record<string, unknown>> };
  expect(profilesPayload.profiles.length).toBeGreaterThan(0);
  expect(JSON.stringify(profilesPayload)).not.toMatch(/calculatedFactoryCost|baselineCostVnd|baselineCostUsd|grossMarginPercent|yieldFactor/i);

  const salesCannotOpenAdmin = await request.get(`${API_BASE_URL}/api/v1/admin/users?page=1&limit=10`, {
    headers: { Authorization: `Bearer ${sales.token}` },
  });
  expect(salesCannotOpenAdmin.status()).toBe(403);

  const technical = await loginViaApi(request, "tech_staff");
  const technicalCannotCalculate = await request.post(`${API_BASE_URL}/api/v1/quotations/calculate`, {
    headers: { Authorization: `Bearer ${technical.token}` }, data: {},
  });
  expect(technicalCannotCalculate.status()).toBe(403);

  const invalidSalesCalculation = await request.post(`${API_BASE_URL}/api/v1/quotations/calculate`, {
    headers: { Authorization: `Bearer ${sales.token}` }, data: {},
  });
  expect(invalidSalesCalculation.status()).toBe(400);
});
