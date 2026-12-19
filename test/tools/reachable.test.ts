import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { load } from "../../skills/definitions/index";
import { declaredToolNames } from "./declared";
import { buildRegisteredTools } from "./registered";

/**
 * A registered tool that no skill mentions is a tool nothing calls, and a
 * `pinned: true` entry in a budgeted catalogue is not free. `worktrees` shipped
 * that way: correct, tested, and unreachable from anything a reader would load.
 *
 * Matched with a boundary, not `includes`: a tool name that is a prefix of
 * another would report the shorter tool reachable off the back of a mention of
 * the longer one — a test that cannot fail.
 */
const REGISTERED = buildRegisteredTools();
const CODE_MODE = REGISTERED.filter((tool) => tool.options?.codemode !== false);

describe("every registered tool is reachable from some skill", () => {
  test("a name a leaf never mentions is a name no agent will find", async () => {
    const skills = await Effect.runPromise(load());
    const corpus = skills.map((one) => `${one.description}\n${one.content}`).join("\n");

    const unreachable = CODE_MODE.map((tool) => tool.name).filter(
      (tool) => !new RegExp(`tools\\.spectre\\.${tool}(?![A-Za-z0-9_])`).test(corpus),
    );

    expect(unreachable).toEqual([]);
  });

  test("the Code Mode set holds 19 tools and includes files", () => {
    expect(CODE_MODE).toHaveLength(19);
    expect(CODE_MODE.map((tool) => tool.name)).toContain("files");
  });

  test("every tool is in the spectre namespace, so the dotted path resolves", () => {
    expect(REGISTERED.map((tool) => tool.options?.namespace)).toEqual(
      REGISTERED.map(() => "spectre"),
    );
    expect(REGISTERED).toHaveLength(20);
    // The direct `spectre_search` tool carries `codemode: false`, so it has no
    // `tools.spectre.*` Code Mode path. `test/search/tool.test.ts` asserts that.
  });

  test("every Code Mode tool enables codemode and none pins", () => {
    expect(
      CODE_MODE.every((tool) => {
        const codemode = tool.options?.codemode;
        return codemode === true || (typeof codemode === "object" && codemode !== null);
      }),
    ).toBe(true);
    const pinned = REGISTERED.filter((tool) => {
      const codemode = tool.options?.codemode;
      return (
        tool.options?.pinned === true ||
        (typeof codemode === "object" && codemode !== null && codemode.pinned === true)
      );
    });
    expect(pinned.map((tool) => tool.name)).toEqual([]);
  });
});

describe("the shared tool build matches the definitions", () => {
  test("the built tool names equal the declared tool names", async () => {
    const built = REGISTERED.map((tool) => tool.name).toSorted();
    const declared = await declaredToolNames();
    expect(built).toEqual(declared);
    expect(declared).toHaveLength(20);
  });
});
