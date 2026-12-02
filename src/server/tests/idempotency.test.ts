import assert from "node:assert/strict";
import test from "node:test";
import { IdempotencyRegistry } from "../middleware/idempotency";

test("idempotency returns the completed response to a retry for 60 seconds", async () => {
  let now = 1_000;
  const registry = new IdempotencyRegistry(60_000, () => now);
  const first = registry.claim("user:POST:/create", "request-1", "body-hash");
  assert.equal(first.kind, "NEW");
  if (first.kind !== "NEW") return;
  const waiting = registry.claim("user:POST:/create", "request-1", "body-hash");
  assert.equal(waiting.kind, "IN_FLIGHT");
  first.complete({ statusCode: 201, body: { id: 42 } });
  assert.deepEqual(registry.claim("user:POST:/create", "request-1", "body-hash"), {
    kind: "REPLAY", response: { statusCode: 201, body: { id: 42 } },
  });
  if (waiting.kind === "IN_FLIGHT") assert.deepEqual(await waiting.response, { statusCode: 201, body: { id: 42 } });
  now += 60_001;
  assert.equal(registry.claim("user:POST:/create", "request-1", "body-hash").kind, "NEW");
});

test("idempotency rejects reusing a key with a different payload or scope", () => {
  const registry = new IdempotencyRegistry();
  const first = registry.claim("user-a:POST:/create", "request-1", "body-a");
  assert.equal(first.kind, "NEW");
  assert.equal(registry.claim("user-a:POST:/create", "request-1", "body-b").kind, "CONFLICT");
  assert.equal(registry.claim("user-b:POST:/create", "request-1", "body-a").kind, "NEW");
});

test("non-successful responses are shared with in-flight retries but not cached", async () => {
  const registry = new IdempotencyRegistry();
  const first = registry.claim("user:POST:/revise", "request-1", "body");
  assert.equal(first.kind, "NEW");
  if (first.kind !== "NEW") return;
  const waiting = registry.claim("user:POST:/revise", "request-1", "body");
  first.complete({ statusCode: 409, body: { error: "stale RFQ" } }, false);
  if (waiting.kind === "IN_FLIGHT") assert.deepEqual(await waiting.response, { statusCode: 409, body: { error: "stale RFQ" } });
  assert.equal(registry.claim("user:POST:/revise", "request-1", "body").kind, "NEW");
});
