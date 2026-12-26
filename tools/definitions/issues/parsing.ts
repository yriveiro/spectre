export const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

export const labelNames = (value: unknown): ReadonlyArray<string> | undefined => {
  if (!Array.isArray(value)) return undefined;
  const names: Array<string> = [];
  for (const item of value) {
    if (typeof item === "string") {
      names.push(item);
      continue;
    }
    const row = record(item);
    if (row !== undefined && typeof row.name === "string") {
      names.push(row.name);
      continue;
    }
    return undefined;
  }
  return names;
};

export const normalizeState = (value: string): string => {
  const state = value.toLowerCase();
  return state === "opened" ? "open" : state;
};
