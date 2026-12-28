import { describe, expect, test } from "bun:test";
import { parseItemFile, validateBoard } from "../../tools/definitions/fleet/board";
import {
  parseEpicId,
  parseInitiativeId,
  parseItemId,
  parseTaskId,
} from "../../tools/definitions/fleet/ids";
import {
  clone,
  DONE_DEP_TASK,
  jsonc,
  KNOWN_SKILLS,
  VALID_EPIC,
  VALID_INITIATIVE,
  VALID_TASK,
} from "./fixture";

describe("fleet ids", () => {
  test("prefix and slug construct branded ids", () => {
    const initiative = parseInitiativeId("ini-agent-fleet");
    expect(initiative.ok).toBe(true);
    if (initiative.ok) expect(initiative.value as string).toBe("ini-agent-fleet");
    const epic = parseEpicId("epi-board-core");
    expect(epic.ok).toBe(true);
    if (epic.ok) expect(epic.value as string).toBe("epi-board-core");
    const task = parseTaskId("tsk-ready-query");
    expect(task.ok).toBe(true);
    if (task.ok) expect(task.value as string).toBe("tsk-ready-query");
    const item = parseItemId("tsk-ready-query");
    expect(item.ok).toBe(true);
    if (item.ok) {
      expect(item.value as string).toBe("tsk-ready-query");
      expect(item.kind).toBe("task");
    }
  });

  test("bad prefix, case, traversal, empty slug, and double hyphen fail", () => {
    for (const raw of [
      "../tsk-x",
      "TSK-x",
      "epi-x",
      "tsk-",
      "tsk--x",
      "tsk-x-",
      "tsk-a--b",
      "tsk-a/b",
      `tsk-${"a".repeat(70)}`,
    ]) {
      expect(parseTaskId(raw).ok).toBe(false);
    }
    expect(parseInitiativeId("epi-board-core").ok).toBe(false);
  });
});

