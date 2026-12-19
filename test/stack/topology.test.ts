import { describe, expect, test } from "bun:test";
import { chainOf, summarizeStacks, topologyOf } from "../../tools/definitions/stack/topology";

describe("stack summaries", () => {
  test("position order wins over numeric order and completeness checks every position", () => {
    const rows = [
      {
        number: 30,
        kind: "open" as const,
        stack: { number: 7, position: 2, size: 2, base: "main" },
      },
      {
        number: 10,
        kind: "open" as const,
        stack: { number: 7, position: 1, size: 2, base: "main" },
      },
    ];
    expect(summarizeStacks(rows)).toEqual([
      { number: 7, base: "main", prs: [10, 30], open: [10, 30], complete: true },
    ]);
  });

  test("a partial stack is incomplete rather than silently full", () => {
    const rows = [
      {
        number: 10,
        kind: "open" as const,
        stack: { number: 7, position: 1, size: 3, base: "main" },
      },
    ];
    expect(summarizeStacks(rows)[0]?.complete).toBe(false);
  });
});

describe("derived chains", () => {
  test("a complete branch chain is reported bottom to top", () => {
    const rows = [
      { number: 12, kind: "open" as const, base: "feature-a", head: "feature-b" },
      { number: 11, kind: "open" as const, base: "main", head: "feature-a" },
    ];
    expect(chainOf(rows)).toEqual([[11, 12]]);
    expect(topologyOf(rows)).toEqual({ kind: "chain", chains: [[11, 12]] });
  });

  test("a single PR with no stack is a plain list", () => {
    expect(
      topologyOf([{ number: 11, kind: "open" as const, base: "main", head: "feature" }]),
    ).toEqual({ kind: "list" });
  });
});
