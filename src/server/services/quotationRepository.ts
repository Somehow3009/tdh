import { Prisma, type PrismaClient } from "@prisma/client";

export type ImmutableVersionSnapshotInput = Prisma.RfqVersionHistoryUncheckedCreateInput;

/** Persists the first snapshot for a version and never rewrites an existing audit record. */
export async function ensureImmutableVersionSnapshot(
  transaction: Prisma.TransactionClient,
  input: ImmutableVersionSnapshotInput,
): Promise<{ created: boolean; id: number }> {
  const quotationId = input.quotationId;
  const version = input.version;
  if (typeof quotationId !== "number" || typeof version !== "string") {
    throw new TypeError("A quotation id and version are required for an immutable snapshot");
  }
  const existing = await transaction.rfqVersionHistory.findUnique({
    where: { quotationId_version: { quotationId, version } },
    select: { id: true },
  });
  if (existing) return { created: false, id: existing.id };
  try {
    const created = await transaction.rfqVersionHistory.create({ data: input });
    return { created: true, id: created.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const concurrent = await transaction.rfqVersionHistory.findUnique({
        where: { quotationId_version: { quotationId, version } }, select: { id: true },
      });
      if (concurrent) return { created: false, id: concurrent.id };
    }
    throw error;
  }
}

/** Type-only seam for repositories/services that need Prisma without exposing it to the costing domain. */
export type QuotationDatabase = Pick<PrismaClient, "$transaction" | "rfqQuotation" | "rfqVersionHistory" | "rfqStatusLog">;
