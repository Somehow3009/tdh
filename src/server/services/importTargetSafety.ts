export const PRICING_DEV_DATABASE_NAME = "DTHPortal_PricingDev";

const knownCompanySqlServerIdentifiers = new Set(["tdhportalvm"]);

export type PricingImportTargetIdentity = {
  databaseName: string | null;
  serverName: string | null;
  machineName: string | null;
};

export function assertPricingDevImportTarget(
  actual: PricingImportTargetIdentity,
  expected: { databaseName?: string; serverName?: string },
): void {
  const expectedDatabase = expected.databaseName?.trim();
  const expectedServer = expected.serverName?.trim();
  if (expectedDatabase !== PRICING_DEV_DATABASE_NAME || !expectedServer) {
    throw new Error("Apply requires the explicitly approved Pricing Dev database and SQL Server identity.");
  }

  const actualDatabase = actual.databaseName?.trim();
  const actualServer = actual.serverName?.trim();
  const machineName = actual.machineName?.trim();
  if (actualDatabase?.toLocaleLowerCase("en-US") !== expectedDatabase.toLocaleLowerCase("en-US")
    || actualServer?.toLocaleLowerCase("en-US") !== expectedServer.toLocaleLowerCase("en-US")
    || [actualServer, machineName].some((value) =>
      value !== undefined && knownCompanySqlServerIdentifiers.has(value.toLocaleLowerCase("en-US")))) {
    throw new Error("Refusing importer apply: connected SQL Server identity is not the approved Pricing Dev target.");
  }
}

