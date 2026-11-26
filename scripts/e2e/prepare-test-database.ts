import "dotenv/config";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { getE2ETestPassword } from "./testCredentials";

const USERNAMES = [
  "admin_khang", "sales_mgr", "dung_tech", "mai_pricing", "hieu_exec",
  "sales_staff", "tech_staff", "pricing_staff",
];
const TRANSACTION_TABLES = ["RfqStatusLog", "RfqVersionHistory", "RfqCostBreakdown", "RfqBomItem", "RfqQuotation", "PriceHistory"];

function databasePathFromUrl(databaseUrl: string): string {
  if (!databaseUrl.startsWith("file:")) throw new Error("E2E requires a local SQLite DATABASE_URL.");
  const rawPath = databaseUrl.slice("file:".length).split("?")[0];
  return path.resolve(path.dirname(path.resolve("prisma/schema.prisma")), decodeURIComponent(rawPath));
}

function backupDatabase(sourcePath: string, destinationPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const source = new sqlite3.Database(sourcePath, sqlite3.OPEN_READONLY, (openError) => {
      if (openError) { reject(openError); return; }
      const backup = source.backup(destinationPath);
      backup.step(-1, (stepError) => {
        backup.finish((finishError) => {
          source.close((closeError) => {
            const error = stepError ?? finishError ?? closeError;
            if (error) reject(error);
            else resolve();
          });
        });
      });
    });
  });
}

function openDatabase(filePath: string): Promise<sqlite3.Database> {
  return new Promise((resolve, reject) => {
    const database = new sqlite3.Database(filePath, (error) => error ? reject(error) : resolve(database));
  });
}

function execute(database: sqlite3.Database, sql: string, parameters: unknown[] = []): Promise<void> {
  return new Promise((resolve, reject) => database.run(sql, parameters, (error) => error ? reject(error) : resolve()));
}

function query<T>(database: sqlite3.Database, sql: string, parameters: unknown[] = []): Promise<T[]> {
  return new Promise((resolve, reject) => database.all(sql, parameters, (error, rows) => error ? reject(error) : resolve(rows as T[])));
}

function closeDatabase(database: sqlite3.Database): Promise<void> {
  return new Promise((resolve, reject) => database.close((error) => error ? reject(error) : resolve()));
}

function registerTemporaryDatabaseCleanup(directory: string) {
  const allowedRoot = path.resolve(".tmp/e2e");
  const relative = path.relative(allowedRoot, directory);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Refusing to clean a path outside .tmp/e2e.");
  process.on("exit", () => {
    try { fs.rmSync(directory, { recursive: true, force: true }); } catch { /* OS temp artifacts are safe to remove manually if a file lock remains. */ }
  });
}

export async function prepareIsolatedE2eDatabase(): Promise<{ databaseUrl: string; testPassword: string }> {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error("DATABASE_URL is required to create an isolated E2E database copy.");
  const sourcePath = databasePathFromUrl(sourceUrl);
  if (!fs.existsSync(sourcePath)) throw new Error("The configured SQLite database was not found; E2E setup will not create or migrate a database.");

  const runId = `${Date.now()}-${process.pid}`;
  const directory = path.resolve(".tmp/e2e", runId);
  const destinationPath = path.join(directory, "tdh-e2e.db");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.resolve(".tmp/e2e/active-run.json"), JSON.stringify({ directory }), { encoding: "utf8", mode: 0o600 });
  registerTemporaryDatabaseCleanup(directory);
  await backupDatabase(sourcePath, destinationPath);

  const database = await openDatabase(destinationPath);
  try {
    const tables = new Set((await query<{ name: string }>(database, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((row) => row.name));
    const users = await query<{ username: string }>(database, `SELECT username FROM "User" WHERE username IN (${USERNAMES.map(() => "?").join(",")})`, USERNAMES);
    const foundUsers = new Set(users.map((user) => user.username));
    const missingUsers = USERNAMES.filter((username) => !foundUsers.has(username));
    if (missingUsers.length) throw new Error(`Isolated E2E database is missing expected seeded accounts: ${missingUsers.join(", ")}`);
    if (!tables.has("ProductCostingProfile")) throw new Error("ProductCostingProfile table is missing; E2E setup will not run db push or migrations.");

    const passwordHash = await bcrypt.hash(getE2ETestPassword(), 10);
    await execute(database, "PRAGMA foreign_keys = OFF");
    await execute(database, "BEGIN IMMEDIATE");
    for (const table of TRANSACTION_TABLES) if (tables.has(table)) await execute(database, `DELETE FROM "${table}"`);
    await execute(database, `UPDATE "User" SET passwordHash = ?, isActive = 1, mustChangePassword = 0 WHERE username IN (${USERNAMES.map(() => "?").join(",")})`, [passwordHash, ...USERNAMES]);
    const profiles = await query<{ count: number }>(database, `SELECT COUNT(*) AS count FROM "ProductCostingProfile" WHERE status = 'ACTIVE' AND isActive = 1`);
    if (!profiles[0]?.count) throw new Error("Isolated database has no active costing profiles for Sales workflow testing.");
    await execute(database, "COMMIT");
  } catch (error) {
    try { await execute(database, "ROLLBACK"); } catch { /* preserve setup error */ }
    throw error;
  } finally {
    await closeDatabase(database);
  }

  const relativeFromSchema = path.relative(path.resolve("prisma"), destinationPath).split(path.sep).join("/");
  const databaseUrl = `file:${relativeFromSchema.startsWith(".") ? relativeFromSchema : `./${relativeFromSchema}`}`;
  return { databaseUrl };
}
