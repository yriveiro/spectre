import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { load } from "../../skills/definitions/index";

/**
 * A registered tool that no skill mentions is a tool nothing calls, and a
 * `pinned: true` entry in a budgeted catalogue is not free. `worktrees` shipped
 * that way: correct, tested, and unreachable from anything a reader would load.
 *
 * Matched with a boundary, not `includes`: a tool name that is a prefix of
 * another would report the shorter tool reachable off the back of a mention of
 * the longer one — a test that cannot fail.
 */
const TOOLS = [
  "brain",
  "canvas",
  "comments",
  "ghStack",
  "goal",
  "history",
  "issues",
  "nocturna",
  "papercuts",
  "pr",
  "prose",
  "ripwire",
  "routing",
  "skills",
  "solidjs",
  "stack",
  "stackProfile",
  "worktrees",
];

describe("every registered tool is reachable from some skill", () => {
  test("a name a leaf never mentions is a name no agent will find", async () => {
    const skills = await Effect.runPromise(load());
    const corpus = skills.map((one) => `${one.description}\n${one.content}`).join("\n");

    const unreachable = TOOLS.filter(
      (tool) => !new RegExp(`tools\\.spectre\\.${tool}(?![A-Za-z0-9_])`).test(corpus),
    );

    expect(unreachable).toEqual([]);
  });

  test("every tool is in the spectre namespace, so the dotted path resolves", async () => {
    // The namespace is declared per tool and nothing else enforces it, so a
    // tool added without it lands at `tools.<name>` and looks fine everywhere.
    const ctx = { location: { project: { id: "p", directory: "/d", canonical: "/d" } } } as never;
    const stackModule = await import("../../tools/definitions/stack");
    const stackBuilt = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackModule.stackAppLayer("/d"));
        }),
      ),
    );
    const historyModule = await import("../../tools/definitions/history");
    const historyBuilt = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(historyModule.historyAppLayer("/d"));
        }),
      ),
    );
    const registered = [
      (await import("../../tools/definitions/brain")).brain(ctx),
      (await import("../../tools/definitions/canvas")).canvases(ctx),
      (await import("../../tools/definitions/comments")).comments(ctx),
      (await import("../../tools/definitions/gh-stack")).ghStack(ctx),
      (await import("../../tools/definitions/goal")).goal(ctx),
      historyModule.historyTool(historyBuilt),
      (await import("../../tools/definitions/issues")).issues(ctx),
      (await import("../../tools/definitions/nocturna")).nocturnaTool(ctx),
      (await import("../../tools/definitions/papercuts")).papercuts(ctx),
      (await import("../../tools/definitions/pr")).pr(ctx),
      (await import("../../tools/definitions/prose")).prose(ctx),
      (await import("../../tools/definitions/search")).ripwire(ctx),
      (await import("../../tools/definitions/routing")).routing(ctx),
      (await import("../../tools/definitions/skills")).skillsTool(),
      (await import("../../tools/definitions/solidjs")).solidjs(ctx),
      stackModule.stack(stackBuilt),
      (await import("../../tools/definitions/stack-profile")).stackProfile(ctx),
      (await import("../../tools/definitions/worktrees")).worktrees(ctx),
    ];

    // The list covers the `tools.spectre.*` Code Mode tools. The direct
    // `spectre_search` tool is outside that namespace and is covered by
    // `test/search/tool.test.ts`, which asserts `codemode: false`.
    expect(registered.map((tool) => tool.options?.namespace)).toEqual(TOOLS.map(() => "spectre"));
    expect(registered).toHaveLength(TOOLS.length);
    expect(
      registered.every((tool) => {
        const codemode = tool.options?.codemode;
        return codemode === true || (typeof codemode === "object" && codemode !== null);
      }),
    ).toBe(true);
    const pinned = registered.filter((tool) => {
      const codemode = tool.options?.codemode;
      return (
        tool.options?.pinned === true ||
        (typeof codemode === "object" && codemode !== null && codemode.pinned === true)
      );
    });
    expect(pinned.map((tool) => tool.name)).toEqual([]);
  });
});
