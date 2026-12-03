import "dotenv/config";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sqlite3 from "sqlite3";
import { Prisma, PrismaClient } from "@prisma/client";
import { ApprovalStatus, DataStatus, DepartmentCode, PositionLevel, SlaStatus, SystemRole } from "../src/shared/domainEnums";

const TABLES = [
  "User",
  "ProductCostingProfile",
  "PriceBank",
  "TechnicalNorm",
  "RfqQuotation",
  "PriceHistory",
  "RfqStatusLog",
  "RfqBomItem",
  "RfqCostBreakdown",
  "RfqVersionHistory",
  "SystemSetting",
] as const;
type TableName = (typeof TABLES)[number];
type Row = Record<string, unknown>;

const BIGINT_COLUMNS: Partial<Record<TableName, ReadonlySet<string>>> = {
  User: new Set(["id", "managerId", "lastPasswordResetById"]),
  ProductCostingProfile: new Set(["id"]),
  PriceBank: new Set(["id", "createdById", "approvedById"]),
  TechnicalNorm: new Set(["id", "createdById", "approvedById"]),
  RfqQuotation: new Set(["id", "costingProfileId", "createdByUserId", "assignedManagerId", "pricingApprovedByUserId", "executiveApprovedByUserId", "lockedByUserId", "priorityByUserId"]),
  PriceHistory: new Set(["id", "priceBankId", "changedByUserId"]),
  RfqStatusLog: new Set(["id", "rfqId", "actionByUserId"]),
  RfqBomItem: new Set(["id", "rfqQuotationId", "updatedByUserId"]),
  RfqCostBreakdown: new Set(["id", "rfqQuotationId"]),
  RfqVersionHistory: new Set(["id", "quotationId", "changedByUserId"]),
};
const MAX_SQL_BIGINT = 9_223_372_036_854_775_807n;

const DOMAIN_FIELDS: Record<string, ReadonlySet<string>> = {
  "User.role": new Set(Object.values(SystemRole)),
  "User.departmentCode": new Set(Object.values(DepartmentCode)),
  "User.positionLevel": new Set(Object.values(PositionLevel)),
  "PriceBank.status": new Set(Object.values(DataStatus)),
  "TechnicalNorm.status": new Set(Object.values(DataStatus)),
  "ProductCostingProfile.status": new Set(Object.values(DataStatus)),
  "RfqQuotation.approvalStatus": new Set(Object.values(ApprovalStatus)),
  "RfqQuotation.slaStatus": new Set(Object.values(SlaStatus)),
};

interface SQLiteColumn {
  name: string;
  type: string;
}

interface SourceTable {
  columns: string[];
  columnTypes: Map<string, string>;
  rows: Row[];
}

function query<T>(database: sqlite3.Database, sql: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    database.all(sql, (error, rows) => error ? reject(error) : resolve(rows as T[]));
  });
}

function openSourceDatabase(filePath: string): Promise<sqlite3.Database> {
  return new Promise((resolve, reject) => {
    const database = new sqlite3.Database(filePath, sqlite3.OPEN_READONLY, (error) => error ? reject(error) : resolve(database));
  });
}

function closeSourceDatabase(database: sqlite3.Database): Promise<void> {
  return new Promise((resolve, reject) => database.close((error) => error ? reject(error) : resolve()));
}

function convertValue(value: unknown, declaredType: string, table: string, column: string): unknown {
  if (value === null || value === undefined) return null;
  const type = declaredType.toUpperCase();
  if (type === "BOOLEAN") {
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;
    throw new Error(`Unexpected boolean value in ${table}.${column}.`);
  }
  if (type === "DATETIME") {
    if (typeof value !== "number" && typeof value !== "string") {
      throw new Error(`Unexpected datetime value in ${table}.${column}.`);
    }
    const milliseconds = typeof value === "number" && Math.abs(value) < 100_000_000_000 ? value * 1000 : value;
    const date = new Date(milliseconds);
    if (Number.isNaN(date.getTime())) throw new Error(`Invalid datetime value in ${table}.${column}.`);
    return date;
  }
  if (BIGINT_COLUMNS[table as TableName]?.has(column)) {
    if (typeof value === "number" && !Number.isSafeInteger(value)) {
      throw new Error(`Unsafe integer value in ${table}.${column}.`);
    }
    if (typeof value !== "number" && typeof value !== "string" && typeof value !== "bigint") {
      throw new Error(`Unexpected ID value in ${table}.${column}.`);
    }
    const id = BigInt(value);
    if (id <= 0n || id > MAX_SQL_BIGINT) {
      throw new Error(`ID is outside the SQL Server BIGINT range in ${table}.${column}.`);
    }
    return id;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint" || typeof value === "boolean" || Buffer.isBuffer(value)) {
    return value;
  }
  throw new Error(`Unsupported SQLite value in ${table}.${column}.`);
}

function validateDomainValue(table: string, row: Row): void {
  for (const [field, allowedValues] of Object.entries(DOMAIN_FIELDS)) {
    const [fieldTable, column] = field.split(".");
    if (fieldTable === table && !allowedValues.has(String(row[column]))) {
      throw new Error(`Unsupported domain value in ${table}.${column}.`);
    }
  }
}

