import { describe, expect, test } from "bun:test";
import type { Row } from "../fixture";
import { buildReview, parseJudge } from "../review";

const rows: Row[] = [
  { prompt: "one thing", label: "skill-a", provenance: "judged" },
  { prompt: "another thing", label: "skill-b", provenance: "judged" },
];

describe("blind judge output", () => {
  test("maps accept sets by number, not by array position", () => {
    const judge = parseJudge({
      rows: [
        { n: 2, acceptable: ["skill-b"] },
        { n: 1, acceptable: ["skill-a", "skill-c"] },
      ],
    });
    const { review, reviewed } = buildReview(rows, judge);
    expect(review.rows).toEqual([
      { prompt: "one thing", acceptable: ["skill-a", "skill-c"] },
      { prompt: "another thing", acceptable: ["skill-b"] },
    ]);
    expect(reviewed).toEqual(rows);
  });

  test("drops the label the judge rejects", () => {
    const judge = parseJudge({
      rows: [
        { n: 1, acceptable: ["skill-c"] },
        { n: 2, acceptable: ["skill-b"] },
      ],
    });
    expect(buildReview(rows, judge).reviewed).toEqual([rows[1]!]);
  });

  test("refuses a batch the judge did not fully cover", () => {
    const judge = parseJudge({ rows: [{ n: 1, acceptable: ["skill-a"] }] });
    expect(() => buildReview(rows, judge)).toThrow("judge has 1 rows, slice has 2");
  });

  test("refuses an unknown skill id when a catalogue is given", () => {
    const judge = parseJudge({
      rows: [
        { n: 1, acceptable: ["skill-a"] },
        { n: 2, acceptable: ["skill-b"] },
      ],
    });
    expect(() => buildReview(rows, judge, new Set(["skill-a"]))).toThrow("unknown skill skill-b");
  });

  test("refuses a duplicate number", () => {
    expect(() =>
      parseJudge({
        rows: [
          { n: 1, acceptable: ["skill-a"] },
          { n: 1, acceptable: ["skill-b"] },
        ],
      }),
    ).toThrow("repeats n=1");
  });
});
