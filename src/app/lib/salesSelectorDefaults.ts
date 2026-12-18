export function uniqueValueDefault<T>(
  options: readonly T[],
  selected: T | null | undefined,
): T | undefined {
  if (selected !== null && selected !== undefined && options.includes(selected)) return selected;
  return options.length === 1 ? options[0] : undefined;
}

export function uniqueOptionDefault<T extends string>(
  options: readonly T[],
  selected: T | "" | null | undefined,
): T | "" {
  return uniqueValueDefault(options, selected) ?? "";
}
