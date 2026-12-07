import { describe, expect, test } from "bun:test";
import type { Row } from "../fixture";
import { parseReview, parseSlice, reviewedRows } from "../slice";

const positive = { prompt: "one thing", label: "skill-a", provenance: "judged" as const };
const other = { prompt: "another thing", label: "skill-b", provenance: "judged" as const };
const negative = { prompt: "a third thing", label: "none", provenance: "neg" as const };
const review = {
  rows: [
    { prompt: "one thing", acceptable: ["skill-a", "skill-c"] },
    { prompt: "another thing", acceptable: ["skill-c"] },
  ],
};

describe("named eval slice", () => {
  test("reads positives then negatives, in file order", () => {
    const rows = parseSlice({ rows: [positive], negatives: [negative] });
    expect(rows).toEqual([positive, negative]);
  });

  test("refuses a slice with no positive rows", () => {
    expect(() => parseSlice({ rows: [], negatives: [negative] })).toThrow("no positive rows");
  });

  test("refuses a row that is missing a field", () => {
    expect(() => parseSlice({ rows: [{ prompt: "x", label: "y" }], negatives: [] })).toThrow(
      "not { prompt, label, provenance }",
    );
  });

  test("refuses a duplicate prompt", () => {
    expect(() => parseSlice({ rows: [positive, positive], negatives: [] })).toThrow(
      "repeats a prompt",
    );
  });
});

describe("reviewed slice", () => {
  test("keeps a label the review accepts and drops one it rejects", () => {
    const kept = reviewedRows([positive, other], parseReview(review));
    expect(kept).toEqual([positive]);
  });

  test("refuses a review with an empty set", () => {
    expect(() => parseReview({ rows: [{ prompt: "one thing", acceptable: [] }] })).toThrow(
      "no acceptable skills",
    );
  });

  test("refuses a review that misses a slice row", () => {
    const partial = parseReview({ rows: [{ prompt: "one thing", acceptable: ["skill-a"] }] });
    expect(() => reviewedRows([positive, other], partial)).toThrow("no row for prompt");
  });

  test("every checked-in reviewed slice is the mechanical product of its review", async () => {
    const dir = `${import.meta.dir}/..`;
    let checked = 0;
    for await (const file of new Bun.Glob("*-reviewed.json").scan(dir)) {
      checked += 1;
      const path = `${dir}/${file}`;
      const base = path.replace(/-reviewed\.json$/, ".json");
      const reviewPath = path.replace(/-reviewed\.json$/, ".review.json");
      const raw = (await Bun.file(base).json()) as { rows: Row[]; negatives: Row[] };
      const rows = parseSlice(raw).filter((row) => row.provenance !== "neg");
      const reviewFile = parseReview(await Bun.file(reviewPath).json());
      const product = reviewedRows(rows, reviewFile);
      const content = (await Bun.file(path).json()) as { rows: Row[]; negatives: Row[] };
      expect({ base, rows: product, negatives: raw.negatives }).toEqual({
        base,
        rows: content.rows,
        negatives: content.negatives,
      });
    }
    expect(checked).toBeGreaterThan(0);
  });
});
