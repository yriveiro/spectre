import { describe, expect, test } from "bun:test";
import { Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { ghStack } from "../../tools/definitions/gh-stack";
import { executeGhStack, Input } from "../../tools/definitions/gh-stack/service";
import { ask, type FakeSpawn, type ProcessCall } from "../stub-process";

const VIEW = JSON.stringify({
  trunk: "main",
  currentBranch: "proto-top",
  branches: [
    {
      name: "proto-layer",
      base: "444eee84b16f4bd65e8ce48e0e93dae4e125ea5f",
      isCurrent: false,
      isMerged: false,
      isQueued: false,
      needsRebase: false,
    },
    {
      name: "proto-top",
      base: "e510a57e643f2181b113c1b6d8f63b892f1bb53a",
      isCurrent: true,
      isMerged: false,
      isQueued: false,
      needsRebase: false,
    },
  ],
});

const fakeWith =
  (
    handler: (
      args: ReadonlyArray<string>,
      stdin?: string,
    ) => { code: number; out: string; err: string },
    calls: Array<ProcessCall> = [],
  ): FakeSpawn =>
  async (program, args, stdin) => {
    calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
    if (args[0] === "extension" && args[1] === "list")
      return { ran: true, out: "gh stack\tgithub/gh-stack\tv0.3.0", err: "", code: 0 };
    const result = handler(args, stdin);
    return { ran: true, out: result.out, err: result.err, code: result.code };
  };

describe("ghStack inspect", () => {
  test("validates the observed view --json shape with optional head and pr", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      executeGhStack("/repo", { action: "inspect" }),
      fakeWith((args) => {
        if (args[0] === "stack" && args[1] === "view" && args[2] === "--json")
          return { code: 0, out: VIEW, err: "" };
        return { code: 1, out: "", err: "unexpected" };
      }, calls),
    );
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(out).toEqual({
      status: "inspected",
      trunk: "main",
      currentBranch: "proto-top",
      branches: [
        {
          name: "proto-layer",
          base: "444eee84b16f4bd65e8ce48e0e93dae4e125ea5f",
          isCurrent: false,
          isMerged: false,
          isQueued: false,
          needsRebase: false,
        },
        {
          name: "proto-top",
          base: "e510a57e643f2181b113c1b6d8f63b892f1bb53a",
          isCurrent: true,
          isMerged: false,
          isQueued: false,
          needsRebase: false,
        },
      ],
    });
  });

  test("a malformed shape fails instead of guessing fields", async () => {
    const out = await ask(
      executeGhStack("/repo", { action: "inspect" }),
      fakeWith((args) =>
        args[0] === "stack"
          ? { code: 0, out: JSON.stringify({ trunk: "main" }), err: "" }
          : { code: 1, out: "", err: "unexpected" },
      ),
    );
    expect(out.status).toBe("failed");
  });

  test("exit 2 reports not-in-stack as a refusal", async () => {
    const out = await ask(
      executeGhStack("/repo", { action: "inspect" }),
      fakeWith((args) =>
        args[0] === "stack"
          ? { code: 2, out: "", err: 'current branch "main" is not part of a stack' }
          : { code: 1, out: "", err: "unexpected" },
      ),
    );
    expect(out).toEqual({
      status: "refused",
      reason: "not-in-stack",
      problems: 'current branch "main" is not part of a stack',
    });
  });
});

