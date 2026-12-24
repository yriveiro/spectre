import { describe, expect, test } from "bun:test";
import type { SessionMessageInfo, SkillInfo } from "@opencode/client";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import { h } from "../../tui/render.ts";
import { registerSkills } from "../../tui/skills/index.tsx";
import { skillsSidebar } from "../../tui/skills/sidebar.tsx";
import type { SkillCounts, SkillRow } from "../../tui/skills/usage.ts";

const BASE = RGBA.fromInts(220, 224, 232, 255);

const theme = {
  text: { base: BASE, muted: BASE, faint: BASE },
} as unknown as Plugin.Context["theme"];

const side = (counts: Partial<Record<"tool" | "prompt" | "direct", number>> = {}) => {
  const byTrigger = {
    tool: counts.tool ?? 0,
    prompt: counts.prompt ?? 0,
    direct: counts.direct ?? 0,
  };
  return {
    loads: byTrigger.tool + byTrigger.prompt + byTrigger.direct,
    byTrigger,
  };
};

const loadedRow: SkillRow = {
  id: "tdd",
  name: "tdd",
  description: "Failing test first",
  inCatalog: true,
  loads: 2,
  byTrigger: { tool: 1, prompt: 1, direct: 0 },
  primary: side({ tool: 1, prompt: 1 }),
  subagent: side(),
};

const orphanRow: SkillRow = {
  id: "gone-skill",
  name: "gone-skill",
  inCatalog: false,
  loads: 1,
  byTrigger: { tool: 0, prompt: 0, direct: 1 },
  primary: side({ direct: 1 }),
  subagent: side(),
};

const splitRow: SkillRow = {
  id: "communication",
  name: "communication",
  inCatalog: true,
  loads: 4,
  byTrigger: { tool: 4, prompt: 0, direct: 0 },
  primary: side({ tool: 1 }),
  subagent: side({ tool: 3 }),
};

const counts: SkillCounts = {
  loaded: 1,
  catalog: 2,
  inCatalog: 1,
  orphans: 0,
  primary: 1,
  subagent: 0,
};
const orphanCounts: SkillCounts = {
  loaded: 2,
  catalog: 2,
  inCatalog: 1,
  orphans: 1,
  primary: 1,
  subagent: 0,
};

const at = (frame: string, needle: string): { readonly x: number; readonly y: number } => {
  const lines = frame.split("\n");
  const y = lines.findIndex((line) => line.includes(needle));
  if (y === -1) throw new Error(`frame does not contain ${needle}`);
  const x = lines[y]?.indexOf(needle) ?? -1;
  if (x === -1) throw new Error(`frame does not contain ${needle}`);
  return { x, y };
};

