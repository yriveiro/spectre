import type { Row } from "./fixture";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null;

/** The acceptable set a review or judge row carries. Both readers share it. */
export const acceptableSkills = (value: unknown, index: number): ReadonlyArray<string> => {
  if (!isObject(value)) throw new Error(`row ${index} is not an object`);
  if (!Array.isArray(value.acceptable) || value.acceptable.length === 0)
    throw new Error(`row ${index} has no acceptable skills`);
  if (value.acceptable.some((id) => typeof id !== "string" || id.length === 0))
    throw new Error(`row ${index} has a non-string skill id`);
  return value.acceptable;
};
const isRow = (value: unknown): value is Row => {
  if (!isObject(value)) return false;
  return (
    typeof value.prompt === "string" &&
    value.prompt.length > 0 &&
    typeof value.label === "string" &&
    value.label.length > 0 &&
    (value.provenance === "judged" || value.provenance === "neg")
  );
};

/**
 * Read a named slice. The shape is the same as `eval/blind4.json`: positive rows
 * under `rows`, negative rows under `negatives`. The returned array is positive
 * rows first, so the score reads the same rows the file does.
 */
export const parseSlice = (value: unknown): ReadonlyArray<Row> => {
  if (!isObject(value)) throw new Error("slice must be an object");
  const rows = value.rows;
  const negatives = value.negatives;
  if (!Array.isArray(rows)) throw new Error("slice.rows must be an array");
  if (!Array.isArray(negatives)) throw new Error("slice.negatives must be an array");
  const all = [...rows, ...negatives];
  const bad = all.findIndex((row) => !isRow(row));
  if (bad >= 0) throw new Error(`slice row ${bad} is not { prompt, label, provenance }`);
  const positive = rows.filter((row) => row.provenance !== "neg");
  if (positive.length === 0) throw new Error("slice has no positive rows");
  const prompts = new Set<string>();
  for (const row of all as Row[]) {
    if (prompts.has(row.prompt)) throw new Error(`slice repeats a prompt: ${row.prompt}`);
    prompts.add(row.prompt);
  }
  return all as Row[];
};

export const readSlice = async (path: string): Promise<ReadonlyArray<Row>> =>
  parseSlice(await Bun.file(path).json());

export type ReviewRow = {
  readonly prompt: string;
  readonly acceptable: ReadonlyArray<string>;
  readonly ask?: string;
  readonly why?: string;
};
export type Review = { readonly rows: ReadonlyArray<ReviewRow> };

/** The row loop both readers share: object, acceptable set, unique key. */
export const checkRows = (
  rows: ReadonlyArray<unknown>,
  check: {
    readonly label: string;
    readonly key: (row: Json, index: number) => string;
    readonly repeat: (key: string) => string;
  },
): void => {
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (!isObject(row)) throw new Error(`${check.label} row ${index} is not an object`);
    const key = check.key(row, index);
    acceptableSkills(row, index);
    if (seen.has(key)) throw new Error(check.repeat(key));
    seen.add(key);
  }
};

/**
 * A review says which skills are acceptable for each prompt. It is written
 * without seeing the labels, so it can judge the writer's row instead of
 * repeating it. Every set must name at least one skill, and no prompt may repeat.
 */
export const parseReview = (value: unknown): Review => {
  if (!isObject(value)) throw new Error("review must be an object");
  const rows = value.rows;
  if (!Array.isArray(rows)) throw new Error("review.rows must be an array");
  checkRows(rows, {
    label: "review",
    key: (row, index) => {
      if (typeof row.prompt !== "string" || row.prompt.length === 0)
        throw new Error(`review row ${index} has no prompt`);
      return row.prompt;
    },
    repeat: (key) => `review repeats a prompt: ${key}`,
  });
  return { rows: rows as ReviewRow[] };
};

/**
 * The rows a review accepts. Every slice row must appear in the review, so a
 * review that misses a prompt fails instead of silently shrinking the batch.
 * A row whose label the review rejects is dropped: the writer produced a
 * sentence for a different moment, and that row is noise in the denominator.
 */
export const reviewedRows = (rows: ReadonlyArray<Row>, review: Review): ReadonlyArray<Row> => {
  const allowed = new Map(review.rows.map((row) => [row.prompt, new Set(row.acceptable)]));
  return rows.filter((row) => {
    const set = allowed.get(row.prompt);
    if (set === undefined) throw new Error(`review has no row for prompt: ${row.prompt}`);
    return set.has(row.label);
  });
};
