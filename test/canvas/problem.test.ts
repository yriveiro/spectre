import { describe, expect, test } from "bun:test";
import { diagnostic, problem, problemMessage } from "../../tools/definitions/canvas/problem";

describe("problem kernel", () => {
  test("keeps diagnostics in order and flattens repairs", () => {
    const first = diagnostic("canvas/id", "bad artifact id", {
      at: "id",
      repair: "pass the id publish returned",
    });
    const second = diagnostic("pr/unknown-path", "point 1 cites a missing path");
    const collected = problem(first, second);

    expect(collected.diagnostics).toEqual([first, second]);
    expect(problemMessage(collected)).toBe("bad artifact id; point 1 cites a missing path");
    expect(first.repair).toBe("pass the id publish returned");
    expect(first.at).toBe("id");
  });

  test("omits absent optional diagnostic fields", () => {
    const one = diagnostic("canvas/empty", "the title must not be empty");
    expect(one).toEqual({ code: "canvas/empty", message: "the title must not be empty" });
    expect(problemMessage(problem(one))).toBe("the title must not be empty");
  });
});
