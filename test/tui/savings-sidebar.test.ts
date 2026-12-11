import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import { h } from "../../tui/render.ts";
import { registerSavings } from "../../tui/savings/index.tsx";
import { savingsSidebar } from "../../tui/savings/sidebar.tsx";
import type { SavingsReport } from "../../tui/savings/usage.ts";

const BASE = RGBA.fromInts(220, 224, 232, 255);

const theme = {
  text: { base: BASE, muted: BASE, faint: BASE },
} as unknown as Plugin.Context["theme"];

const populated: SavingsReport = {
  tools: [
    {
      id: "read-shunt",
      label: "read shunt",
      hits: 4,
      summarized: 3,
      escalated: 1,
      raw: 10_000,
      served: 2_600,
      saved: 7_400,
      events: [],
    },
    {
      id: "biome",
      label: "biome",
      hits: 2,
      summarized: 2,
      escalated: 0,
      raw: 4_000,
      served: 2_000,
      saved: 2_000,
      events: [],
    },
    {
      id: "python",
      label: "python",
      hits: 0,
      summarized: 0,
      escalated: 0,
      raw: 0,
      served: 0,
      saved: 0,
      events: [],
    },
  ],
  activeTools: 2,
  totals: {
    hits: 6,
    summarized: 5,
    escalated: 1,
    raw: 14_000,
    served: 4_600,
    saved: 9_400,
  },
};

const at = (frame: string, needle: string): { readonly x: number; readonly y: number } => {
  const lines = frame.split("\n");
  const y = lines.findIndex((line) => line.includes(needle));
  if (y === -1) throw new Error(`frame does not contain ${needle}`);
  const x = lines[y]?.indexOf(needle) ?? -1;
  if (x === -1) throw new Error(`frame does not contain ${needle}`);
  return { x, y };
};

describe("savings sidebar", () => {
  test("hides completely when no token-cutting tool has fired", async () => {
    const empty: SavingsReport = {
      tools: populated.tools.map((one) => ({ ...one, hits: 0, saved: 0, raw: 0, served: 0 })),
      activeTools: 0,
      totals: { hits: 0, summarized: 0, escalated: 0, raw: 0, served: 0, saved: 0 },
    };
    const [open] = createSignal(true);
    const setup = await testRender(
      () =>
        savingsSidebar({
          theme,
          report: () => empty,
          open,
          onToggle: () => {},
          onOpenPanel: () => {},
        }),
      { width: 40, height: 10 },
    );
    await setup.renderOnce();
    expect(setup.captureCharFrame().trim()).toBe("");
    await setup.dispose();
  });

  test("renders only active rows when expanded and clicking toggle does not open panel", async () => {
    const [open] = createSignal(true);
    let toggled = 0;
    let opened = 0;
    const setup = await testRender(
      () =>
        savingsSidebar({
          theme,
          report: () => populated,
          open,
          onToggle: () => {
            toggled += 1;
          },
          onOpenPanel: () => {
            opened += 1;
          },
        }),
      { width: 40, height: 12 },
    );
    await setup.renderOnce();

    const expanded = setup.captureCharFrame();
    expect(expanded).toContain("▼ Savings");
    expect(expanded).toContain("read shunt");
    expect(expanded).toContain("7.4K -74%");
    expect(expanded).toContain("biome");
    expect(expanded).not.toContain("python");
    expect(expanded).toContain("⏱ see savings statistics");

    const toggle = at(expanded, "▼");
    await setup.mockMouse.click(toggle.x, toggle.y);
    expect(toggled).toBe(1);
    expect(opened).toBe(0);

    await setup.dispose();
  });

  test("renders collapsed summary and keeps see savings statistics clickable", async () => {
    const [open] = createSignal(false);
    let toggled = 0;
    let opened = 0;
    const setup = await testRender(
      () =>
        savingsSidebar({
          theme,
          report: () => populated,
          open,
          onToggle: () => {
            toggled += 1;
          },
          onOpenPanel: () => {
            opened += 1;
          },
        }),
      { width: 40, height: 12 },
    );
    await setup.renderOnce();

    const collapsed = setup.captureCharFrame();
    expect(collapsed).toContain("▶ Savings (2 · 9.4K · -67%)");
    expect(collapsed).not.toContain("read shunt");
    expect(collapsed).toContain("⏱ see savings statistics");

    const action = at(collapsed, "see savings statistics");
    await setup.mockMouse.click(action.x, action.y);
    expect(opened).toBe(1);
    expect(toggled).toBe(0);

    await setup.dispose();
  });

  test("reads slot.sessionID lazily instead of freezing it during slot render", async () => {
    let currentSession = "ses_a";
    let sessionReads = 0;
    let sidebarRender: ((slot: { readonly sessionID: string }) => unknown) | undefined;
    const messagesBySession: Record<string, ReadonlyArray<unknown>> = {
      ses_a: [
        {
          id: "m1",
          sessionID: "ses_a",
          type: "assistant",
          time: { created: 1 },
          content: [
            {
              type: "tool",
              id: "b1",
              name: "biome_biome_check",
              time: { created: 1, ran: 2, completed: 3 },
              state: {
                status: "completed",
                input: {},
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({ output: "ok", saved_tokens: 2000, savings_percent: 50 }),
                  },
                ],
              },
            },
          ],
        },
      ],
      ses_b: [
        {
          id: "m2",
          sessionID: "ses_b",
          type: "assistant",
          time: { created: 1 },
          content: [
            {
              type: "tool",
              id: "p1",
              name: "python_ruff_check",
              time: { created: 1, ran: 2, completed: 3 },
              state: {
                status: "completed",
                input: {},
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({ output: "ok", saved_tokens: 1500, savings_percent: 50 }),
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const context = {
      theme,
      storage: {
        store: () => [{ open: true }, () => Promise.resolve()],
      },
      data: {
        session: {
          get: (id: string) => ({ id }),
          message: { list: (id: string) => messagesBySession[id] ?? [] },
        },
      },
      ui: {
        panel: { open: () => {} },
        slot: (claim: {
          append?: string;
          render: (slot: { readonly sessionID: string }) => unknown;
        }) => {
          if (claim.append === "sidebar.content") sidebarRender = claim.render;
          return () => {};
        },
      },
    } as unknown as Plugin.Context;

    const stop = registerSavings(context);
    const slotProxy = {
      get sessionID() {
        sessionReads += 1;
        return currentSession;
      },
    };
    const element = sidebarRender?.(slotProxy);
    const readsAtCreate = sessionReads;

    currentSession = "ses_b";
    const setup = await testRender(() => h("box", { width: "100%" }, element), {
      width: 40,
      height: 12,
    });
    await setup.renderOnce();
    expect(sessionReads).toBeGreaterThan(readsAtCreate);
    expect(setup.captureCharFrame()).toContain("python");
    expect(setup.captureCharFrame()).not.toContain("biome");

    stop();
    await setup.dispose();
  });
});
