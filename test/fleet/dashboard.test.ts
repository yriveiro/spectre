import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { fleet } from "../../tools/definitions/fleet";
import { useTempDirs } from "../fixture";
import { allowPermission } from "../permission";
import { toolContext } from "../tool-context";
import { writeWorkspace } from "./fixture";

const temp = useTempDirs("fleet-dashboard");

const context = (directory: string): Plugin.Context =>
  ({
    location: { directory, project: { canonical: directory } },
    permission: allowPermission(),
    session: { get: () => Effect.fail(new Error("no session")) },
  }) as unknown as Plugin.Context;

type TestOutput = {
  readonly action: string;
  readonly status: string;
  readonly problems: ReadonlyArray<string>;
  readonly totals?: {
    readonly initiatives: number;
    readonly epics: number;
    readonly tasks: number;
    readonly done: number;
    readonly cancelled: number;
    readonly ready: number;
  };
  readonly initiatives?: ReadonlyArray<{
    readonly id: string;
    readonly percent: number;
    readonly epicsDone: number;
    readonly tasksDone: number;
    readonly tasksTotal: number;
    readonly ready: ReadonlyArray<string>;
    readonly blocked: ReadonlyArray<{
      readonly id: string;
      readonly reasons: ReadonlyArray<string>;
    }>;
  }>;
  readonly ready?: ReadonlyArray<{ readonly id: string; readonly ready: boolean }>;
};

const invoke = async (ctx: Plugin.Context, input: unknown): Promise<TestOutput> => {
  const tool = fleet(ctx);
  const result = await Effect.runPromise(tool.execute(input as never, toolContext("ses_test")));
  return result.output as unknown as TestOutput;
};

describe("tools.spectre.fleet dashboard", () => {
  test("rolls progress up per initiative and lists ready and blocked tasks", async () => {
    const root = temp("ok");
    await writeWorkspace(root, { depState: "done", includeCancelled: true });
    const out = await invoke(context(root), { action: "dashboard" });

    expect(out.status).toBe("ok");
    expect(out.problems).toEqual([]);
    expect(out.totals).toEqual({
      initiatives: 1,
      epics: 1,
      tasks: 3,
      done: 1,
      cancelled: 1,
      ready: 3,
    });
    expect(out.initiatives).toHaveLength(1);
    const [ini] = out.initiatives ?? [];
    expect(ini?.id).toBe("ini-agent-fleet");
    expect(ini?.percent).toBe(50);
    expect(ini?.epicsDone).toBe(0);
    expect(ini?.tasksDone).toBe(1);
    expect(ini?.tasksTotal).toBe(2);
    expect(ini?.ready).toEqual(["tsk-ready-query"]);
    expect(ini?.blocked).toEqual([]);
    expect(out.ready?.filter((row) => row.ready).map((row) => row.id)).toEqual([
      "ini-agent-fleet",
      "epi-board-core",
      "tsk-ready-query",
    ]);
  });

  test("a non-done dependency blocks the task and drops progress to zero", async () => {
    const root = temp("blocked");
    await writeWorkspace(root, { depState: "open", includeCancelled: true });
    const out = await invoke(context(root), { action: "dashboard" });

    const [ini] = out.initiatives ?? [];
    expect(ini?.percent).toBe(0);
    expect(ini?.ready).toEqual([]);
    expect(ini?.blocked.map((row) => row.id)).toEqual(["tsk-quality-union", "tsk-ready-query"]);
    expect(ini?.blocked[1]?.reasons.join(" ")).toContain("tsk-quality-union");
    expect(out.totals?.ready).toBe(2);
  });

  test("board problems degrade the status and name the broken file", async () => {
    const root = temp("broken");
    await writeWorkspace(root, { depState: "done", brokenTask: true, includeCancelled: true });
    const out = await invoke(context(root), { action: "dashboard" });

    expect(out.status).toBe("degraded");
    expect(out.problems.join(" ")).toContain("tsk-ready-query.jsonc");
    expect(out.totals?.tasks).toBe(2);
  });
});
