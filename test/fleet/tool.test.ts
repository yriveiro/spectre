import { describe, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import { Tool } from "@opencode/plugin/effect";
import { DateTime, Effect } from "effect";
import { fleet } from "../../tools/definitions/fleet";
import { GENERATED_MARKER } from "../../tools/definitions/fleet/render";
import { acquireBoardLock, releaseBoardLock } from "../../tools/definitions/fleet/store";
import { useTempDirs } from "../fixture";
import { allowPermission } from "../permission";
import { toolContext } from "../tool-context";
import { jsonc, validProfile, writeWorkspace } from "./fixture";

const temp = useTempDirs("fleet-tool");

const context = (
  directory: string,
  options?: {
    readonly canonical?: string;
    readonly sessionDirectory?: string;
    readonly denied?: boolean;
  },
): Plugin.Context =>
  ({
    location: {
      directory,
      project: { canonical: options?.canonical ?? directory },
    },
    permission: options?.denied
      ? { assert: () => Effect.fail(new Tool.Error({ message: "fleet denied" })) }
      : allowPermission(),
    session: {
      get: () =>
        options?.sessionDirectory === undefined
          ? Effect.fail(new Error("no session"))
          : Effect.succeed({ location: { directory: options.sessionDirectory } }),
    },
  }) as unknown as Plugin.Context;

type TestOutput = {
  readonly action: string;
  readonly status: string;
  readonly problems: ReadonlyArray<string>;
  readonly counts?: {
    readonly initiatives: number;
    readonly epics: number;
    readonly tasks: number;
  };
  readonly total?: number;
  readonly rows?: ReadonlyArray<{
    readonly id: string;
    readonly state?: string;
    readonly engineer?: string;
    readonly ready?: boolean;
    readonly skills?: ReadonlyArray<string>;
    readonly claim?: {
      readonly sessionID: string;
      readonly claimedAt: string;
      readonly worktree?: string;
    };
  }>;
  readonly contributions?: ReadonlyArray<{ readonly level: string }>;
  readonly effective?: ReadonlyArray<{ readonly skill: string }>;
  readonly files?: ReadonlyArray<{
    readonly role: string;
    readonly path: string;
    readonly changed: boolean;
  }>;
  readonly path?: string;
  readonly id?: string;
  readonly state?: string;
  readonly directory?: string;
  readonly running?: boolean;
  readonly claim?: {
    readonly sessionID: string;
    readonly claimedAt: string;
    readonly worktree?: string;
    readonly workerSessionID?: string;
  };
  readonly unblocked?: ReadonlyArray<{
    readonly id: string;
    readonly kind: string;
    readonly initiative?: string;
    readonly managerSessionID?: string;
  }>;
};

const invoke = async (
  ctx: Plugin.Context,
  input: unknown,
  sessionID = "ses_test",
): Promise<TestOutput> => {
  const tool = fleet(ctx);
  const result = await Effect.runPromise(tool.execute(input as never, toolContext(sessionID)));
  return result.output as unknown as TestOutput;
};

describe("tools.spectre.fleet", () => {
  test("factory registers the fleet tool with the right options", () => {
    const root = temp("factory");
    const tool = fleet(context(root));
    expect(tool.name).toBe("fleet");
    expect(tool.options).toMatchObject({
      namespace: "spectre",
      permission: "fleet",
      codemode: true,
    });
  });

  test("validate profile and board, then agents drift before and after render", async () => {
    const root = temp("validate");
    await writeWorkspace(root);
    const ctx = context(root);
    const profile = await invoke(ctx, { action: "validate", target: "profile" });
    expect(profile.status).toBe("valid");
    const board = await invoke(ctx, { action: "validate", target: "board" });
    expect(board.status).toBe("valid");
    expect(board.counts).toEqual({ initiatives: 1, epics: 1, tasks: 2 });
    const agents = await invoke(ctx, { action: "validate", target: "agents" });
    expect(agents.status).toBe("invalid");
    expect(agents.problems.join(" ")).toContain(".opencode/agents/fleet-manager.md");
    const missingSource = validProfile();
    missingSource.roles["engineer-worker"].sources[0]!.path = "missing.md";
    await Bun.write(join(root, ".spectre", "fleet.jsonc"), jsonc(missingSource));
    const invalidProfile = await invoke(ctx, { action: "validate", target: "profile" });
    expect(invalidProfile.status).toBe("invalid");
    expect(invalidProfile.problems.join(" ")).toContain("missing.md");
  });

  test("quality, readiness, and query expose derived data deterministically", async () => {
    const root = temp("query");
    await writeWorkspace(root);
    const ctx = context(root);
    const quality = await invoke(ctx, { action: "quality", item: "tsk-ready-query" });
    expect(quality.status).toBe("ok");
    expect(quality.contributions?.map((one) => one.level)).toEqual(["initiative", "epic", "task"]);
    expect(quality.effective?.map((row) => row.skill)).toEqual([
      "principle-make-states-unrepresentable",
      "principle-model-the-domain",
      "tdd",
    ]);
    expect((await invoke(ctx, { action: "quality", item: "tsk-missing" })).status).toBe("missing");

    const readiness = await invoke(ctx, { action: "readiness" });
    expect(readiness.rows?.map((row) => row.id)).toEqual([
      "ini-agent-fleet",
      "epi-board-core",
      "tsk-quality-union",
      "tsk-ready-query",
    ]);
    expect(readiness.rows?.find((row) => row.id === "tsk-ready-query")?.ready).toBe(true);
    const one = await invoke(ctx, { action: "readiness", item: "tsk-ready-query" });
    expect(one.rows).toHaveLength(1);
    expect((await invoke(ctx, { action: "readiness", item: "tsk-missing" })).status).toBe(
      "missing",
    );

    const query = await invoke(ctx, { action: "query", kind: "task", ready: true });
    expect(query.rows?.map((row) => row.id)).toEqual(["tsk-ready-query"]);
    expect(query.total).toBe(1);
    expect(query.rows?.[0]?.skills).toContain("tdd");
    const allTasks = await invoke(ctx, { action: "query", kind: "task" });
    expect(allTasks.total).toBe(2);
    expect((await invoke(ctx, { action: "query", limit: 1 })).rows).toHaveLength(1);
  });

  test("add and edit mutate the board only with valid data", async () => {
    const root = temp("mutate");
    await writeWorkspace(root);
    const ctx = context(root);
    const added = await invoke(ctx, {
      action: "add",
      kind: "initiative",
      id: "ini-second",
      title: "Second initiative",
      outcome: "A second initiative exists on the local board.",
      acceptanceCriteria: ["It is stored as a JSONC file."],
      scope: "docs",
      deliverable: "A second initiative file",
      quality: [{ skill: "tdd", reason: "Add a fixture for the new item." }],
    });
    expect(added.status).toBe("added");
    expect(added.path).toContain("initiatives/ini-second.jsonc");
    const stored = JSON.parse(
      await Bun.file(join(root, ".spectre", "fleet", "initiatives", "ini-second.jsonc")).text(),
    );
    expect(stored.state).toBe("open");
    expect(stored.id).toBe("ini-second");

    const duplicate = await invoke(ctx, {
      action: "add",
      kind: "initiative",
      id: "ini-second",
      title: "Duplicate",
      outcome: "Duplicate should fail.",
      acceptanceCriteria: ["Rejected."],
      scope: "docs",
      deliverable: "Nothing",
      quality: [{ skill: "tdd", reason: "Not needed." }],
    });
    expect(duplicate.status).toBe("rejected");

    const missingParent = await invoke(ctx, {
      action: "add",
      kind: "task",
      id: "tsk-orphan",
      epic: "epi-missing",
      title: "Orphan task",
      outcome: "Orphan tasks are rejected.",
      acceptanceCriteria: ["Rejected."],
      scope: "docs",
      deliverable: "Nothing",
      quality: [{ skill: "tdd", reason: "Not needed." }],
    });
    expect(missingParent.status).toBe("rejected");

    const edited = await invoke(ctx, {
      action: "edit",
      id: "tsk-ready-query",
      patch: { title: "Readiness is computed" },
    });
    expect(edited.status).toBe("updated");
    const editedFile = JSON.parse(
      await Bun.file(join(root, ".spectre", "fleet", "tasks", "tsk-ready-query.jsonc")).text(),
    );
    expect(editedFile.title).toBe("Readiness is computed");
    expect(editedFile.state).toBe("open");

    const statePatch = await invoke(ctx, {
      action: "edit",
      id: "tsk-ready-query",
      patch: { state: "done" },
    });
    expect(statePatch.status).toBe("rejected");
    expect(
      (await invoke(ctx, { action: "edit", id: "tsk-missing", patch: { title: "No" } })).status,
    ).toBe("missing");
  });

  test("add is rejected from a linked worktree session", async () => {
    const root = temp("canonical");
    const feature = temp("feature");
    await writeWorkspace(root);
    await mkdir(feature, { recursive: true });
    const ctx = context(root, { canonical: root, sessionDirectory: feature });
    const added = await invoke(ctx, {
      action: "add",
      kind: "initiative",
      id: "ini-feature",
      title: "Feature initiative",
      outcome: "Worktree writes are rejected.",
      acceptanceCriteria: ["Rejected."],
      scope: "docs",
      deliverable: "Nothing",
      quality: [{ skill: "tdd", reason: "Not needed." }],
    });
    expect(added.status).toBe("rejected");
    expect(added.problems.join(" ")).toContain("canonical");
  });

  test("render writes owned agents, reports unchanged, and validates clean", async () => {
    const root = temp("render");
    await writeWorkspace(root);
    const ctx = context(root);
    const rendered = await invoke(ctx, { action: "render" });
    expect(rendered.status).toBe("written");
    expect(rendered.files).toHaveLength(7);
    expect(rendered.files?.every((one) => one.changed)).toBe(true);
    const engineer = await Bun.file(join(root, ".opencode", "agents", "engineer-worker.md")).text();
    expect(engineer).toContain(GENERATED_MARKER);
    expect(engineer).toContain("`tdd`");

    const second = await invoke(ctx, { action: "render" });
    expect(second.status).toBe("unchanged");
    expect(second.files?.every((one) => one.changed === false)).toBe(true);

    const validate = await invoke(ctx, { action: "validate" });
    expect(validate.status).toBe("valid");

    await Bun.write(join(root, ".opencode", "agents", "engineer-worker.md"), "user-owned agent\n");
    const unowned = await invoke(ctx, { action: "render" });
    expect(unowned.status).toBe("rejected");
    expect(unowned.problems.join(" ")).toContain("engineer-worker.md");
  });

  test("render and mutation refuse when the fleet permission is denied", async () => {
    const root = temp("denied");
    await writeWorkspace(root);
    const ctx = context(root, { denied: true });
    await expect(invoke(ctx, { action: "render" })).rejects.toThrow("fleet denied");
    expect(await Bun.file(join(root, ".opencode", "agents", "engineer-worker.md")).exists()).toBe(
      false,
    );
    await expect(
      invoke(ctx, {
        action: "add",
        kind: "initiative",
        id: "ini-denied",
        title: "Denied",
        outcome: "Denied write.",
        acceptanceCriteria: ["Rejected."],
        scope: "docs",
        deliverable: "Nothing",
        quality: [{ skill: "tdd", reason: "Not needed." }],
      }),
    ).rejects.toThrow("fleet denied");
  });

  test("claim, release, and complete enforce session ownership and board invariants", async () => {
    const root = temp("claim-lifecycle");
    await writeWorkspace(root, { depState: "done" });
    const ctx = context(root);

    const claimed = await invoke(
      ctx,
      { action: "claim", id: "tsk-ready-query", worktree: "feat-ready-query" },
      "ses_mgr_a",
    );
    expect(claimed.status).toBe("claimed");
    expect(claimed.claim?.sessionID).toBe("ses_mgr_a");
    expect(claimed.claim?.worktree).toBe("feat-ready-query");

    const idempotent = await invoke(
      ctx,
      { action: "claim", id: "tsk-ready-query", workerSessionID: "ses_eng_1" },
      "ses_mgr_a",
    );
    expect(idempotent.status).toBe("claimed");
    expect(idempotent.claim?.sessionID).toBe("ses_mgr_a");
    expect(idempotent.claim?.workerSessionID).toBe("ses_eng_1");
    expect(idempotent.claim?.worktree).toBe("feat-ready-query");

    const conflict = await invoke(ctx, { action: "claim", id: "tsk-ready-query" }, "ses_mgr_b");
    expect(conflict.status).toBe("conflict");
    expect(conflict.claim?.sessionID).toBe("ses_mgr_a");

    const queried = await invoke(ctx, { action: "query", state: "claimed" }, "ses_mgr_a");
    expect(queried.rows?.map((one) => one.id)).toEqual(["tsk-ready-query"]);
    expect(queried.rows?.[0]?.claim?.sessionID).toBe("ses_mgr_a");

    const releaseConflict = await invoke(
      ctx,
      { action: "release", id: "tsk-ready-query" },
      "ses_mgr_b",
    );
    expect(releaseConflict.status).toBe("conflict");

    const completeConflict = await invoke(
      ctx,
      { action: "complete", id: "tsk-ready-query" },
      "ses_mgr_b",
    );
    expect(completeConflict.status).toBe("conflict");

    const forcedRelease = await invoke(
      ctx,
      { action: "release", id: "tsk-ready-query", force: true },
      "ses_mgr_b",
    );
    expect(forcedRelease.status).toBe("released");

    const blockedEpic = await invoke(
      ctx,
      { action: "complete", id: "epi-board-core" },
      "ses_mgr_a",
    );
    expect(blockedEpic.status).toBe("rejected");
    expect(blockedEpic.problems.join(" ")).toContain("open task");

    const doneTask = await invoke(ctx, { action: "complete", id: "tsk-ready-query" }, "ses_mgr_a");
    expect(doneTask.status).toBe("completed");
    expect(doneTask.state).toBe("done");

    const doneEpic = await invoke(ctx, { action: "complete", id: "epi-board-core" }, "ses_mgr_a");
    expect(doneEpic.status).toBe("completed");
    expect(doneEpic.state).toBe("done");
  });

  test("readiness and query filter by initiative for multi-fleet-manager isolation", async () => {
    const root = temp("initiative-scope");
    await writeWorkspace(root, { depState: "done" });
    const ctx = context(root);

    await invoke(ctx, {
      action: "add",
      kind: "initiative",
      id: "ini-second",
      title: "Second initiative",
      outcome: "Independent tenant.",
      acceptanceCriteria: ["Isolated."],
      scope: "tools/definitions/fleet",
      deliverable: "Second board",
      quality: [{ skill: "tdd", reason: "Tests first." }],
    });

    const readiness = await invoke(ctx, { action: "readiness", initiative: "ini-second" });
    expect(readiness.status).toBe("ok");
    expect(readiness.rows?.map((one) => one.id)).toEqual(["ini-second"]);

    const queried = await invoke(ctx, { action: "query", initiative: "ini-agent-fleet" });
    expect(queried.rows?.map((one) => one.id)).not.toContain("ini-second");
    expect(queried.rows?.map((one) => one.id)).toContain("tsk-ready-query");
  });

  test("recovers a stale board lock and surfaces unreadable kind directories", async () => {
    const root = temp("lock-and-dir");
    await writeWorkspace(root, { depState: "done" });
    const ctx = context(root);

    const lockDir = join(root, ".spectre", "fleet", ".lock");
    await mkdir(lockDir, { recursive: true });
    await Bun.write(
      join(lockDir, "owner.json"),
      JSON.stringify({ pid: 999999, at: Date.now() - 60_000, owner: "ses_crashed" }),
    );
    const race = await Promise.all([
      Effect.runPromise(Effect.result(acquireBoardLock(root, { owner: "ses_a" }))),
      Effect.runPromise(Effect.result(acquireBoardLock(root, { owner: "ses_b" }))),
    ]);
    const winners = race.filter((one) => one._tag === "Success");
    expect(winners).toHaveLength(1);
    await Effect.runPromise(releaseBoardLock(root, "wrong-token"));
    const stillLocked = await Effect.runPromise(Effect.result(acquireBoardLock(root)));
    expect(stillLocked._tag).toBe("Failure");
    await Effect.runPromise(releaseBoardLock(root, winners[0]!.success));

    const claimed = await invoke(ctx, { action: "claim", id: "tsk-ready-query" }, "ses_fresh");
    expect(claimed.status).toBe("claimed");

    const brokenRoot = temp("unreadable-dir");
    await mkdir(join(brokenRoot, ".spectre", "fleet"), { recursive: true });
    await Bun.write(join(brokenRoot, ".spectre", "fleet.jsonc"), jsonc(validProfile()));
    await Bun.write(join(brokenRoot, ".spectre", "fleet", "tasks"), "not-a-directory\n");
    const validated = await invoke(context(brokenRoot), { action: "validate", target: "board" });
    expect(validated.status).toBe("invalid");
    expect(validated.problems.join(" ")).toContain("tasks");
  });

  test("complete returns newly unblocked items with their initiative managerSessionID", async () => {
    const root = temp("unblocked-wakeup");
    await writeWorkspace(root, { depState: "open" });
    const ctx = context(root);

    const registered = await invoke(ctx, {
      action: "edit",
      id: "ini-agent-fleet",
      patch: { managerSessionID: "ses_mgr_primary" },
    });
    expect(registered.status).toBe("updated");

    const completed = await invoke(ctx, { action: "complete", id: "tsk-quality-union" });
    expect(completed.status).toBe("completed");
    expect(completed.unblocked).toEqual([
      {
        id: "tsk-ready-query",
        kind: "task",
        initiative: "ini-agent-fleet",
        managerSessionID: "ses_mgr_primary",
      },
    ]);
  });

  test("session readback reports directory and running from busy and idle", async () => {
    const root = temp("session-readback");
    await mkdir(root, { recursive: true });
    const info = (directory: string, busy?: number, idle?: number) => ({
      location: { directory },
      time: {
        ...(busy === undefined ? {} : { busy: DateTime.makeUnsafe(busy) }),
        ...(idle === undefined ? {} : { idle: DateTime.makeUnsafe(idle) }),
      },
    });
    const sessions: Record<string, unknown> = {
      ses_busy: info("/worktrees/feature", 2000, 1000),
      ses_idle: info("/worktrees/feature", 1000, 2000),
      ses_settled: info("/worktrees/feature", undefined, 2000),
    };
    const ctx = {
      location: { directory: root, project: { canonical: root } },
      permission: allowPermission(),
      session: {
        get: ({ sessionID }: { readonly sessionID: string }) => {
          const found = sessions[sessionID];
          return found === undefined
            ? Effect.fail(new Error(`no session ${sessionID}`))
            : Effect.succeed(found);
        },
      },
    } as unknown as Plugin.Context;

    const busy = await invoke(ctx, { action: "session", sessionID: "ses_busy" });
    expect(busy.status).toBe("ok");
    expect(busy.directory).toBe("/worktrees/feature");
    expect(busy.running).toBe(true);

    const idle = await invoke(ctx, { action: "session", sessionID: "ses_idle" });
    expect(idle.status).toBe("ok");
    expect(idle.running).toBe(false);

    const settled = await invoke(ctx, { action: "session", sessionID: "ses_settled" });
    expect(settled.status).toBe("ok");
    expect(settled.running).toBe(false);

    const failed = await invoke(ctx, { action: "session", sessionID: "ses_missing" });
    expect(failed.status).toBe("failed");
    expect(failed.problems.length).toBeGreaterThan(0);
  });

  test("tasks record engineer type (worker or refactor) and query filters by it", async () => {
    const root = temp("engineer-type");
    await writeWorkspace(root, { depState: "done" });
    const ctx = context(root);

    const added = await invoke(ctx, {
      action: "add",
      kind: "task",
      id: "tsk-split-module",
      epic: "epi-board-core",
      engineer: "refactor",
      title: "Split board module",
      outcome: "Module boundaries cleanly separated.",
      acceptanceCriteria: ["Existing tests pass."],
      scope: "tools/definitions/fleet/board.ts",
      deliverable: "Split parser modules",
      quality: [{ skill: "tdd", reason: "Behavioral parity." }],
    });
    expect(added.status).toBe("added");

    const refactors = await invoke(ctx, { action: "query", kind: "task", engineer: "refactor" });
    expect(refactors.rows?.map((one) => ({ id: one.id, engineer: one.engineer }))).toEqual([
      { id: "tsk-split-module", engineer: "refactor" },
    ]);

    const workers = await invoke(ctx, { action: "query", kind: "task", engineer: "worker" });
    expect(workers.rows?.map((one) => one.id)).toContain("tsk-ready-query");
    expect(workers.rows?.map((one) => one.id)).not.toContain("tsk-split-module");
  });
});
