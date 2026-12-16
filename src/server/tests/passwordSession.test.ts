import assert from "node:assert/strict";
import test from "node:test";
import { isPasswordVersionCurrent } from "../services/passwordSession";

test("accepts tokens issued for the current password version", () => {
  const changedAt = new Date("2026-12-16T04:00:00.000Z");
  assert.equal(isPasswordVersionCurrent(changedAt.getTime(), changedAt), true);
});

test("rejects older tokens after a password change and supports legacy sessions", () => {
  const changedAt = new Date("2026-12-16T04:00:00.000Z");
  assert.equal(isPasswordVersionCurrent(null, changedAt), false);
  assert.equal(isPasswordVersionCurrent(undefined, null), true);
});
