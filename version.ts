const release = (version: string): ReadonlyArray<string> =>
  version
    .trim()
    .replace(/^[^\d]*/, "")
    .split(/[-+]/, 1)[0]
    ?.split(".") ?? [];

const part = (value: string | undefined): number => {
  const parsed = Number.parseInt(value ?? "0", 10);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const compareVersions = (left: string, right: string): number => {
  const a = release(left);
  const b = release(right);
  for (let index = 0; index < 3; index += 1) {
    const difference = part(a[index]) - part(b[index]);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }
  return 0;
};

export const belowFloor = (host: string, floor: string): boolean =>
  compareVersions(host, floor) < 0;
