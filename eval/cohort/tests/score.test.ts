import { describe, expect, test } from "bun:test";
import { type CohortTrial, formatComparison, summarizeArm } from "../score";

const trial = (overrides: Partial<CohortTrial> = {}): CohortTrial => ({
  arm: "cues",
  scenario: "duration-bug",
  pass: true,
  tokens: 100,
  ms: 1000,
  ...overrides,
});

describe("summarizeArm", () => {
  test("counts runs and passes and averages tokens and timing for one arm", () => {
    const summary = summarizeArm(
      [
        trial({ pass: true, tokens: 100, ms: 1000 }),
        trial({ pass: false, tokens: 300, ms: 3000 }),
        trial({ arm: "no-cues", pass: true, tokens: 9999, ms: 9999 }),
      ],
      "cues",
    );
    expect(summary.arm).toBe("cues");
    expect(summary.runs).toBe(2);
    expect(summary.passed).toBe(1);
    expect(summary.passRate).toBeCloseTo(0.5, 5);
    expect(summary.meanTokens).toBe(200);
    expect(summary.meanMs).toBe(2000);
  });

  test("an arm with no trials has zero rates and means, never NaN", () => {
    const summary = summarizeArm([], "no-cues");
    expect(summary.runs).toBe(0);
    expect(summary.passed).toBe(0);
    expect(summary.passRate).toBe(0);
    expect(summary.meanTokens).toBe(0);
    expect(summary.meanMs).toBe(0);
    expect(Number.isFinite(summary.passRate)).toBe(true);
    expect(Number.isFinite(summary.meanTokens)).toBe(true);
    expect(Number.isFinite(summary.meanMs)).toBe(true);
  });
});

describe("formatComparison", () => {
  test("prints both arms with pass count, tokens and timing", () => {
    const cues = summarizeArm(
      [trial({ pass: true, tokens: 100, ms: 1000 }), trial({ pass: true, tokens: 200, ms: 3000 })],
      "cues",
    );
    const noCues = summarizeArm(
      [
        trial({ arm: "no-cues", pass: true, tokens: 50, ms: 500 }),
        trial({ arm: "no-cues", pass: false, tokens: 100, ms: 2500 }),
      ],
      "no-cues",
    );

    const text = formatComparison(cues, noCues);
    expect(text).toContain("cues");
    expect(text).toContain("no-cues");
    expect(text).toContain("2/2");
    expect(text).toContain("1/2");
    expect(text).toContain("150");
    expect(text).toContain("75");
    expect(text).toContain("2000");
    expect(text).toContain("1500");
    expect(text.toLowerCase()).toContain("tokens");
    expect(text.toLowerCase()).toContain("ms");
  });
});
