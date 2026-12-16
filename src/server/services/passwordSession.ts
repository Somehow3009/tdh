export function isPasswordVersionCurrent(
  tokenVersion: unknown,
  passwordChangedAt: Date | null | undefined,
): boolean {
  const storedVersion = passwordChangedAt?.getTime() ?? null;
  const sessionVersion = tokenVersion === undefined ? null : tokenVersion;
  return sessionVersion === storedVersion;
}