async function readSource(sourcePath: string): Promise<Map<TableName, SourceTable>> {
  const database = await openSourceDatabase(sourcePath);
  try {
    const integrity = await query<{ integrity_check: string }>(database, "PRAGMA integrity_check");
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
      throw new Error("SQLite source failed PRAGMA integrity_check.");
    }
    const foreignKeyViolations = await query<Row>(database, "PRAGMA foreign_key_check");
    if (foreignKeyViolations.length) throw new Error(`SQLite source contains ${foreignKeyViolations.length} foreign-key violation(s).`);

    const existingTables = new Set((await query<{ name: string }>(database, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((row) => row.name));
    const missingTables = TABLES.filter((table) => !existingTables.has(table));
    if (missingTables.length) throw new Error(`SQLite source is missing required tables: ${missingTables.join(", ")}.`);

    const source = new Map<TableName, SourceTable>();
    for (const table of TABLES) {
      const metadata = await query<SQLiteColumn>(database, `PRAGMA table_info("${table}")`);
      const columns = metadata.map((column) => column.name);
      if (!columns.length || columns.some((column) => !/^[A-Za-z][A-Za-z0-9]*$/.test(column))) {
        throw new Error(`SQLite source has invalid column metadata for ${table}.`);
      }
      const columnTypes = new Map(metadata.map((column) => [column.name, column.type]));
      const orderBy = table === "SystemSetting" ? "settingKey" : "id";
      const rows = await query<Row>(database, `SELECT * FROM "${table}" ORDER BY "${orderBy}"`);
      const convertedRows = rows.map((row) => {
        const converted = Object.fromEntries(columns.map((column) => [
          column,
          convertValue(row[column], columnTypes.get(column) ?? "", table, column),
        ]));
        validateDomainValue(table, converted);
        return converted;
      });
      source.set(table, { columns, columnTypes, rows: convertedRows });
    }
    return source;
  } finally {
    await closeSourceDatabase(database);
  }
}

function quoteTable(table: TableName): Prisma.Sql {
  return Prisma.raw(`[dbo].[${table}]`);
}

async function verifyTargetSchema(prisma: PrismaClient, source: Map<TableName, SourceTable>): Promise<void> {
  const columns = await prisma.$queryRaw<Array<{ tableName: string; columnName: string }>>(Prisma.sql`
    SELECT [TABLE_NAME] AS tableName, [COLUMN_NAME] AS columnName
    FROM [INFORMATION_SCHEMA].[COLUMNS]
    WHERE [TABLE_SCHEMA] = N'dbo' AND [TABLE_NAME] IN (${Prisma.join(TABLES)})
  `);
  for (const table of TABLES) {
    const expected = new Set(source.get(table)!.columns);
    const actual = new Set(columns.filter((column) => column.tableName === table).map((column) => column.columnName));
    if (expected.size !== actual.size || [...expected].some((column) => !actual.has(column))) {
      throw new Error(`SQL Server schema does not match the SQLite source columns for ${table}; apply the reviewed migration first.`);
    }
  }
}

async function tableCount(prisma: Prisma.TransactionClient | PrismaClient, table: TableName): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`SELECT COUNT_BIG(*) AS [count] FROM ${quoteTable(table)}`);
  return Number(rows[0]?.count ?? 0);
}

function hashRows(table: TableName, columns: string[], rows: Row[]): string {
  const hash = createHash("sha256");
  for (const row of rows) {
    const values = columns.map((column) => {
      const value = row[column];
      if (value === null || value === undefined) return null;
      if (BIGINT_COLUMNS[table]?.has(column)) {
        if (typeof value !== "number" && typeof value !== "string" && typeof value !== "bigint") {
          throw new Error(`Unexpected ID value while verifying ${table}.${column}.`);
        }
        return { type: "bigint", value: BigInt(value).toString() };
      }
      if (value instanceof Date) return { type: "datetime", value: value.toISOString() };
      if (typeof value === "bigint") return { type: "bigint", value: value.toString() };
      if (Buffer.isBuffer(value)) return { type: "binary", value: value.toString("base64") };
      return value ?? null;
    });
    hash.update(JSON.stringify(values));
    hash.update("\n");
  }
  return hash.digest("hex");
}

