import { describe, expect, test } from "bun:test";
import type { SessionMessageInfo, SkillInfo, ToolContent } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { filterRows } from "../../tui/blade.tsx";
import { skillMatches, skillsBlade } from "../../tui/skills/blade.tsx";
import { skillRows, skillUsage, skillUsageByFamily } from "../../tui/skills/usage.ts";

const BASE = RGBA.fromInts(220, 224, 232, 255);
const MUTED = RGBA.fromInts(150, 156, 168, 255);
const FAINT = RGBA.fromInts(100, 108, 120, 255);

const theme = {
  text: { base: BASE, muted: MUTED, faint: FAINT },
  border: { base: FAINT },
} as unknown as Plugin.Context["theme"];

const tddCall = {
  id: "msg_1",
  time: { created: 1 },
  type: "assistant",
  agent: "build",
  model: { providerID: "opencode-go", id: "glm-5.3" },
  content: [
    {
      type: "tool",
      id: "call_tdd",
      name: "skill",
      state: {
        status: "completed",
        input: { id: "tdd" },
        content: [{ type: "text", text: "ok" }] as [ToolContent, ...ToolContent[]],
      },
      time: { created: 1 },
    },
  ],
} as SessionMessageInfo;

const goneLoad = {
  id: "msg_2",
  time: { created: 2 },
  type: "skill",
  skill: "gone-skill",
  name: "gone-skill",
  text: "body",
} as SessionMessageInfo;

const tddPrompt = {
  id: "msg_3",
  time: { created: 3 },
  type: "user",
  text: "load tdd",
  skills: [{ id: "tdd", name: "tdd" }],
} as SessionMessageInfo;

const messages: ReadonlyArray<SessionMessageInfo> = [tddCall, goneLoad, tddPrompt];

const DESCRIPTION =
  "Turn a bug or requirement into a failing executable test first, then fix to green";

const catalog: ReadonlyArray<SkillInfo> = [
  { id: "tdd", name: "tdd", description: DESCRIPTION, path: "/s/tdd", content: "" },
  { id: "how", name: "how", path: "/s/how", content: "" },
] as unknown as ReadonlyArray<SkillInfo>;

const panel = {
  name: "spectre.skills",
  sessionID: "ses_draft",
  width: 60,
  focused: true,
  close: () => undefined,
};

type Command = { readonly bind?: false | string; readonly run: () => void };

const contextFor = (
  source: ReadonlyArray<SessionMessageInfo>,
  onCommands?: (commands: ReadonlyArray<Command>) => void,
): Plugin.Context =>
  ({
    theme,
    data: {
      session: {
        get: () => ({ title: "draft session" }),
        message: { list: () => source },
      },
    },
    keymap: {
      layer: (factory: () => { commands?: ReadonlyArray<Command> }) => {
        onCommands?.(factory().commands ?? []);
        return () => undefined;
      },
      shortcuts: () => ["s"],
    },
  }) as unknown as Plugin.Context;

const context = contextFor(messages);

