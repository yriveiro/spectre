import { describe, expect, test } from "bun:test";
import type { SessionMessageInfo, SkillInfo, ToolContent } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { filterRows } from "../../tui/blade.tsx";
import { skillMatches, skillsBlade } from "../../tui/skills/blade.tsx";
import { skillRows, skillUsage } from "../../tui/skills/usage.ts";

const BASE = RGBA.fromInts(220, 224, 232, 255);
const MUTED = RGBA.fromInts(150, 156, 168, 255);
const FAINT = RGBA.fromInts(100, 108, 120, 255);

const theme = {
  text: { base: BASE, muted: MUTED, faint: FAINT },
  border: { base: FAINT },
} as unknown as Plugin.Context["theme"];

const messages: ReadonlyArray<SessionMessageInfo> = [
  {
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
  } as SessionMessageInfo,
  {
    id: "msg_2",
    time: { created: 2 },
    type: "skill",
    skill: "gone-skill",
    name: "gone-skill",
    text: "body",
  } as SessionMessageInfo,
];

const catalog: ReadonlyArray<SkillInfo> = [
  { id: "tdd", name: "tdd", description: "Failing test first", path: "/s/tdd", content: "" },
  { id: "how", name: "how", path: "/s/how", content: "" },
] as unknown as ReadonlyArray<SkillInfo>;

const panel = {
  name: "spectre.skills",
  sessionID: "ses_draft",
  width: 60,
  focused: true,
  close: () => undefined,
};

const context = {
  theme,
  data: {
    session: {
      get: () => ({ title: "draft session" }),
      message: { list: () => messages },
    },
  },
  keymap: {
    layer: () => () => undefined,
    shortcuts: () => ["s"],
  },
} as unknown as Plugin.Context;

describe("skills blade layout", () => {
  test("loaded skills sit above available ones, with the tally in the footer", async () => {
    const setup = await testRender(
      () =>
        skillsBlade({ context, panel, catalog: () => catalog, report: () => skillUsage(messages) }),
      {
        width: 60,
        height: 24,
      },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    const lines = frame.split("\n");

    expect(lines[0]).toContain("Skills");
    expect(lines[0]).toContain("draft session");
    expect(frame).toContain("skill");
    expect(frame).toContain("status");
    expect(frame).toContain("loads");

    const tdd = lines.findIndex((line) => line.includes("tdd"));
    const gone = lines.findIndex((line) => line.includes("gone-skill"));
    const how = lines.findIndex((line) => line.includes("how"));
    expect(tdd).toBeGreaterThan(-1);
    expect(gone).toBeGreaterThan(-1);
    expect(how).toBeGreaterThan(Math.max(tdd, gone));
    expect(lines[tdd]).toContain("● loaded");
    expect(lines[how]).toContain("○");

    expect(frame).toContain("Σ 2/3 skills loaded · 2 loads");
    expect(frame).toContain("1 loaded skill not in catalog");
    expect(frame).toContain("esc close (s)");

    await setup.dispose();
  });

  test("the filter row renders and / is bound", async () => {
    type Captured = { readonly bind?: false | string; readonly run: () => void };
    let captured: ReadonlyArray<Captured> = [];
    const filterContext = {
      theme,
      data: {
        session: {
          get: () => ({ title: "draft session" }),
          message: { list: () => messages },
        },
      },
      keymap: {
        layer: (factory: () => { commands?: ReadonlyArray<Captured> }) => {
          captured = factory().commands ?? [];
        },
        shortcuts: () => ["/"],
      },
    } as unknown as Plugin.Context;
    const setup = await testRender(
      () =>
        skillsBlade({
          context: filterContext,
          panel,
          catalog: () => catalog,
          report: () => skillUsage(messages),
        }),
      { width: 60, height: 24 },
    );
    await setup.renderOnce();
    expect(setup.captureCharFrame()).toContain("Filter skills");
    expect(setup.captureCharFrame()).toContain("/ filter");

    expect(captured.some((one) => one.bind === "/")).toBe(true);

    await setup.dispose();
  });

  test("the skills predicate matches id, name, and description", () => {
    const all = skillRows(catalog, skillUsage(messages));
    expect(filterRows(all, "TDD", skillMatches).map((one) => one.id)).toEqual(["tdd"]);
    expect(filterRows(all, "failing", skillMatches).map((one) => one.id)).toEqual(["tdd"]);
    expect(filterRows(all, "gone", skillMatches).map((one) => one.id)).toEqual(["gone-skill"]);
    expect(filterRows(all, "zzz", skillMatches)).toEqual([]);
  });

  test("an empty catalog and an untouched session show the empty line", async () => {
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel,
          catalog: () => [],
          report: () => skillUsage([]),
        }),
      {
        width: 60,
        height: 24,
      },
    );
    await setup.renderOnce();
    expect(setup.captureCharFrame()).toContain("No skills available here yet.");
    await setup.dispose();
  });

  test("an unsynced catalog shows loading, not an empty catalog", async () => {
    const setup = await testRender(
      () =>
        skillsBlade({
          context,
          panel,
          catalog: () => undefined,
          report: () => skillUsage([]),
        }),
      { width: 60, height: 24 },
    );
    await setup.renderOnce();
    expect(setup.captureCharFrame()).toContain("Loading skills…");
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