describe("ghStack deterministic actions", () => {
  test("init builds fixed argv and maps exit 0", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      executeGhStack("/repo", { action: "init", branch: "feat-a", base: "main" }),
      fakeWith(
        (args) =>
          args[0] === "status" ? { code: 0, out: "", err: "" } : { code: 0, out: "", err: "" },
        calls,
      ),
    );
    expect(out).toEqual({ status: "ok", action: "init", exitCode: 0 });
    const init = calls.find((call) => call.args[0] === "stack");
    expect(init?.args).toEqual(["stack", "init", "--base", "main", "feat-a"]);
  });

  test("add with commit maps fixed flags and skips the clean-tree check", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      executeGhStack("/repo", {
        action: "add",
        branch: "feat-b",
        commit: { message: "Add layer", stageAll: true },
      }),
      fakeWith(() => ({ code: 0, out: "", err: "" }), calls),
    );
    expect(out.status).toBe("ok");
    expect(calls.some((call) => call.args[0] === "status")).toBe(false);
    const add = calls.find((call) => call.args[0] === "stack");
    expect(add?.args).toEqual(["stack", "add", "-m", "Add layer", "-A", "feat-b"]);
  });

  test("a dirty tree refuses sync before invoking gh stack", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      executeGhStack("/repo", { action: "sync" }),
      fakeWith(
        (args) =>
          args[0] === "status"
            ? { code: 0, out: " M file.ts", err: "" }
            : { code: 0, out: "", err: "" },
        calls,
      ),
    );
    expect(out).toEqual({
      status: "refused",
      reason: "precondition",
      problems: "working tree is not clean; commit or stash changes before this gh stack action",
    });
    expect(calls.some((call) => call.args[0] === "stack")).toBe(false);
  });

  test("missing extension returns unavailable without stack calls", async () => {
    const calls: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (args[0] === "extension") return { ran: true, out: "", err: "", code: 0 };
      return { ran: true, out: "", err: "", code: 0 };
    };
    const out = await ask(executeGhStack("/repo", { action: "inspect" }), fake);
    expect(out).toEqual({
      status: "unavailable",
      problems: "the gh-stack extension is not installed",
    });
    expect(calls.some((call) => call.args[0] === "stack")).toBe(false);
  });

  test("exit codes map to typed outcomes", async () => {
    const cases: Array<[number, string]> = [
      [3, "conflict"],
      [7, "conflict"],
      [5, "invalid-target"],
      [6, "disambiguation"],
      [8, "locked"],
      [10, "modify-recovery"],
      [4, "failed"],
    ];
    for (const [code, expected] of cases) {
      const out = await ask(
        executeGhStack("/repo", { action: "sync" }),
        fakeWith((args) =>
          args[0] === "status" ? { code: 0, out: "", err: "" } : { code, out: "", err: "failed" },
        ),
      );
      const got = out.status === "refused" ? out.reason : out.status;
      expect(String(got)).toBe(expected);
    }
  });

  test("exit 9 is unavailable", async () => {
    const out = await ask(
      executeGhStack("/repo", { action: "sync" }),
      fakeWith((args) =>
        args[0] === "status"
          ? { code: 0, out: "", err: "" }
          : { code: 9, out: "", err: "stacked PRs unavailable" },
      ),
    );
    expect(out.status).toBe("unavailable");
  });

  test("branch values that start with a dash refuse before mutation", async () => {
    const out = await ask(
      executeGhStack("/repo", { action: "checkout", target: "--help" }),
      fakeWith(() => ({ code: 0, out: "", err: "" })),
    );
    expect(out.status).toBe("refused");
  });
});

describe("ghStack schema and durability", () => {
  test("modify and unstack are not accepted actions", async () => {
    for (const action of ["modify", "unstack"]) {
      const exit = (
        Effect as unknown as { runSyncExit: (e: unknown) => { _tag: string } }
      ).runSyncExit(
        (
          Schema as unknown as { decodeUnknownExit: (s: unknown) => (v: unknown) => unknown }
        ).decodeUnknownExit(Input)({ action }),
      );
      const result = { _tag: exit._tag === "Success" ? "Right" : "Left" };
      expect(result._tag).toBe("Left");
    }
  });

  test("durable phases expose start, wait, cancel", () => {
    const ctx = { location: { project: { id: "p", directory: "/d", canonical: "/d" } } } as never;
    const found = Tool.durablePhases(ghStack(ctx).execute);
    expect(found).toBeDefined();
    expect(typeof found?.start).toBe("function");
    expect(typeof found?.wait).toBe("function");
    expect(typeof found?.cancel).toBe("function");
  });

  test("inspect does not assert a write permission", async () => {
    // smoke: inspect path runs without worktree permission assertion handled in service start
    const ctx = { location: { project: { id: "p", directory: "/d", canonical: "/d" } } } as never;
    const tool = ghStack(ctx);
    const found = Tool.durablePhases(tool.execute)!;
    const tc = {
      sessionID: "ses_test" as never,
      agent: "build" as never,
      messageID: "msg" as never,
      id: "call" as never,
      progress: () => ({}) as never,
      tool: { call: () => ({}) as never },
    } as never;
    const data = await (Effect.runPromise as (e: unknown) => Promise<unknown>)(
      (found.start as (i: unknown, c: unknown) => unknown)({ action: "inspect" }, tc) as unknown,
    );
    expect(data).toBeDefined();
  });
});
