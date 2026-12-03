export function bigintJsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

export function stringifyWithBigInt(value: unknown): string {
  const serialized = JSON.stringify(value, bigintJsonReplacer);
  if (serialized === undefined) throw new TypeError("Value cannot be serialized as JSON");
  return serialized;
}
