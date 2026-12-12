import { describe, expect, test } from "bun:test";
import { surface } from "../../tools/definitions/routing/judge";
import type { SettledProfile } from "../../tools/definitions/routing/types";

/**
 * A profile table from the `match` lines, the way a config declares one. A
 * `null` is a profile with no `match` line, and it is offered to no arm.
 */
const table = (matches: Readonly<Record<string, string | null>>): Record<string, SettledProfile> =>
  Object.fromEntries(
    Object.entries(matches).map(([name, match]) => [name, match === null ? {} : { match }]),
  );

const MECHANICAL = "Use when the task is small and mechanical, like a typo fix or a rename";
const THINKING = "Use when the task needs deep design thought across many files";

describe("surface", () => {
  test("it lists each profile that carries a match line, in config order", () => {
    const profiles = table({ mechanical: MECHANICAL, thinking: THINKING });
    expect(surface(profiles)).toEqual([
      { profile: "mechanical", text: MECHANICAL },
      { profile: "thinking", text: THINKING },
    ]);
  });

  test("a profile with no match line is offered to no arm", () => {
    const withPinned = table({ pinned: null, mechanical: MECHANICAL });
    expect(surface(withPinned)).toEqual([{ profile: "mechanical", text: MECHANICAL }]);
  });

  test("a table with no match lines has an empty surface", () => {
    expect(surface(table({ pinned: null }))).toEqual([]);
  });
});