describe("skills blade layout", () => {
  test("loaded rows show via breakdowns, summary bands, and wrapped detail description", async () => {
    let registered: ReadonlyArray<Command> = [];
    const setup = await testRender(
      () =>
        skillsBlade({
          context: contextFor(messages, (commands) => {
            registered = commands;
          }),
          panel: { ...panel, width: 64 },
          catalog: () => catalog,
          report: () => skillUsage(messages),
        }),
      {
        width: 64,
        height: 24,
      },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    const lines = frame.split("\n");

    expect(lines[0]).toContain("Skills");
    expect(lines[0]).toContain("draft session");
    const head = lines.findIndex(
      (line) => line.includes("skill") && line.includes("loads") && line.includes("via"),
    );
    expect(head).toBeGreaterThan(-1);
    expect(frame).not.toContain("status");

    const tdd = lines.findIndex((line) => line.includes("tdd"));
    const gone = lines.findIndex((line) => line.includes("gone-skill"));
    expect(tdd).toBeGreaterThan(-1);
    expect(gone).toBeGreaterThan(tdd);
    expect(frame).not.toContain("how");
    expect(lines[tdd]).toContain("tool ×1 · prompt ×1");
    expect(lines[tdd]).toContain("◆ ×2 ↳ ×0");
    expect(lines[gone]).toContain("direct ×1");
    expect(lines[gone]).toContain("◆ ×1 ↳ ×0");

    expect(frame).toContain("Σ ◆ 1 / ↳ 0 of 2 catalog skills loaded · 3 loads");
    expect(frame).toContain("1 loaded skill not in catalog");
    expect(frame).toContain("tool = skill call · prompt = attachment · direct = host");
    expect(frame).toContain("◆ = primary session · ↳ = subagent sessions");

    const about = lines.findIndex((line) => line.includes("about"));
    expect(about).toBeGreaterThan(-1);
    expect(lines[about]).toContain("Turn a bug or requirement into a failing");
    expect(lines[about + 1]).toContain("executable test first, then fix to green");

    expect(frame).toContain("↑↓ select");
    expect(frame).not.toContain("↵ expand");
    expect(registered.map((one) => one.bind)).toEqual(["escape", "/", "up", "down"]);
    expect(registered.some((one) => one.bind === "enter")).toBe(false);

    await setup.dispose();
  });

  test("subagent loads render beside the primary loads", async () => {
    const subagentTdd = {
      id: "msg_sub_tdd",
      time: { created: 4 },
      type: "assistant",
      agent: "build",
      model: { providerID: "opencode-go", id: "glm-5.3" },
      content: [
        {
          type: "tool",
          id: "call_sub_tdd",
          name: "skill",
          state: { status: "completed", input: { id: "tdd" }, content: [] },
          time: { created: 4 },
        },
      ],
    } as unknown as SessionMessageInfo;
    const subagentHow = {
      id: "msg_sub_how",
      time: { created: 4 },
      type: "skill",
      skill: "how",
      name: "how",
      text: "body",
    } as SessionMessageInfo;
    const report = skillUsageByFamily([
      { origin: "primary", messages: [tddCall] },
      { origin: "subagent", messages: [subagentTdd, subagentHow] },
    ]);
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel: { ...panel, width: 64 },
          catalog: () => catalog,
          report: () => report,
        }),
      { width: 64, height: 24 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    const lines = frame.split("\n");
    const tdd = lines.findIndex((line) => line.includes("tdd"));
    const how = lines.findIndex((line) => line.includes("how"));
    expect(lines[tdd]).toContain("◆ ×1 ↳ ×1");
    expect(lines[how]).toContain("◆ ×0 ↳ ×1");
    expect(lines[how]).toContain("direct ×1");
    expect(frame).toContain("Σ ◆ 1 / ↳ 2 of 2 catalog skills loaded · 3 loads");
    await setup.dispose();
  });

  test("the filter row renders and / is bound", async () => {
    let registered: ReadonlyArray<Command> = [];
    const setup = await testRender(
      () =>
        skillsBlade({
          context: contextFor(messages, (commands) => {
            registered = commands;
          }),
          panel,
          catalog: () => catalog,
          report: () => skillUsage(messages),
        }),
      { width: 60, height: 24 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("Filter loaded skills…");
    expect(frame).toContain("/ filter");
    expect(registered.some((one) => one.bind === "/")).toBe(true);

    await setup.dispose();
  });

  test("the skills predicate matches only loaded rows by id, name, and description", () => {
    const all = skillRows(catalog, skillUsage(messages));
    expect(filterRows(all, "how", skillMatches)).toEqual([]);
    expect(filterRows(all, "TDD", skillMatches).map((one) => one.id)).toEqual(["tdd"]);
    expect(filterRows(all, "failing", skillMatches).map((one) => one.id)).toEqual(["tdd"]);
    expect(filterRows(all, "gone", skillMatches).map((one) => one.id)).toEqual(["gone-skill"]);
    expect(filterRows(all, "zzz", skillMatches)).toEqual([]);
  });

  test("an untouched session shows the empty line even when the catalog lists skills", async () => {
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel,
          catalog: () => catalog,
          report: () => skillUsage([]),
        }),
      {
        width: 60,
        height: 24,
      },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("No skills loaded in this session yet.");
    expect(frame).not.toContain("tdd");
    expect(frame).not.toContain("how");
    await setup.dispose();
  });

  test("an undefined catalog still shows loaded rows", async () => {
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel,
          catalog: () => undefined,
          report: () => skillUsage(messages),
        }),
      { width: 60, height: 24 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("tdd");
    expect(frame).toContain("gone-skill");
    expect(frame).toContain("tool ×1 · prompt ×1");
    expect(frame).toContain("Σ ◆ 2 / ↳ 0 loaded · 3 loads");
    expect(frame).not.toContain("catalog skills loaded");
    expect(frame).not.toContain("not in catalog");
    expect(frame).toContain("No description.");
    await setup.dispose();
  });

  test("an orphan row shows the catalog fallback in its about band", async () => {
    const orphanMessages: ReadonlyArray<SessionMessageInfo> = [goneLoad];
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel,
          catalog: () => catalog,
          report: () => skillUsage(orphanMessages),
        }),
      { width: 60, height: 24 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("gone-skill");
    expect(frame).not.toContain("tdd");
    expect(frame).toContain("about");
    expect(frame).toContain("Loaded in this session, not in the catalog.");
    expect(frame).toContain("Σ ◆ 0 / ↳ 0 of 2 catalog skills loaded · 1 loads");
    expect(frame).toContain("1 loaded skill not in catalog");
    await setup.dispose();
  });

  test("a click still reaches the close box", async () => {
    let closed = 0;
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel: { ...panel, close: () => (closed += 1) },
          catalog: () => catalog,
          report: () => skillUsage(messages),
        }),
      { width: 60, height: 24 },
    );
    await setup.renderOnce();
    const lines = setup.captureCharFrame().split("\n");
    const close = lines[0]?.indexOf("×") ?? -1;
    expect(close).toBeGreaterThanOrEqual(0);
    await setup.mockMouse.click(close, 0);
    expect(closed).toBe(1);
    await setup.dispose();
  });
});
