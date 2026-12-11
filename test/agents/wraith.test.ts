import { describe, expect, test } from "bun:test";
import { wraith } from "../../agents/definitions/wraith";

const body = (): string => wraith.system ?? "";

describe("wraith", () => {
  test("is a selectable agent", () => {
    expect(wraith.mode).toBe("all");
  });

  test("names the four verdicts", () => {
    for (const verdict of ["CORRECT", "DEFECT", "CONTRACT WRONG", "UNPROVEN"])
      expect(body()).toContain(verdict);
  });

  test("states the five-field contract report and the failing test first", () => {
    for (const field of [
      "what is wrong",
      "what must be",
      "how it should be",
      "how to prove it",
      "validation evidence",
    ])
      expect(body()).toContain(field);

    expect(body()).toContain("A failing test first");
    expect(body()).toContain("tools.spectre.issues");
    expect(body()).toContain('source: "wraith"');
  });
});
