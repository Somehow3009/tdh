import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prepareIsolatedE2eDatabase } from "./prepare-test-database";

async function main() {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET must be configured locally to run the isolated E2E API.");
  const { databaseUrl } = await prepareIsolatedE2eDatabase();
  process.env.DATABASE_URL = databaseUrl;
  process.env.API_PORT = process.env.E2E_API_PORT ?? "4001";
  const pidFile = path.resolve(".tmp/e2e/api.pid");
  fs.writeFileSync(pidFile, String(process.pid), { encoding: "utf8", mode: 0o600 });
  process.on("exit", () => { try { fs.rmSync(pidFile, { force: true }); } catch { /* exit cleanup is best effort */ } });
  console.log(`Starting isolated TDH E2E API on port ${process.env.API_PORT}.`);
  await import("../../src/server/index");
}

void main().catch((error: unknown) => {
  console.error("Isolated E2E API setup failed.", error);
  process.exitCode = 1;
});
