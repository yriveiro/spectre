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
  forbidden: false,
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
      name: "search",
      agent: "operator",
      ref: "opencode-go/muse-spark-1.3-contributor#high",
      tokens: { input: 100, output: 20, reasoning: 5, cacheRead: 406_000, cacheWrite: 75 },
      cost: 0.25,
    }),
    buildRow({
      kind: "profile",
      name: "deep",
      agent: "spectre",
      ref: "opencode-go/glm-5.3#high",
      crosscheck: true,
      tokens: { input: 10, output: 5, reasoning: 0, cacheRead: 1_000, cacheWrite: 0 },
      cost: 0.01,
    }),
    buildRow({
      kind: "profile",
      agent: "operator",
      ref: undefined,
      forbidden: true,
      tokens: { input: 50, output: 10, reasoning: 0, cacheRead: 100_000, cacheWrite: 0 },
      cost: 0.05,
    }),
  ],
  totals: {
    runs: 4,
    tokens: { input: 460, output: 335, reasoning: 5, cacheRead: 21_407_000, cacheWrite: 575 },
    cost: 0.31,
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
    { width: 64, height: 16 },
  );

describe("subagents sidebar", () => {
  test("expanded rows show main, routed, crosscheck, and forbidden labels with token splits", async () => {
    const [open] = createSignal(true);
    const setup = await render(open);
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("▼ Spectre Profile");
    expect(frame).toContain("see session statistics");
    expect(frame).toContain("+1.2K ↺20.9M $0.00");
    expect(frame).toContain("+200 ↺406K $0.25");
    expect(frame).toContain("+15 ↺1K $0.01");
    expect(frame).toContain("+60 ↺100K $0.05");
    expect(frame).toContain("main · spectre");
    expect(frame).toContain("→ search · operator");
    expect(frame).toContain("⇄ deep · spectre");
    expect(frame).toContain("⚠ no profile · operator");
    expect(frame).not.toContain("? operator");
    expect(frame).not.toContain("unrouted");

    await setup.dispose();
  });

  test("the collapsed header folds the rows into a new-over-cached summary", async () => {
    const [open] = createSignal(false);
    const setup = await render(open);
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("▶ Spectre Profile (4 · +1.4K ↺21.4M $0.31)");
    expect(frame).not.toContain("→ search · operator");
    expect(frame).not.toContain("⚠ no profile");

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

describe("the subagent footer reads the child's attached profile", () => {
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

  const attachment = (profile: string, agent: string, ref: string) => ({
    spectreProfile: {
      current: { profile, agent, ref, crosscheck: false },
      history: [],
    },
  });

  test("a child with no valid attachment renders the forbidden line", () => {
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
    ).toBe("⚠ no profile · general");
  });

  test("a matched attachment keeps its profile name, dots, and cost", () => {
    expect(
      subagentLine({
        session: {
          parentID: "ses_root",
          agent: "explore",
          metadata: attachment("explore", "explore", "acme/glm-5.3-flash#low"),
          model: { providerID: "acme", id: "glm-5.3-flash", variant: "low" },
        },
        profiles,
        resolutions,
      }),
    ).toBe("explore glm ●○○○, $0.3/$0.4");
  });

  test("an attached profile missing from config still names it with the ref fallback", () => {
    expect(
      subagentLine({
        session: {
          parentID: "ses_root",
          agent: "spectre",
          metadata: attachment("retired", "spectre", "acme/muse-spark-1.3#high"),
          model: { providerID: "acme", id: "muse-spark-1.3", variant: "high" },
        },
        profiles,
        resolutions,
      }),
    ).toBe("retired acme/muse-spark-1.3#high ●●●○");
  });
});
