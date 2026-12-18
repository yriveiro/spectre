import { describe, expect, test } from "bun:test";
import type { SkillInfo } from "@opencode/client";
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

const loadedRow: SkillRow = {
  id: "tdd",
  name: "tdd",
  description: "Failing test first",
  inCatalog: true,
  loads: 2,
  byTrigger: { tool: 1, prompt: 1, direct: 0 },
};

const orphanRow: SkillRow = {
  id: "gone-skill",
  name: "gone-skill",
  inCatalog: false,
  loads: 1,
  byTrigger: { tool: 0, prompt: 0, direct: 1 },
};

const counts: SkillCounts = { loaded: 1, catalog: 2, inCatalog: 1, orphans: 0 };
const orphanCounts: SkillCounts = { loaded: 2, catalog: 2, inCatalog: 1, orphans: 1 };

const at = (frame: string, needle: string): { readonly x: number; readonly y: number } => {
  const lines = frame.split("\n");
  const y = lines.findIndex((line) => line.includes(needle));
  if (y === -1) throw new Error(`frame does not contain ${needle}`);
  const x = lines[y]?.indexOf(needle) ?? -1;
  if (x === -1) throw new Error(`frame does not contain ${needle}`);
  return { x, y };
};

describe("skills sidebar", () => {
  test("the collapsed header carries the catalog fraction and hides the rows", async () => {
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
    expect(frame).toContain("▶ Skills (1/2 loaded)");
    expect(frame).not.toContain("tdd");
    expect(frame).not.toContain("×2");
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
    expect(frame).toContain("▶ Skills (1/2 loaded +1)");
    expect(frame).not.toContain("tdd");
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
    expect(frame).toContain("×2");
    expect(frame).toContain("gone-skill");
    expect(frame).toContain("×1");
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
          counts: () => ({ loaded: 0, catalog: 2, inCatalog: 0, orphans: 0 }),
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
