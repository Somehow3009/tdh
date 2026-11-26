import "dotenv/config";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const apiBaseURL = "http://127.0.0.1:4001";
const appBaseURL = "http://127.0.0.1:3001";
// Share an ephemeral credential via an ignored local file. Playwright may evaluate
// config in more than one process, so create it once and reuse it for this run.
const e2ePasswordFile = path.resolve(".tmp/e2e/active-password.txt");
fs.mkdirSync(path.dirname(e2ePasswordFile), { recursive: true });
if (!fs.existsSync(e2ePasswordFile)) {
  fs.writeFileSync(e2ePasswordFile, randomBytes(32).toString("hex"), { encoding: "utf8", mode: 0o600 });
}
if (!fs.readFileSync(e2ePasswordFile, "utf8").trim()) throw new Error("The isolated E2E password file is empty.");

export default defineConfig({
  // Include the legacy fullFlow location while it is migrated to the same
  // isolated API/database setup as the newer e2e specs.
  testDir: ".",
  testMatch: ["e2e/**/*.spec.ts", "tests/e2e/fullFlow.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 45_000,
  // The first page visit may include a cold Next.js compile before the catalog request starts.
  expect: { timeout: 30_000 },
  outputDir: "test-results/playwright",
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }], ["json", { outputFile: "test-results/playwright/results.json" }]],
  globalTeardown: "./scripts/e2e/global-teardown.ts",
  use: {
    baseURL: appBaseURL,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure",
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1365, height: 900 } } },
    { name: "chromium-mobile", testIgnore: ["**/tests/e2e/fullFlow.spec.ts"], use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "node --import tsx scripts/e2e/start-api.ts",
      url: `${apiBaseURL}/api/health`,
      name: "TDH isolated E2E API",
      reuseExistingServer: false,
      timeout: 180_000,
      env: { E2E_API_PORT: "4001" },
    },
    {
      command: "node scripts/e2e/start-frontend.cjs",
      url: `${appBaseURL}/login`,
      name: "TDH isolated E2E frontend",
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        API_ORIGIN: apiBaseURL,
        NEXT_BUILD_DIST_DIR: ".next-qa",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
