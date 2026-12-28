import { describe, expect, test } from "bun:test";
import type { Board, BoardItem, Task } from "../../tools/definitions/fleet/board";
import { parseItemFile } from "../../tools/definitions/fleet/board";
import {
  computeReadiness,
  effectiveQualityOf,
  readinessRows,
} from "../../tools/definitions/fleet/readiness";
import {
  clone,
  DONE_DEP_TASK,
  jsonc,
  KNOWN_SKILLS,
  VALID_EPIC,
  VALID_INITIATIVE,
  VALID_TASK,
} from "./fixture";

const parse = (kind: "initiative" | "epic" | "task", raw: unknown) => {
  const id = (raw as { id: string }).id;
  const item = parseItemFile(kind, `${id}.jsonc`, jsonc(raw), KNOWN_SKILLS);
  if (item.item === undefined) throw new Error(item.problems.join("\n"));
  return item.item;
};

const fixtureBoard = (): Board => ({
  initiatives: [parse("initiative", VALID_INITIATIVE) as Board["initiatives"][number]],
  epics: [parse("epic", VALID_EPIC) as Board["epics"][number]],
  tasks: [
    parse("task", DONE_DEP_TASK) as Board["tasks"][number],
    parse("task", VALID_TASK) as Board["tasks"][number],
  ],
});

const taskOf = (board: Board, id: string): Task => {
  const table = new Map<string, Task>();
  for (const task of board.tasks) table.set(task.id, task);
  const found = table.get(id);
  if (found === undefined) throw new Error(`no task ${id} on this board`);
  return found;
};

const withTask = (board: Board, task: Task): Board => {
  const tasks = board.tasks.flatMap((one) => (one.id === task.id ? [task] : [one]));
  return { ...board, tasks };
};

const withItem = (board: Board, item: BoardItem): Board => {
  if (item.kind === "initiative") {
    return {
      ...board,
      initiatives: board.initiatives.map((one) => (one.id === item.id ? item : one)),
    };
  }
  if (item.kind === "epic") {
    return { ...board, epics: board.epics.map((one) => (one.id === item.id ? item : one)) };
  }
  return withTask(board, item);
};

describe("effective quality", () => {
  test("unions initiative, epic, and task entries with provenance", () => {
    const board = fixtureBoard();
    const task = taskOf(board, "tsk-ready-query");
    const quality = effectiveQualityOf(board, task, KNOWN_SKILLS);
    expect(quality.problems).toEqual([]);
    expect(quality.contributions.map((one) => one.level)).toEqual(["initiative", "epic", "task"]);
    expect(quality.effective.map((row) => row.skill)).toEqual([
      "principle-make-states-unrepresentable",
      "principle-model-the-domain",
      "tdd",
    ]);
    expect(quality.effective[0]?.reasons).toEqual([
      {
        level: "epic",
        item: "epi-board-core",
        reason: "Unknown keys and wrong kinds are refused at the boundary.",
      },
    ]);
  });

  test("same skill with the same reason dedupes; different reason conflicts", () => {
    const board = fixtureBoard();
    const task = taskOf(board, "tsk-ready-query");
    const same = withTask(board, {
      ...task,
      quality: [
        ...task.quality,
        {
          skill: "principle-model-the-domain",
          reason: "The board models the fleet domain explicitly.",
        },
      ],
    });
    const ok = effectiveQualityOf(same, taskOf(same, task.id), KNOWN_SKILLS);
    expect(ok.problems).toEqual([]);
    expect(
      ok.effective.find((row) => row.skill === "principle-model-the-domain")?.reasons,
    ).toHaveLength(2);

    const conflict = withTask(board, {
      ...task,
      quality: [
        ...task.quality,
        { skill: "principle-model-the-domain", reason: "Different reason." },
      ],
    });
    const bad = effectiveQualityOf(conflict, taskOf(conflict, task.id), KNOWN_SKILLS);
    expect(bad.problems.join(" ")).toContain("conflicting reason");
  });

  test("missing parent yields missing-ancestor problem", () => {
    const board = fixtureBoard();
    const orphan = parse("task", { ...VALID_TASK, epic: "epi-missing" }) as Task;
    const withOrphan: Board = { ...board, tasks: [...board.tasks, orphan] };
    const quality = effectiveQualityOf(withOrphan, orphan, KNOWN_SKILLS);
    expect(quality.problems.join(" ")).toContain("missing-ancestor");
  });

  test("unknown skill yields a problem", () => {
    const board = fixtureBoard();
    const task = taskOf(board, "tsk-ready-query");
    const bad = withTask(board, {
      ...task,
      quality: [...task.quality, { skill: "no-such-skill", reason: "Bad." }],
    });
    const quality = effectiveQualityOf(bad, taskOf(bad, task.id), KNOWN_SKILLS);
    expect(quality.problems.join(" ")).toContain("unknown skill");
  });
});

describe("readiness", () => {
  test("open task with done dependency and valid quality is ready", () => {
    const board = fixtureBoard();
    const row = computeReadiness(taskOf(board, "tsk-ready-query"), board, KNOWN_SKILLS);
    expect(row).toEqual({ ready: true, reasons: [] });
  });

  test("changing dependency state changes readiness deterministically", () => {
    const board = fixtureBoard();
    const task = taskOf(board, "tsk-ready-query");
    for (const [state, expected] of [
      ["open", "dependency"],
      ["claimed", "dependency"],
      ["cancelled", "cancelled"],
    ] as const) {
      const dep = taskOf(board, "tsk-quality-union");
      const changed = withTask(board, { ...dep, state });
      const row = computeReadiness(task, changed, KNOWN_SKILLS);
      expect(row.ready).toBe(false);
      expect(row.reasons.join(" ")).toContain(expected);
    }
  });

  test("claimed, done, and cancelled items are not ready", () => {
    const board = fixtureBoard();
    const task = taskOf(board, "tsk-ready-query");
    for (const state of ["claimed", "done", "cancelled"] as const) {
      const changedTask = { ...task, state };
      const changed = withTask(board, changedTask);
      const row = computeReadiness(changedTask, changed, KNOWN_SKILLS);
      expect(row.ready).toBe(false);
      expect(row.reasons.join(" ")).toContain("state");
    }
  });

  test("quality conflict and ancestor cancellation block readiness", () => {
    const board = fixtureBoard();
    const task = taskOf(board, "tsk-ready-query");
    const bad = withTask(board, {
      ...task,
      quality: [...task.quality, { skill: "principle-model-the-domain", reason: "Other." }],
    });
    expect(computeReadiness(taskOf(bad, task.id), bad, KNOWN_SKILLS).reasons.join(" ")).toContain(
      "quality",
    );

    const initiative = board.initiatives[0];
    if (initiative === undefined) throw new Error("missing initiative");
    const abandoned = withItem(board, { ...initiative, state: "cancelled" });
    expect(computeReadiness(task, abandoned, KNOWN_SKILLS).reasons.join(" ")).toContain("ancestor");
  });

  test("rows are ordered initiative, epic, task, then id", () => {
    const rows = readinessRows(fixtureBoard(), KNOWN_SKILLS);
    expect(rows.map((row) => row.id)).toEqual([
      "ini-agent-fleet",
      "epi-board-core",
      "tsk-quality-union",
      "tsk-ready-query",
    ]);
  });

  test("fixture accepted by readiness contains no stored derived fields", () => {
    const board = fixtureBoard();
    const raw = clone(taskOf(board, "tsk-ready-query")) as Record<string, unknown>;
    expect("ready" in raw).toBe(false);
    expect("effectiveQuality" in raw).toBe(false);
  });
});
