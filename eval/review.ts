#!/usr/bin/env bun
// Build a reviewed slice from a raw slice and a blind judge's accept sets.
//
//   bun eval/review.ts eval/blind5.json .spectre/research/evaluation/blind5-acceptable.json \
//     .spectre/research/evaluation/blind5-catalog.json
//
// Writes `eval/blind5.review.json` and `eval/blind5-reviewed.json`. The first is
// the review in prompt order; the second drops every row whose label the judge
// rejects. A test recomputes the second from the first, so the pair cannot drift.

import type { Row } from "./fixture";
import { checkRows, parseReview, type Review, reviewedRows } from "./slice";

export type JudgeRow = {
  readonly n: number;
  readonly ask?: string;
  readonly acceptable: ReadonlyArray<string>;
  readonly why?: string;
};

export type Judge = { readonly rows: ReadonlyArray<JudgeRow> };

/** Parse the judge output. `n` is 1-based and must cover the batch exactly once. */
export const parseJudge = (value: unknown): Judge => {
  if (typeof value !== "object" || value === null)
    throw new Error("judge output must be an object");
  const rows = (value as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) throw new Error("judge.rows must be an array");
  checkRows(rows, {
    label: "judge",
    key: (row, index) => {
      if (typeof row.n !== "number" || !Number.isInteger(row.n) || row.n < 1)
        throw new Error(`judge row ${index} has no positive integer n`);
      if (row.why !== undefined && typeof row.why !== "string")
        throw new Error(`judge row ${index} has a non-string why`);
      return String(row.n);
    },
    repeat: (key) => `judge repeats n=${key}`,
  });
  return { rows: rows as JudgeRow[] };
};

/**
 * Pair every positive slice row with the judge row that has its number. The
 * mapping is by number, not by array position, so a shuffled judge still lands.
 * When a catalogue is given, an unknown skill id fails instead of shrinking a
 * set silently.
 */
export const buildReview = (
  rows: ReadonlyArray<Row>,
  judge: Judge,
  catalogue?: ReadonlySet<string>,
): { review: Review; reviewed: ReadonlyArray<Row> } => {
  if (rows.length !== judge.rows.length)
    throw new Error(`judge has ${judge.rows.length} rows, slice has ${rows.length}`);
  const byNumber = new Map(judge.rows.map((row) => [row.n, row]));
  const reviewed: Review = {
    rows: rows.map((row, index) => {
      const judged = byNumber.get(index + 1);
      if (judged === undefined) throw new Error(`judge has no row ${index + 1}`);
      if (catalogue !== undefined) {
        const unknown = judged.acceptable.find((id) => !catalogue.has(id));
        if (unknown !== undefined)
          throw new Error(`judge row ${index + 1} names unknown skill ${unknown}`);
      }
      return {
        prompt: row.prompt,
        acceptable: judged.acceptable,
        ...(judged.ask === undefined ? {} : { ask: judged.ask }),
        ...(judged.why === undefined ? {} : { why: judged.why }),
      };
    }),
  };
  return { review: parseReview(reviewed), reviewed: reviewedRows(rows, reviewed) };
};

const catalogueIds = async (path: string): Promise<ReadonlySet<string>> => {
  const value = (await Bun.file(path).json()) as { skills?: Array<{ id?: unknown }> };
  if (!Array.isArray(value.skills)) throw new Error(`${path} has no skills array`);
  return new Set(value.skills.flatMap((skill) => (typeof skill.id === "string" ? [skill.id] : [])));
};

if (import.meta.main) {
  const [slicePath, judgePath, catalogPath] = Bun.argv.slice(2);
  if (slicePath === undefined || judgePath === undefined)
    throw new Error("usage: bun eval/review.ts <slice.json> <judge.json> [catalog.json]");
  const slice = (await Bun.file(slicePath).json()) as {
    rows?: unknown;
    negatives?: unknown;
  };
  if (!Array.isArray(slice.rows) || !Array.isArray(slice.negatives))
    throw new Error(`${slicePath} is not { rows, negatives }`);
  const catalogue = catalogPath === undefined ? undefined : await catalogueIds(catalogPath);
  const { review, reviewed } = buildReview(
    slice.rows as Row[],
    parseJudge(await Bun.file(judgePath).json()),
    catalogue,
  );
  const base = slicePath.replace(/\.json$/, "");
  await Bun.write(`${base}.review.json`, `${JSON.stringify(review, null, 2)}\n`);
  await Bun.write(
    `${base}-reviewed.json`,
    `${JSON.stringify({ rows: reviewed, negatives: slice.negatives }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify(
      {
        slice: slicePath,
        judge: judgePath,
        rows: slice.rows.length,
        reviewed: reviewed.length,
        dropped: slice.rows.length - reviewed.length,
        review: `${base}.review.json`,
        reviewedSlice: `${base}-reviewed.json`,
      },
      null,
      2,
    ),
  );
}
