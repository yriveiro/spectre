import { describe, expect, test } from "bun:test";
import type { SessionMessageInfo, SkillInfo, ToolContent } from "@opencode/client";
import { skillRows, skillUsage } from "../../tui/skills/usage.ts";

let seq = 0;
const stamp = () => ({ created: seq++ });

const skillToolPart = (id: string, status: "completed" | "error" | "streaming" = "completed") => ({
  type: "tool" as const,
  id: `call_${id}_${seq}`,
  name: "skill",
  state:
    status === "completed"
      ? {
          status,
          input: { id },
          content: [{ type: "text", text: "ok" }] as [ToolContent, ...ToolContent[]],
        }
      : status === "error"
        ? { status, input: { id }, error: "boom" }
        : { status, input: { id } },
  time: stamp(),
});

const message = (extra: Readonly<Record<string, unknown>>): SessionMessageInfo =>
  ({ id: `msg_${seq}`, time: stamp(), ...extra }) as SessionMessageInfo;

const assistant = (parts: ReadonlyArray<ReturnType<typeof skillToolPart>>): SessionMessageInfo =>
  message({
    type: "assistant",
    agent: "build",
    model: { providerID: "opencode-go", id: "glm-5.3" },
    content: [...parts],
  });

const user = (skillIDs: ReadonlyArray<string>): SessionMessageInfo =>
  message({
    type: "user",
    text: "hi",
    skills: skillIDs.map((id) => ({ id, name: id })),
  });

const activated = (id: string, name: string): SessionMessageInfo =>
  message({ type: "skill", skill: id, name, text: "body" });

const info = (id: string, description?: string): SkillInfo =>
  ({
    id,
    name: id,
    path: `/skills/${id}`,
    content: "",
    ...(description === undefined ? {} : { description }),
  }) as SkillInfo;

describe("skill usage accounting", () => {
  test("a completed skill call loads the skill, once per call", () => {
    const report = skillUsage([
      assistant([skillToolPart("tdd")]),
      assistant([skillToolPart("tdd"), skillToolPart("how")]),
    ]);
    expect(report.loads).toBe(3);
    expect(report.loaded.map((one) => [one.id, one.loads])).toEqual([
      ["tdd", 2],
      ["how", 1],
    ]);
    const tdd = report.loaded[0];
    expect(tdd?.byTrigger).toEqual({ tool: 2, prompt: 0, direct: 0 });
    expect(tdd?.last).toBe("tool");
  });

  test("failed, streaming, and non-skill calls load nothing", () => {
    const report = skillUsage([
      assistant([skillToolPart("tdd", "error"), skillToolPart("how", "streaming")]),
      assistant([
        {
          type: "tool" as const,
          id: "call_read",
          name: "read",
          state: {
            status: "completed" as const,
            input: { id: "tdd" },
            content: [{ type: "text", text: "ok" }] as [ToolContent, ...ToolContent[]],
          },
          time: stamp(),
        },
      ]),
    ]);
    expect(report).toEqual({ loaded: [], loads: 0 });
  });

  test("a prompt attachment loads once per message, and again on the next", () => {
    const report = skillUsage([user(["tdd", "tdd"]), user(["tdd"])]);
    expect(report.loaded).toEqual([
      {
        id: "tdd",
        name: "tdd",
        loads: 2,
        byTrigger: { tool: 0, prompt: 2, direct: 0 },
        last: "prompt",
      },
    ]);
  });

  test("a host activation message counts as a direct load under the message's name", () => {
    const report = skillUsage([activated("spectre-mode", "Spectre mode")]);
    expect(report.loaded[0]).toEqual({
      id: "spectre-mode",
      name: "Spectre mode",
      loads: 1,
      byTrigger: { tool: 0, prompt: 0, direct: 1 },
      last: "direct",
    });
  });

  test("triggers accumulate on one skill and the last one wins the via slot", () => {
    const report = skillUsage([
      user(["tdd"]),
      assistant([skillToolPart("tdd")]),
      activated("tdd", "tdd"),
    ]);
    expect(report.loaded[0]?.loads).toBe(3);
    expect(report.loaded[0]?.byTrigger).toEqual({ tool: 1, prompt: 1, direct: 1 });
    expect(report.loaded[0]?.last).toBe("direct");
  });

  test("loaded skills sort by loads, then by name", () => {
    const report = skillUsage([
      assistant([skillToolPart("zeta"), skillToolPart("alpha"), skillToolPart("mid")]),
      assistant([skillToolPart("alpha")]),
    ]);
    expect(report.loaded.map((one) => one.id)).toEqual(["alpha", "mid", "zeta"]);
  });

  test("a completed tool call takes its display name from the part metadata", () => {
    const named = {
      type: "tool" as const,
      id: "call_named",
      name: "skill",
      state: {
        status: "completed" as const,
        input: { id: "gone-skill" },
        metadata: { name: "Gone skill" },
        content: [{ type: "text", text: "ok" }] as [ToolContent, ...ToolContent[]],
      },
      time: stamp(),
    };
    const report = skillUsage([assistant([named])]);
    expect(report.loaded[0]?.name).toBe("Gone skill");
  });

  test("a revert boundary cuts the loads from it on", () => {
    const first = assistant([skillToolPart("tdd")]);
    const boundary = assistant([skillToolPart("how")]);
    const report = skillUsage([first, boundary], boundary.id);
    expect(report.loaded.map((one) => one.id)).toEqual(["tdd"]);
  });
});

describe("skill rows", () => {
  test("catalog skills join with their loads, loaded first, rest by name", () => {
    const report = skillUsage([assistant([skillToolPart("tdd"), skillToolPart("tdd")])]);
    const rows = skillRows(
      [info("how", "Walkthroughs"), info("tdd", "Failing test first"), info("arena")],
      report,
    );
    expect(rows.map((one) => [one.id, one.loads])).toEqual([
      ["tdd", 2],
      ["arena", 0],
      ["how", 0],
    ]);
    expect(rows[0]?.description).toBe("Failing test first");
    expect(rows[0]?.inCatalog).toBe(true);
    expect(rows[1]?.byTrigger).toEqual({ tool: 0, prompt: 0, direct: 0 });
    expect(rows[1]?.last).toBeUndefined();
  });

  test("a loaded skill missing from the catalog keeps its own row", () => {
    const report = skillUsage([activated("gone-skill", "Gone skill")]);
    const rows = skillRows([info("tdd")], report);
    expect(rows.map((one) => [one.id, one.inCatalog, one.loads])).toEqual([
      ["gone-skill", false, 1],
      ["tdd", true, 0],
    ]);
    expect(rows[0]?.name).toBe("Gone skill");
    expect(rows[0]?.description).toBeUndefined();
  });

  test("an empty catalog and an untouched session yield no rows", () => {
    expect(skillRows([], skillUsage([]))).toEqual([]);
    expect(skillRows([info("tdd")], skillUsage([])).map((one) => one.loads)).toEqual([0]);
  });
});