async function verifyImportedContent(
  prisma: Prisma.TransactionClient | PrismaClient,
  source: Map<TableName, SourceTable>,
): Promise<void> {
  for (const table of TABLES) {
    const columns = source.get(table)!.columns;
    const orderBy = table === "SystemSetting" ? "settingKey" : "id";
    const selectedColumns = Prisma.raw(columns.map((column) => `[${column}]`).join(", "));
    const targetRows = await prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT ${selectedColumns}
      FROM ${quoteTable(table)}
      ORDER BY ${Prisma.raw(`[${orderBy}]`)}
    `);
    if (hashRows(table, columns, targetRows) !== hashRows(table, columns, source.get(table)!.rows)) {
      throw new Error(`Content verification failed for ${table}.`);
    }
  }
}

async function insertTable(
  transaction: Prisma.TransactionClient,
  table: TableName,
  columns: string[],
  rows: Row[],
): Promise<void> {
  if (!rows.length) return;
  const hasIdentity = table !== "SystemSetting";
  const batchSize = Math.max(1, Math.floor(1900 / columns.length));
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize).map((row) => {
      if (table !== "User") return row;
      return { ...row, managerId: null, lastPasswordResetById: null };
    });
    const values = batch.map((row) => Prisma.sql`(${Prisma.join(columns.map((column) => {
      const value = row[column];
      return value === null ? Prisma.raw("NULL") : Prisma.sql`${value}`;
    }))})`);
    const quotedColumns = Prisma.raw(columns.map((column) => `[${column}]`).join(", "));
    const insertStatement = Prisma.sql`INSERT INTO ${quoteTable(table)} (${quotedColumns}) VALUES ${Prisma.join(values)}`;
    const statement = hasIdentity
      ? Prisma.sql`
          BEGIN TRY
            SET IDENTITY_INSERT ${quoteTable(table)} ON;
            ${insertStatement};
            SET IDENTITY_INSERT ${quoteTable(table)} OFF;
          END TRY
          BEGIN CATCH
            SET IDENTITY_INSERT ${quoteTable(table)} OFF;
            THROW;
          END CATCH
        `
      : insertStatement;
    try {
      await transaction.$executeRaw(statement);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const valueTypes = columns.map((column) => {
        const value = batch[0][column];
        return `${column}:${value === null ? "null" : value instanceof Date ? "Date" : typeof value}`;
      }).join(", ");
      throw new Error(`Insert ${table} batch at row ${offset} failed (${valueTypes}): ${detail}`);
    }
  }
  if (table === "User") {
    for (const row of rows) {
      await transaction.$executeRaw(Prisma.sql`
        UPDATE [dbo].[User]
        SET [managerId] = ${row.managerId}, [lastPasswordResetById] = ${row.lastPasswordResetById}
        WHERE [id] = ${row.id}
      `);
    }
  }
}

function formatCounts(source: Map<TableName, SourceTable>): string {
  return TABLES.map((table) => `${table}=${source.get(table)!.rows.length}`).join(", ");
}

async function main(): Promise<void> {
  const sourcePath = path.resolve(process.env.TDH_SQLITE_SOURCE_PATH ?? "tdh_quotation.pre-mssql-20261203.backup");
  if (!fs.existsSync(sourcePath)) throw new Error("The verified SQLite migration backup was not found.");

  const source = await readSource(sourcePath);
  console.log(`Validated SQLite source counts: ${formatCounts(source)}.`);
  const dryRun = process.argv.includes("--dry-run");
  const verifyOnly = process.argv.includes("--verify-only");
  if (dryRun && verifyOnly) throw new Error("Choose either --dry-run or --verify-only, not both.");
  if (dryRun) {
    console.log("Dry run complete; no SQL Server connection or writes were made.");
    return;
  }

  const prisma = new PrismaClient();
  try {
    const databases = await prisma.$queryRaw<Array<{ databaseName: string }>>(Prisma.sql`SELECT DB_NAME() AS databaseName`);
    if (databases[0]?.databaseName !== "DTHPortal") {
      throw new Error("Refusing to import unless DATABASE_URL selects DTHPortal.");
    }
    await verifyTargetSchema(prisma, source);
    if (verifyOnly) {
      await verifyImportedContent(prisma, source);
      console.log("SQLite source and SQL Server target content match for all migrated tables.");
      return;
    }
    const existingCounts = await Promise.all(TABLES.map(async (table) => [table, await tableCount(prisma, table)] as const));
    const nonEmptyTables = existingCounts.filter(([, count]) => count > 0);
    if (nonEmptyTables.length) {
      throw new Error(`Refusing to import into non-empty SQL Server tables: ${nonEmptyTables.map(([table]) => table).join(", ")}.`);
    }

    await prisma.$transaction(async (transaction) => {
      for (const table of TABLES) {
        const tableData = source.get(table)!;
        try {
          await insertTable(transaction, table, tableData.columns, tableData.rows);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new Error(`Import failed for ${table}: ${detail}`);
        }
      }
      for (const table of TABLES) {
        const actualCount = await tableCount(transaction, table);
        const expectedCount = source.get(table)!.rows.length;
        if (actualCount !== expectedCount) {
          throw new Error(`Row count mismatch for ${table}: expected ${expectedCount}, received ${actualCount}.`);
        }
      }
      await verifyImportedContent(transaction, source);
    }, { maxWait: 10_000, timeout: 600_000 });

    console.log(`SQLite data import completed and verified: ${formatCounts(source)}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const safeMessage = message.replace(/password=[^;]+/gi, "password=[REDACTED]");
  console.error(`SQLite-to-SQL Server import failed: ${safeMessage}`);
  process.exitCode = 1;
});
