import assert from "node:assert/strict";
import test from "node:test";
import { destinationForRole, inspectSession, readSessionUser, tokenExpiresAt } from "./authSession";

const validUser = {
  id: "42",
  username: "sales.user",
  fullName: "Sales User",
  role: "SALES_STAFF",
  departmentCode: "SALES",
  positionLevel: "LEVEL_3",
};

function createToken(exp: number): string {
  const payload = globalThis.btoa(JSON.stringify({ exp }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `header.${payload}.signature`;
}

function withSessionStorage<T>(values: Record<string, string>, run: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: { getItem: (key: string) => values[key] ?? null },
  });
  try {
    return run();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "sessionStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
}

test("session inspection accepts a complete user with a future token expiry", () => {
  const token = createToken(2_000_000_000);
  const result = withSessionStorage({
    tdh_access_token: token,
    tdh_user: JSON.stringify(validUser),
  }, () => inspectSession(1_900_000_000_000));

  assert.equal(result.status, "valid");
  if (result.status === "valid") {
    assert.equal(result.token, token);
    assert.equal(result.user.username, "sales.user");
  }
});

test("session inspection reports unavailable storage without throwing", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => { throw new Error("Storage is blocked"); },
  });
  try {
    assert.deepEqual(inspectSession(), { status: "unavailable" });
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "sessionStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("session inspection rejects expired or malformed token expiries", () => {
  const expired = withSessionStorage({
    tdh_access_token: createToken(1),
    tdh_user: JSON.stringify(validUser),
  }, () => inspectSession(2_000));
  assert.equal(expired.status, "expired");

  const malformedToken = "header.e30.signature";
  assert.equal(tokenExpiresAt(malformedToken), null);
  const nonFinitePayload = globalThis.btoa('{"exp":1e309}');
  assert.equal(tokenExpiresAt(`header.${nonFinitePayload}.signature`), null);
});

test("session inspection rejects partial and role-mismatched user data", () => {
  const partial = withSessionStorage({
    tdh_access_token: createToken(2_000_000_000),
    tdh_user: JSON.stringify({ id: "42", role: "SALES_STAFF" }),
  }, () => inspectSession());
  assert.equal(partial.status, "invalid");

  const mismatched = withSessionStorage({
    tdh_user: JSON.stringify({ ...validUser, departmentCode: "TECHNICAL" }),
  }, () => readSessionUser());
  assert.equal(mismatched, null);
});

test("landing route rejects unknown or department-mismatched roles", () => {
  assert.equal(destinationForRole({ role: "UNKNOWN", departmentCode: "SALES", positionLevel: "LEVEL_3" }), "/login");
  assert.equal(destinationForRole({ role: "SALES_STAFF", departmentCode: "TECHNICAL", positionLevel: "LEVEL_3" }), "/login");
  assert.equal(destinationForRole({ role: "SALES_STAFF", departmentCode: "SALES", positionLevel: "LEVEL_1" }), "/login");
  assert.equal(destinationForRole({ ...validUser, mustChangePassword: true }), "/change-password");
});
