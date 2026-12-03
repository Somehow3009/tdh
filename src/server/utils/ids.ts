const MAX_SQL_BIGINT = 9_223_372_036_854_775_807n;

export function parseId(value: unknown): bigint | null {
  let decimal: string;
  if (typeof value === "string") {
    decimal = value;
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    decimal = String(value);
  } else {
    return null;
  }

  if (!/^[1-9]\d*$/.test(decimal)) return null;
  const parsed = BigInt(decimal);
  return parsed <= MAX_SQL_BIGINT ? parsed : null;
}
