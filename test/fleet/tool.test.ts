import { describe, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import { Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { fleet } from "../../tools/definitions/fleet";
import { GENERATED_MARKER } from "../../tools/definitions/fleet/render";
import { useTempDirs } from "../fixture";
import { allowPermission } from "../permission";
import { toolContext } from "../tool-context";
import {
  DONE_DEP_TASK,
  jsonc,
  VALID_EPIC,
  VALID_INITIATIVE,
  VALID_TASK,
  validProfile,
} from "./fixture";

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
    readonly ready?: boolean;
    readonly skills?: ReadonlyArray<string>;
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
};

const invoke = async (ctx: Plugin.Context, input: unknown): Promise<TestOutput> => {
  const tool = fleet(ctx);
  const result = await Effect.runPromise(tool.execute(input as never, toolContext("ses_test")));
  return result.output as unknown as TestOutput;
};

const writeWorkspace = async (root: string, profile = validProfile()): Promise<void> => {
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "test"), { recursive: true });
  await Bun.write(join(root, "AGENTS.md"), "# rules\n");
  await mkdir(join(root, ".spectre", "fleet", "initiatives"), { recursive: true });
  await mkdir(join(root, ".spectre", "fleet", "epics"), { recursive: true });
  await mkdir(join(root, ".spectre", "fleet", "tasks"), { recursive: true });
  await Bun.write(join(root, ".spectre", "fleet.jsonc"), jsonc(profile));
  await Bun.write(
    join(root, ".spectre", "fleet", "initiatives", "ini-agent-fleet.jsonc"),
    jsonc(VALID_INITIATIVE),
  );
  await Bun.write(
    join(root, ".spectre", "fleet", "epics", "epi-board-core.jsonc"),
    jsonc(VALID_EPIC),
  );
  await Bun.write(
    join(root, ".spectre", "fleet", "tasks", "tsk-quality-union.jsonc"),
    jsonc(DONE_DEP_TASK),
  );
  await Bun.write(
    join(root, ".spectre", "fleet", "tasks", "tsk-ready-query.jsonc"),
    jsonc(VALID_TASK),
  );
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
    missingSource.roles.engineer.sources[0]!.path = "missing.md";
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
    expect(rendered.files).toHaveLength(6);
    expect(rendered.files?.every((one) => one.changed)).toBe(true);
    const engineer = await Bun.file(join(root, ".opencode", "agents", "engineer.md")).text();
    expect(engineer).toContain(GENERATED_MARKER);
    expect(engineer).toContain("`tdd`");

    const second = await invoke(ctx, { action: "render" });
    expect(second.status).toBe("unchanged");
    expect(second.files?.every((one) => one.changed === false)).toBe(true);

    const validate = await invoke(ctx, { action: "validate" });
    expect(validate.status).toBe("valid");

    await Bun.write(join(root, ".opencode", "agents", "engineer.md"), "user-owned agent\n");
    const unowned = await invoke(ctx, { action: "render" });
    expect(unowned.status).toBe("rejected");
    expect(unowned.problems.join(" ")).toContain("engineer.md");
  });

  test("render and mutation refuse when the fleet permission is denied", async () => {
    const root = temp("denied");
    await writeWorkspace(root);
    const ctx = context(root, { denied: true });
    await expect(invoke(ctx, { action: "render" })).rejects.toThrow("fleet denied");
    expect(await Bun.file(join(root, ".opencode", "agents", "engineer.md")).exists()).toBe(false);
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
});
