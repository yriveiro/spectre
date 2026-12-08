import { describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { pr } from "#tools/definitions/pr";
import type { Fields } from "#tools/definitions/pr/fields";
import { worktrees } from "#tools/definitions/worktrees";
import { jobCount, cancelJob, startJob, waitJob } from "#tools/durable";
import { allowPermission } from "../permission";
import { toolContext } from "../tool-context";

const context = toolContext("ses_durable");

const ctx = () =>
  ({
    permission: allowPermission(),
    location: {
      directory: "/tmp",
      project: { id: "project", directory: "/tmp", canonical: "/tmp" },
    },
  }) as unknown as Plugin.Context;

const fields = (over: Partial<Fields> = {}): Fields => ({
  type: "feat",
  scope: "spectre",
  subject: "compose the pull request title from fields",
  summary: "Agents wrote pull requests by hand, so the shape of one was whatever the run produced.",
  review: "Is the lint fail-closed, or does it only warn?",
  scopeItems: ["tools/definitions/pr/render.ts"],
  validation: [
    { check: "bun test test/pr", result: "38 pass, 0 fail" },
    { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
    { check: "ripwire . --affected=tools/definitions/pr", result: "tests=30 reached=168" },
  ],
  risk: "Adds a tool. Reverting the folder removes it.",
  ...over,
});

const phases = (tool: { readonly execute: unknown }) => {
  const found = Tool.durablePhases(tool.execute);
  if (found === undefined) throw new Error("expected durable phases");
  return found as unknown as {
    start: (input: never, context: Tool.Context) => Effect.Effect<never, Tool.Error>;
    wait: (
      data: never,
      context: Tool.Context,
    ) => Effect.Effect<{ output: Record<string, unknown> }, Tool.Error>;
  };
};

describe("a tool that outlives a Code Mode step declares its phases", () => {
  test("pr runs start, wait, and cancel", () => {
    const found = Tool.durablePhases(pr(ctx()).execute);
    expect(found).toBeDefined();
    expect(typeof found?.start).toBe("function");
    expect(typeof found?.wait).toBe("function");
    expect(typeof found?.cancel).toBe("function");
  });

  test("worktrees runs start, wait, and cancel", () => {
    const found = Tool.durablePhases(worktrees(ctx()).execute);
    expect(found).toBeDefined();
    expect(typeof found?.start).toBe("function");
    expect(typeof found?.wait).toBe("function");
    expect(typeof found?.cancel).toBe("function");
  });
});

describe("pr through start then wait", () => {
  test("compose validates in start and returns the draft from wait", async () => {
    const tool = pr(ctx());
    const found = phases(tool);
    const data = await Effect.runPromise(
      found.start({ ...fields(), action: "compose" } as never, context),
    );
    const done = await Effect.runPromise(found.wait(data as never, context));

    expect(done.output).toEqual({
      status: "composed",
      title: "feat(spectre): compose the pull request title from fields",
      body: expect.stringContaining("## Summary"),
    });
  });

  test("a denied start fails before it starts a job", async () => {
    const denied = {
      permission: {
        assert: () => Effect.fail(new Tool.Error({ message: "denied by policy" })),
      },
      location: {
        directory: "/tmp",
        project: { id: "project", directory: "/tmp", canonical: "/tmp" },
      },
    } as unknown as Plugin.Context;
    const before = jobCount();
    const exit = await Effect.runPromiseExit(
      phases(pr(denied)).start(
        { ...fields(), action: "open", cwd: "/tmp" } as never,
        context,
      ) as never,
    );

    expect(exit._tag).toBe("Failure");
    expect(jobCount()).toBe(before);
  });

  test("a wait in a fresh process resumes from the job data", async () => {
    const found = phases(pr(ctx()));
    const data = {
      job: `job_absent_${process.pid}`,
      input: { cwd: "/tmp", input: { ...fields(), action: "compose" } },
    };
    const done = await Effect.runPromise(found.wait(data as never, context));

    expect(done.output).toMatchObject({ status: "composed" });
  });
});

describe("a job that settles before wait runs", () => {
  test("wait returns the stored result and never invokes the work twice", async () => {
    let calls = 0;
    const before = jobCount();
    const data = startJob({ n: 7 }, async (input) => {
      calls += 1;
      return input.n * 2;
    });
    expect(jobCount()).toBe(before + 1);

    const value = await waitJob(data, async () => {
      calls += 1;
      return -1;
    });

    expect(value).toBe(14);
    expect(calls).toBe(1);
    cancelJob(data);
    expect(jobCount()).toBe(before);
  });
});