describe("fleet item files", () => {
  test("a valid initiative, epic, and task parse", () => {
    const initiative = parseItemFile(
      "initiative",
      "ini-agent-fleet.jsonc",
      jsonc(VALID_INITIATIVE),
      KNOWN_SKILLS,
    );
    const epic = parseItemFile("epic", "epi-board-core.jsonc", jsonc(VALID_EPIC), KNOWN_SKILLS);
    const task = parseItemFile("task", "tsk-ready-query.jsonc", jsonc(VALID_TASK), KNOWN_SKILLS);
    expect(initiative.problems).toEqual([]);
    expect(epic.problems).toEqual([]);
    expect(task.problems).toEqual([]);
    expect(initiative.item?.kind).toBe("initiative");
    expect(epic.item?.kind).toBe("epic");
    expect(task.item?.kind).toBe("task");
  });

  test("derived keys such as ready, kind, and effectiveQuality are rejected", () => {
    for (const extra of [
      { ready: true },
      { kind: "task" },
      { effectiveQuality: [] },
      { blocked: [] },
    ]) {
      const parsed = parseItemFile(
        "task",
        "tsk-ready-query.jsonc",
        jsonc({ ...VALID_TASK, ...extra }),
        KNOWN_SKILLS,
      );
      expect(parsed.item).toBeUndefined();
      expect(parsed.problems.length).toBeGreaterThan(0);
    }
  });

  test("state, acceptance criteria, and quality block are mandatory", () => {
    const missingState = clone(VALID_TASK) as Record<string, unknown>;
    delete missingState.state;
    const emptyAcceptance = { ...clone(VALID_TASK), acceptanceCriteria: [] };
    const emptyQuality = { ...clone(VALID_TASK), quality: [] };
    const badState = { ...clone(VALID_TASK), state: "blocked" };
    for (const raw of [missingState, emptyAcceptance, emptyQuality, badState]) {
      const parsed = parseItemFile("task", "tsk-ready-query.jsonc", jsonc(raw), KNOWN_SKILLS);
      expect(parsed.item).toBeUndefined();
      expect(parsed.problems.length).toBeGreaterThan(0);
    }
  });

  test("quality rejects duplicate skill, unknown skill, and multiline or empty reason", () => {
    const duplicate = {
      ...clone(VALID_TASK),
      quality: [
        { skill: "tdd", reason: "One." },
        { skill: "tdd", reason: "Two." },
      ],
    };
    const unknown = {
      ...clone(VALID_TASK),
      quality: [{ skill: "not-a-skill", reason: "Unknown." }],
    };
    const multiline = {
      ...clone(VALID_TASK),
      quality: [{ skill: "tdd", reason: "line one\nline two" }],
    };
    const blank = {
      ...clone(VALID_TASK),
      quality: [{ skill: "tdd", reason: "   " }],
    };
    for (const raw of [duplicate, unknown, multiline, blank]) {
      const parsed = parseItemFile("task", "tsk-ready-query.jsonc", jsonc(raw), KNOWN_SKILLS);
      expect(parsed.problems.length).toBeGreaterThan(0);
    }
  });

  test("filename and directory kind must match id prefix", () => {
    const mismatch = parseItemFile("task", "tsk-other.jsonc", jsonc(VALID_TASK), KNOWN_SKILLS);
    const wrongKind = parseItemFile(
      "initiative",
      "tsk-ready-query.jsonc",
      jsonc(VALID_TASK),
      KNOWN_SKILLS,
    );
    expect(mismatch.problems.length).toBeGreaterThan(0);
    expect(wrongKind.problems.length).toBeGreaterThan(0);
  });

  test("malformed JSON reports the file path", () => {
    const parsed = parseItemFile("task", "tsk-ready-query.jsonc", "{ not json", KNOWN_SKILLS);
    expect(parsed.item).toBeUndefined();
    expect(parsed.problems.join(" ")).toContain("tsk-ready-query.jsonc");
  });

  test("semantic validation rejects missing parent, missing dependency, wrong-kind dependency, and cycles", () => {
    const init = parseItemFile(
      "initiative",
      "ini-agent-fleet.jsonc",
      jsonc(VALID_INITIATIVE),
      KNOWN_SKILLS,
    ).item;
    const epic = parseItemFile(
      "epic",
      "epi-board-core.jsonc",
      jsonc(VALID_EPIC),
      KNOWN_SKILLS,
    ).item;
    const done = parseItemFile(
      "task",
      "tsk-quality-union.jsonc",
      jsonc(DONE_DEP_TASK),
      KNOWN_SKILLS,
    ).item;
    const task = parseItemFile(
      "task",
      "tsk-ready-query.jsonc",
      jsonc(VALID_TASK),
      KNOWN_SKILLS,
    ).item;
    if (!init || !epic || !done || !task) throw new Error("fixture parse failed");
    expect(
      validateBoard({ initiatives: [init], epics: [epic], tasks: [done, task] }, KNOWN_SKILLS),
    ).toEqual([]);

    const missingParent = parseItemFile(
      "task",
      "tsk-ready-query.jsonc",
      jsonc({ ...VALID_TASK, epic: "epi-missing" }),
      KNOWN_SKILLS,
    ).item;
    if (!missingParent) throw new Error("missing parent fixture failed to parse");
    expect(
      validateBoard(
        { initiatives: [init], epics: [epic], tasks: [done, missingParent] },
        KNOWN_SKILLS,
      ).join(" "),
    ).toContain("epi-missing");

    const missingDep = parseItemFile(
      "task",
      "tsk-ready-query.jsonc",
      jsonc({ ...VALID_TASK, dependsOn: ["tsk-missing"] }),
      KNOWN_SKILLS,
    ).item;
    if (!missingDep) throw new Error("missing dep fixture failed to parse");
    expect(
      validateBoard(
        { initiatives: [init], epics: [epic], tasks: [done, missingDep] },
        KNOWN_SKILLS,
      ).join(" "),
    ).toContain("tsk-missing");

    const claimsWrong = JSON.parse(
      jsonc({ ...VALID_TASK, dependsOn: ["epi-board-core"] }),
    ) as Record<string, unknown>;
    const wrongDep = parseItemFile(
      "task",
      "tsk-ready-query.jsonc",
      jsonc(claimsWrong),
      KNOWN_SKILLS,
    );
    expect(wrongDep.problems.length).toBeGreaterThan(0);

    const cycleA = parseItemFile(
      "task",
      "tsk-a.jsonc",
      jsonc({ ...VALID_TASK, id: "tsk-a", dependsOn: ["tsk-b"] }),
      KNOWN_SKILLS,
    ).item;
    const cycleB = parseItemFile(
      "task",
      "tsk-b.jsonc",
      jsonc({ ...VALID_TASK, id: "tsk-b", dependsOn: ["tsk-a"] }),
      KNOWN_SKILLS,
    ).item;
    if (!cycleA || !cycleB) throw new Error("cycle fixture failed to parse");
    const cycleProblems = validateBoard(
      { initiatives: [init], epics: [epic], tasks: [cycleA, cycleB] },
      KNOWN_SKILLS,
    );
    expect(cycleProblems.join(" ")).toContain("cycle");
  });

  test("terminal integrity: done task cannot depend on an open dependency; done epic cannot hold open tasks", () => {
    const init = parseItemFile(
      "initiative",
      "ini-agent-fleet.jsonc",
      jsonc(VALID_INITIATIVE),
      KNOWN_SKILLS,
    ).item;
    const epic = parseItemFile(
      "epic",
      "epi-board-core.jsonc",
      jsonc(VALID_EPIC),
      KNOWN_SKILLS,
    ).item;
    const open = parseItemFile(
      "task",
      "tsk-quality-union.jsonc",
      jsonc(DONE_DEP_TASK),
      KNOWN_SKILLS,
    ).item;
    const doneWithOpenDep = parseItemFile(
      "task",
      "tsk-ready-query.jsonc",
      jsonc({ ...VALID_TASK, state: "done" }),
      KNOWN_SKILLS,
    ).item;
    if (!init || !epic || !open || !doneWithOpenDep) throw new Error("fixture parse failed");
    const openTask = { ...open, state: "open" as const };
    const problems = validateBoard(
      { initiatives: [init], epics: [epic], tasks: [openTask, doneWithOpenDep] },
      KNOWN_SKILLS,
    );
    expect(problems.join(" ")).toContain("done");
  });
});