describe("skills sidebar", () => {
  test("the collapsed header carries the split catalog fraction and hides the rows", async () => {
    const [open] = createSignal(false);
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          rows: () => [loadedRow],
          counts: () => counts,
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("▶ Skills (◆ 1 / ↳ 0 of 2 loaded)");
    expect(frame).not.toContain("tdd");
    expect(frame).not.toContain("×2");
    await setup.dispose();
  });

  test("the collapsed header shows primary and subagent counts", async () => {
    const [open] = createSignal(false);
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          rows: () => [splitRow],
          counts: () => ({
            loaded: 1,
            catalog: 121,
            inCatalog: 1,
            orphans: 0,
            primary: 5,
            subagent: 10,
          }),
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("▶ Skills (◆ 5 / ↳ 10 of 121 loaded)");
    await setup.dispose();
  });

  test("the collapsed header appends the orphan count when one exists", async () => {
    const [open] = createSignal(false);
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          rows: () => [loadedRow, orphanRow],
          counts: () => orphanCounts,
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("▶ Skills (◆ 1 / ↳ 0 of 2 loaded +1)");
    expect(frame).not.toContain("tdd");
    await setup.dispose();
  });

  test("expanded rows carry the primary and subagent load split", async () => {
    const [open] = createSignal(true);
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          rows: () => [splitRow],
          counts: () => ({ ...counts, primary: 1, subagent: 1 }),
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("communication");
    expect(frame).toContain("◆ ×1 ↳ ×3");
    await setup.dispose();
  });

  test("expanded rows carry load counts and the action row opens the panel", async () => {
    const [open] = createSignal(true);
    let opened = 0;
    let toggled = 0;
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          rows: () => [loadedRow, orphanRow],
          counts: () => orphanCounts,
          open,
          onToggle: () => {
            toggled += 1;
          },
          onOpenPanel: () => {
            opened += 1;
          },
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("tdd");
    expect(frame).toContain("◆ ×2 ↳ ×0");
    expect(frame).toContain("gone-skill");
    expect(frame).toContain("◆ ×1 ↳ ×0");
    expect(frame).toContain("see skill statistics");
    const action = at(frame, "see skill statistics");
    await setup.mockMouse.click(action.x, action.y);
    expect(opened).toBe(1);
    expect(toggled).toBe(0);
    await setup.dispose();
  });

  test("the block hides when nothing loaded even with a non-empty catalog", async () => {
    const [open] = createSignal(true);
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          rows: () => [],
          counts: () => ({
            loaded: 0,
            catalog: 2,
            inCatalog: 0,
            orphans: 0,
            primary: 0,
            subagent: 0,
          }),
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).not.toContain("Skills");
    expect(frame).not.toContain("see skill statistics");
    await setup.dispose();
  });

  test("registerSkills counts subagent loads from the session family without RPC", async () => {
    let sidebar: ((slot: { sessionID: string }) => unknown) | undefined;
    const primary = {
      id: "msg_primary",
      time: { created: 1 },
      type: "user",
      text: "load tdd",
      skills: [{ id: "tdd", name: "tdd" }],
    } as unknown as SessionMessageInfo;
    const child = {
      id: "msg_child",
      time: { created: 2 },
      type: "skill",
      skill: "how",
      name: "how",
      text: "body",
    } as unknown as SessionMessageInfo;
    const context = {
      theme,
      storage: { store: () => [{ open: true }, () => Promise.resolve()] },
      data: {
        session: {
          get: () => ({ title: "draft session", location: { directory: "/project" } }),
          root: () => "ses_root",
          family: () => ["ses_root", "ses_child"],
          message: {
            list: (sessionID: string) => (sessionID === "ses_root" ? [primary] : [child]),
          },
        },
        location: {
          skill: {
            list: () => [
              { id: "tdd", name: "tdd", path: "/s/tdd", content: "" },
              { id: "how", name: "how", path: "/s/how", content: "" },
            ],
            sync: () => Promise.resolve(),
          },
        },
      },
      ui: {
        panel: { open: () => undefined },
        slot: (claim: { append?: string; render: (slot: { sessionID: string }) => unknown }) => {
          if (claim.append === "sidebar.content") sidebar = claim.render;
          return () => undefined;
        },
      },
    } as unknown as Plugin.Context;
    const stop = registerSkills(context);
    const element = sidebar?.({ sessionID: "ses_root" }) as JSX.Element;
    const setup = await testRender(() => h("box", { width: "100%" }, element), {
      width: 60,
      height: 12,
    });
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("tdd");
    expect(frame).toContain("◆ ×1 ↳ ×0");
    expect(frame).toContain("how");
    expect(frame).toContain("◆ ×0 ↳ ×1");
    await setup.dispose();
    stop();
  });

  test("registerSkills reads the stored statistics over RPC and refreshes on change", async () => {
    let sidebar: ((slot: { sessionID: string }) => unknown) | undefined;
    let requested: { readonly sessionID: string } | undefined;
    let requestedLocation: unknown;
    let changed:
      | ((event: { readonly data: { readonly rootSessionID: string } }) => void)
      | undefined;
    let stopped = 0;
    let stats = {
      root: "ses_root",
      skills: [
        {
          id: "tdd",
          name: "TDD",
          primary: { tool: 1, prompt: 0, direct: 0 },
          subagent: { tool: 3, prompt: 0, direct: 0 },
        },
      ],
    };
    const context = {
      theme,
      storage: { store: () => [{ open: true }, () => Promise.resolve()] },
      client: {
        rpc: () => ({
          skillStatistics: (
            input: { readonly sessionID: string },
            options?: { readonly location?: unknown },
          ) => {
            requested = input;
            requestedLocation = options?.location;
            return Promise.resolve(stats);
          },
          events: {
            on: (
              _name: string,
              handler: (event: { readonly data: { readonly rootSessionID: string } }) => void,
            ) => {
              changed = handler;
              return () => {
                stopped += 1;
              };
            },
          },
        }),
      },
      data: {
        session: {
          get: () => ({ title: "draft session", location: { directory: "/project" } }),
          root: () => "ses_root",
          family: () => ["ses_root"],
          message: { list: () => [] },
        },
        location: {
          skill: {
            list: () => [{ id: "tdd", name: "tdd", path: "/s/tdd", content: "" }],
            sync: () => Promise.resolve(),
          },
        },
      },
      ui: {
        panel: { open: () => undefined },
        slot: (claim: { append?: string; render: (slot: { sessionID: string }) => unknown }) => {
          if (claim.append === "sidebar.content") sidebar = claim.render;
          return () => undefined;
        },
      },
    } as unknown as Plugin.Context;
    const stop = registerSkills(context);
    const mount = async () => {
      const setup = await testRender(
        () => h("box", { width: "100%" }, sidebar?.({ sessionID: "ses_root" }) as JSX.Element),
        { width: 60, height: 12 },
      );
      await setup.renderOnce();
      return setup;
    };
    const first = await mount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await first.dispose();

    expect(requested).toEqual({ sessionID: "ses_root" });
    expect(requestedLocation).toEqual({ directory: "/project" });
    const second = await mount();
    const frame = second.captureCharFrame();
    expect(frame).toContain("tdd");
    expect(frame).toContain("◆ ×1 ↳ ×3");
    await second.dispose();

    stats = {
      root: "ses_root",
      skills: [
        {
          id: "how",
          name: "how",
          primary: { tool: 0, prompt: 2, direct: 0 },
          subagent: { tool: 0, prompt: 0, direct: 0 },
        },
      ],
    };
    changed?.({ data: { rootSessionID: "ses_root" } });
    const third = await mount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await third.dispose();
    const fourth = await mount();
    const refreshed = fourth.captureCharFrame();
    expect(refreshed).toContain("how");
    expect(refreshed).toContain("◆ ×2 ↳ ×0");
    await fourth.dispose();
    stop();
    expect(stopped).toBe(1);
  });

  test("registerSkills syncs an unset catalog once per location and skips an empty one", async () => {
    let syncs = 0;
    let directory = "/project";
    let skills: ReadonlyArray<SkillInfo> | undefined;
    let sidebar: ((slot: { sessionID: string }) => unknown) | undefined;
    const context = {
      theme,
      storage: { store: () => [{ open: true }, () => Promise.resolve()] },
      data: {
        session: {
          get: () => ({ title: "draft session", location: { directory } }),
          message: { list: () => [] },
        },
        location: {
          skill: {
            list: () => skills,
            sync: () => {
              syncs += 1;
              return Promise.resolve();
            },
          },
        },
      },
      ui: {
        panel: { open: () => undefined },
        slot: (claim: { append?: string; render: (slot: { sessionID: string }) => unknown }) => {
          if (claim.append === "sidebar.content") sidebar = claim.render;
          return () => undefined;
        },
      },
    } as unknown as Plugin.Context;
    const renderSidebar = async () => {
      const element = sidebar?.({ sessionID: "ses_1" }) as JSX.Element;
      const setup = await testRender(() => h("box", { width: "100%" }, element), {
        width: 60,
        height: 12,
      });
      await setup.renderOnce();
      await setup.dispose();
    };
    const stop = registerSkills(context);
    await renderSidebar();
    await renderSidebar();
    expect(syncs).toBe(1);
    directory = "/other";
    await renderSidebar();
    expect(syncs).toBe(2);
    stop();
    syncs = 0;
    skills = [];
    const stopEmpty = registerSkills(context);
    await renderSidebar();
    expect(syncs).toBe(0);
    stopEmpty();
  });
});
