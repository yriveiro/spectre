import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import { subagentLine } from "../../tui/routing/controller-composer.tsx";
import { subagentsSidebar } from "../../tui/subagents/sidebar.tsx";
import { formatCost, type ProfileUsage, type SessionUsage } from "../../tui/subagents/usage.ts";

const BASE = RGBA.fromInts(220, 224, 232, 255);

const theme = {
  text: { base: BASE, muted: BASE, faint: BASE },
} as unknown as Plugin.Context["theme"];

const buildRow = (over: Partial<ProfileUsage>): ProfileUsage => ({
  kind: "main",
  name: undefined,
  agent: "spectre",
  ref: "provider/model",
  unrouted: false,
  crosscheck: false,
  tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
  cost: 0,
  runs: [],
  children: 1,
  running: false,
  ...over,
});

const report: SessionUsage = {
  rows: [
    buildRow({
      tokens: { input: 400, output: 300, reasoning: 0, cacheRead: 20_900_000, cacheWrite: 500 },
    }),
    buildRow({
      kind: "profile",
      agent: "operator",
      ref: undefined,
      unrouted: true,
      tokens: { input: 100, output: 20, reasoning: 5, cacheRead: 406_000, cacheWrite: 75 },
      cost: 0.25,
    }),
  ],
  totals: {
    runs: 2,
    tokens: { input: 500, output: 320, reasoning: 5, cacheRead: 21_306_000, cacheWrite: 575 },
    cost: 0.25,
  },
};

const render = (open: () => boolean) =>
  testRender(
    () =>
      subagentsSidebar({
        theme,
        report: () => report,
        open,
        onToggle: () => undefined,
        onOpenPanel: () => undefined,
      }),
    { width: 38, height: 14 },
  );

describe("subagents sidebar", () => {
  test("expanded rows read new tokens and cached tokens apart", async () => {
    const [open] = createSignal(true);
    const setup = await render(open);
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("+1.2K ↺20.9M $0.00");
    expect(frame).toContain("+200 ↺406K $0.25");
    expect(frame).toContain("? operator");
    expect(frame).not.toContain("operator (unrouted)");

    await setup.dispose();
  });

  test("the collapsed header folds the rows into a new-over-cached summary", async () => {
    const [open] = createSignal(false);
    const setup = await render(open);
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("▶ Session (2 · +1.4K ↺21.3M $0.25)");
    expect(frame).not.toContain("? operator");

    await setup.dispose();
  });

  test("cost rounds to two decimals", () => {
    expect(formatCost(0)).toBe("$0.00");
    expect(formatCost(0.004)).toBe("$0.00");
    expect(formatCost(0.005)).toBe("$0.01");
    expect(formatCost(0.25)).toBe("$0.25");
    expect(formatCost(1.239)).toBe("$1.24");
  });
});

describe("the subagent footer names the session agent when no profile matches", () => {
  const profiles = [
    { name: "mechanical", agent: "mechanical" },
    { name: "explore", agent: "explore" },
  ];

  const resolutions = [
    {
      profile: "mechanical",
      alias: "muse",
      ref: "acme/muse-spark-1.3#high",
      rung: "high",
      cost: "$0.1/$0.2",
      crosscheck: undefined,
      crosscheckCost: undefined,
      crosscheckProblem: undefined,
      problem: undefined,
    },
    {
      profile: "explore",
      alias: "glm",
      ref: "acme/glm-5.3-flash#low",
      rung: "low",
      cost: "$0.3/$0.4",
      crosscheck: undefined,
      crosscheckCost: undefined,
      crosscheckProblem: undefined,
      problem: undefined,
    },
  ];

  test("an unmatched agent shows its own name, no profile dots, and no cost", () => {
    expect(
      subagentLine({
        session: {
          parentID: "ses_root",
          agent: "general",
          model: { providerID: "acme", id: "other" },
        },
        profiles,
        resolutions,
      }),
    ).toBe("general acme/other ○○○○");
  });

  test("a matched agent keeps its profile name, dots, and cost", () => {
    expect(
      subagentLine({
        session: {
          parentID: "ses_root",
          agent: "explore",
          model: { providerID: "acme", id: "glm-5.3-flash", variant: "low" },
        },
        profiles,
        resolutions,
      }),
    ).toBe("explore glm ●○○○, $0.3/$0.4");
  });
});
