import { Schema } from "effect";
import { firstMechanicalSegment } from "./delegation";

export const MECHANICAL_SHELL_BUCKETS = [
  "test",
  "typecheck",
  "lint",
  "build",
  "format",
  "other",
] as const;

export type MechanicalShellBucket = (typeof MECHANICAL_SHELL_BUCKETS)[number];

export type MechanicalShellBucketCounts = Record<MechanicalShellBucket, number>;

export interface MechanicalShellMetrics {
  readonly refused: number;
  readonly allowedAfterRefusal: number;
  readonly eventsByBucket: MechanicalShellBucketCounts;
}

export const MechanicalShellMetricsSchema = Schema.Struct({
  refused: Schema.Int,
  allowedAfterRefusal: Schema.Int,
  eventsByBucket: Schema.Struct({
    test: Schema.Int,
    typecheck: Schema.Int,
    lint: Schema.Int,
    build: Schema.Int,
    format: Schema.Int,
    other: Schema.Int,
  }),
});

const emptyBuckets = (): MechanicalShellBucketCounts =>
  Object.fromEntries(
    MECHANICAL_SHELL_BUCKETS.map((bucket) => [bucket, 0]),
  ) as MechanicalShellBucketCounts;

const state: {
  refused: number;
  allowedAfterRefusal: number;
  eventsByBucket: MechanicalShellBucketCounts;
} = {
  refused: 0,
  allowedAfterRefusal: 0,
  eventsByBucket: emptyBuckets(),
};

export const mechanicalShellMetrics = (): MechanicalShellMetrics => ({
  refused: state.refused,
  allowedAfterRefusal: state.allowedAfterRefusal,
  eventsByBucket: { ...state.eventsByBucket },
});

export const resetMechanicalShellMetrics = (): void => {
  state.refused = 0;
  state.allowedAfterRefusal = 0;
  state.eventsByBucket = emptyBuckets();
};

const increment = (
  field: "refused" | "allowedAfterRefusal",
  bucket: MechanicalShellBucket,
): void => {
  state[field] += 1;
  state.eventsByBucket[bucket] += 1;
};

export const recordMechanicalShellRefusal = (bucket: MechanicalShellBucket): void => {
  increment("refused", bucket);
};

export const recordMechanicalShellAllowedAfterRefusal = (bucket: MechanicalShellBucket): void => {
  increment("allowedAfterRefusal", bucket);
};

type BucketTable = Readonly<Record<string, MechanicalShellBucket>>;

const SCRIPT_BUCKETS: BucketTable = {
  test: "test",
  typecheck: "typecheck",
  check: "typecheck",
  lint: "lint",
  build: "build",
  format: "format",
  fmt: "format",
};

const BINARY_BUCKETS: BucketTable = {
  tsc: "typecheck",
  mypy: "typecheck",
  ty: "typecheck",
  typecheck: "typecheck",
  check: "typecheck",
  vitest: "test",
  jest: "test",
  pytest: "test",
  playwright: "test",
  test: "test",
  eslint: "lint",
  ruff: "lint",
  flake8: "lint",
  biome: "lint",
  clippy: "lint",
  vet: "lint",
  lint: "lint",
  prettier: "format",
  black: "format",
  format: "format",
  fmt: "format",
  build: "build",
};

const lookupBucket = (table: BucketTable, name: string): MechanicalShellBucket =>
  Object.hasOwn(table, name) ? (table[name] ?? "other") : "other";

const scriptBucket = (name: string): MechanicalShellBucket => lookupBucket(SCRIPT_BUCKETS, name);

const binaryBucket = (binary: string): MechanicalShellBucket =>
  lookupBucket(BINARY_BUCKETS, binary);

const PACKAGE_HEADS: ReadonlySet<string> = new Set(["bun", "npm", "pnpm", "yarn"]);

const packageBucket = (words: ReadonlyArray<string>): MechanicalShellBucket => {
  const second = words[1] ?? "";
  if (second === "test" || second === "t") return "test";
  if (second === "x") return binaryBucket(words[2] ?? "");
  if (second === "run") return scriptBucket(words[2] ?? "");
  return binaryBucket(second);
};

interface SegmentRule {
  readonly kind: "script" | "binary";
  readonly index: number;
  readonly when?: string;
}

const SEGMENT_RULES: Readonly<Record<string, SegmentRule>> = {
  bunx: { kind: "binary", index: 1 },
  npx: { kind: "binary", index: 1 },
  pnpx: { kind: "binary", index: 1 },
  cargo: { kind: "binary", index: 1 },
  go: { kind: "binary", index: 1 },
  make: { kind: "script", index: 1 },
  just: { kind: "script", index: 1 },
  uv: { kind: "binary", index: 2, when: "run" },
};

const bucketForSegment = (segment: string): MechanicalShellBucket => {
  const words = segment.split(/\s+/).map((word) => word.toLowerCase());
  const head = words[0] ?? "";
  if (PACKAGE_HEADS.has(head)) return packageBucket(words);
  const rule = SEGMENT_RULES[head];
  if (rule === undefined || (rule.when !== undefined && words[1] !== rule.when)) {
    return binaryBucket(head);
  }
  const target = words[rule.index] ?? "";
  return rule.kind === "script" ? scriptBucket(target) : binaryBucket(target);
};

export const mechanicalShellBucketOf = (command: string): MechanicalShellBucket => {
  const segment = firstMechanicalSegment(command);
  return segment === undefined ? "other" : bucketForSegment(segment);
};
