import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import { type SkillCounts, skillsSidebar } from "../../tui/skills/sidebar.tsx";
import type { SkillReport } from "../../tui/skills/usage.ts";

const BASE = RGBA.fromInts(220, 224, 232, 255);

const theme = {
  text: { base: BASE, muted: BASE, faint: BASE },
} as unknown as Plugin.Context["theme"];

const report: SkillReport = {
  loaded: [
    {
      id: "tdd",
      name: "tdd",
      loads: 2,
      byTrigger: { tool: 2, prompt: 0, direct: 0 },
      last: "tool",
    },
  ],
  loads: 2,
};

const counts: SkillCounts = { loaded: 1, total: 2 };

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
          report: () => report,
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
          report: () => report,
          counts: () => counts,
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
    expect(frame).toContain("see all skills");
    const action = at(frame, "see all skills");
    await setup.mockMouse.click(action.x, action.y);
    expect(opened).toBe(1);
    expect(toggled).toBe(0);
    await setup.dispose();
  });

  test("the block hides when nothing loaded and the catalog is empty", async () => {
    const [open] = createSignal(true);
    const setup = await testRender(
      () =>
        skillsSidebar({
          theme,
          report: () => ({ loaded: [], loads: 0 }),
          counts: () => ({ loaded: 0, total: 0 }),
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 60, height: 12 },
    );
    await setup.renderOnce();
    expect(setup.captureCharFrame()).not.toContain("Skills");
    await setup.dispose();
  });
});
