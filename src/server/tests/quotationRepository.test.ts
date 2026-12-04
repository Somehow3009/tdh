import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { ensureImmutableVersionSnapshot } from "../services/quotationRepository";

test("immutable version repository leaves an existing snapshot untouched", async () => {
  let createCalls = 0;
  const tx = { rfqVersionHistory: {
    findUnique: async () => ({ id: 5n }),
    create: async () => { createCalls += 1; return { id: 6n }; },
  } } as unknown as Prisma.TransactionClient;
  const result = await ensureImmutableVersionSnapshot(tx, {
    quotationId: 2n, version: "v1.0", changedByUserId: 7n, snapshotJson: "new data",
  });
  assert.deepEqual(result, { created: false, id: 5n });
  assert.equal(createCalls, 0);
});

test("immutable version repository inserts a missing snapshot", async () => {
  let savedJson = "";
  const tx = { rfqVersionHistory: {
    findUnique: async () => null,
    create: async ({ data }: { data: { snapshotJson: string } }) => { savedJson = data.snapshotJson; return { id: 8n }; },
  } } as unknown as Prisma.TransactionClient;
  const result = await ensureImmutableVersionSnapshot(tx, {
    quotationId: 2n, version: "v1.0", changedByUserId: 7n, snapshotJson: "frozen source data",
  });
  assert.deepEqual(result, { created: true, id: 8n });
  assert.equal(savedJson, "frozen source data");
});
