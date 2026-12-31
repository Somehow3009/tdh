import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "sales-pricing-offline.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  outputDir: "test-results/pricing-offline",
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3002",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3002",
    url: "http://127.0.0.1:3002/login",
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      API_ORIGIN: "http://127.0.0.1:49999",
      NEXT_BUILD_DIST_DIR: ".next-pricing-offline",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
