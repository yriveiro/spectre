import { describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { brain } from "#tools/definitions/brain";
import { canvases } from "#tools/definitions/canvas";
import { goal } from "#tools/definitions/goal";
import { issues } from "#tools/definitions/issues";
import { papercuts } from "#tools/definitions/papercuts";
import { pr } from "#tools/definitions/pr";
import { worktrees } from "#tools/definitions/worktrees";
import { toolContext } from "../tool-context";

type Call = {
  readonly action: string;
  readonly resources: ReadonlyArray<string>;
};

const fakeContext = (result: "deny" | "allow", sessionDirectory?: string) => {
  const calls: Array<Call> = [];
  const ctx = {
    ...(sessionDirectory === undefined
      ? {}
      : {
          session: {
            get: () => Effect.succeed({ location: { directory: sessionDirectory } }),
          },
        }),
    permission: {
      assert: (input: { action: string; resources: ReadonlyArray<string> }) => {
        calls.push({ action: input.action, resources: input.resources });
        return result === "deny"
          ? Effect.fail(new Tool.Error({ message: "denied by policy" }))
          : Effect.void;
      },
    },
    location: {
      directory: "/tmp",
      project: { id: "project", directory: "/tmp", canonical: "/tmp" },
    },
    tool: {
      list: () =>
        Effect.succeed([
          {
            id: "opencode_artifact_create",
            name: "artifact_create",
            description: "fake",
            input: {},
            options: { namespace: "opencode" },
            execute: () => Effect.void,
          },
        ]),
    },
  } as unknown as Plugin.Context;
  return { ctx, calls };
};

const run = async (effect: unknown) =>
  Effect.runPromiseExit(effect as Effect.Effect<unknown, unknown>);

describe("every mutating tool asks the host permission engine first", () => {
  const cases = [
    {
      name: "pr open",
      tool: (ctx: Plugin.Context) => pr(ctx),
      input: { action: "open" },
      action: "pr",
    },
    {
      name: "worktrees start",
      tool: (ctx: Plugin.Context) => worktrees(ctx),
      input: { action: "start", name: "gate-test" },
      action: "worktree",
    },
    {
      name: "canvas publish",
      tool: (ctx: Plugin.Context) => canvases(ctx),
      input: {
        action: "publish",
        content: { kind: "report", title: "title", markdown: "body" },
      },
      action: "canvas",
    },
    {
      name: "issues file",
      tool: (ctx: Plugin.Context) => issues(ctx),
      input: { repo: "yriveiro/spectre", issues: [] },
      action: "issues-file",
    },
    {
      name: "issues edit",
      tool: (ctx: Plugin.Context) => issues(ctx),
      input: { action: "edit", number: 1, body: "body", cwd: process.cwd() },
      action: "issues",
    },
    {
      name: "issues comment",
      tool: (ctx: Plugin.Context) => issues(ctx),
      input: { action: "comment", number: 1, body: "done", cwd: process.cwd() },
      action: "issues",
    },
    {
      name: "issues close",
      tool: (ctx: Plugin.Context) => issues(ctx),
      input: { action: "close", number: 1, cwd: process.cwd() },
      action: "issues",
    },
    {
      name: "issues project",
      tool: (ctx: Plugin.Context) => issues(ctx),
      input: { action: "project", number: 1, project: 4, value: "Done", cwd: process.cwd() },
      action: "issues",
    },
    {
      name: "papercuts log",
      tool: (ctx: Plugin.Context) => papercuts(ctx, undefined, () => 0),
      input: { action: "log" },
      action: "papercuts",
    },
    {
      name: "goal arm",
      tool: (ctx: Plugin.Context) => goal(ctx),
      input: { action: "arm" },
      action: "goal",
    },
    {
      name: "brain assert",
      tool: (ctx: Plugin.Context) => brain(ctx),
      input: { action: "assert", kind: "gotcha", subject: ["package.json"], claim: "claim" },
      action: "brain",
    },
  ] as const;

  for (const one of cases) {
    test(`${one.name} fails when the host denies ${one.action}`, async () => {
      const { ctx, calls } = fakeContext("deny");
      const exit = await run(one.tool(ctx).execute(one.input as never, toolContext("ses_test")));

      expect(calls.map((call) => call.action)).toEqual([one.action]);
      expect(exit._tag).toBe("Failure");
    });
  }

  test("a brain recall never asks for the write action", async () => {
    const { ctx, calls } = fakeContext("deny");
    await run(
      brain(ctx).execute(
        { action: "recall", query: "permission" } as never,
        toolContext("ses_test"),
      ),
    );
    expect(calls).toEqual([]);
  });

  test("a brain status never asks for the write action", async () => {
    const { ctx, calls } = fakeContext("deny");
    await run(brain(ctx).execute({ action: "status" } as never, toolContext("ses_test")));
    expect(calls).toEqual([]);
  });

  test("the brain tool stays visible under a brain deny, so recall remains reachable", () => {
    const { ctx } = fakeContext("deny");
    expect(brain(ctx).options?.permission).toBe("read");
  });

  test("pr asserts the session directory it hands to git", async () => {
    const acting = "/tmp/spectre-pr-session-elsewhere";
    const { ctx, calls } = fakeContext("deny", acting);
    await run(pr(ctx).execute({ action: "open" } as never, toolContext("ses_test")));

    expect(calls).toEqual([{ action: "pr", resources: [acting] }]);
  });
});
