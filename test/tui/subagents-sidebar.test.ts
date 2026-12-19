import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/tui";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import { DEFAULT_PROFILES } from "../../tools/definitions/routing/types.ts";
import { subagentLine } from "../../tui/routing/controller-composer.tsx";
import { subagentsSidebar } from "../../tui/subagents/sidebar.tsx";
import {
  CUSTOM_PROFILE_GLYPH,
  formatCost,
  PROFILE_GLYPHS,
  type ProfileUsage,
  profileLegend,
  profileRowLabel,
  type SessionUsage,
} from "../../tui/subagents/usage.ts";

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
    expect(frame).toContain("→ ⌕ operator");
    expect(frame).toContain("⇄ ◈ spectre");
    expect(frame).toContain("⚠ no profile · operator");
    expect(frame).not.toContain("→ search · operator");
    expect(frame).not.toContain("⇄ deep · spectre");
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
    expect(frame).not.toContain("→ ⌕ operator");
    expect(frame).not.toContain("⚠ no profile");

    await setup.dispose();
  });

  test("profile rows fit the 37-column sidebar width without clipping", async () => {
    const [open] = createSignal(true);
    const setup = await testRender(
      () =>
        subagentsSidebar({
          theme,
          report: () => report,
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 37, height: 16 },
    );
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("→ ⌕ operator");
    expect(frame).toContain("⇄ ◈ spectre");
    expect(frame).toContain("+200 ↺406K $0.25");
    expect(frame).not.toContain("→ search");

    await setup.dispose();
  });

  test("custom profiles carry a fallback glyph so their agent name stays visible", async () => {
    const [open] = createSignal(true);
    const custom: SessionUsage = {
      rows: [
        buildRow({
          kind: "profile",
          name: "nocturna-audit",
          agent: "nocturna",
          tokens: { input: 100, output: 20, reasoning: 0, cacheRead: 11_500_000, cacheWrite: 0 },
          cost: 0,
        }),
        buildRow({
          kind: "profile",
          name: "swarm-review",
          agent: "spectre",
          tokens: { input: 50, output: 10, reasoning: 0, cacheRead: 1_100_000, cacheWrite: 0 },
          cost: 0,
        }),
      ],
      totals: {
        runs: 2,
        tokens: { input: 150, output: 30, reasoning: 0, cacheRead: 12_600_000, cacheWrite: 0 },
        cost: 0,
      },
    };
    const setup = await testRender(
      () =>
        subagentsSidebar({
          theme,
          report: () => custom,
          open,
          onToggle: () => undefined,
          onOpenPanel: () => undefined,
        }),
      { width: 37, height: 16 },
    );
    await setup.renderOnce();

    const frame = setup.captureCharFrame();
    expect(frame).toContain("→ ◇ nocturna");
    expect(frame).toContain("→ ◇ spectre");
    expect(frame).not.toContain("nocturna-audit");
    expect(frame).not.toContain("...");

    await setup.dispose();
  });

  test("the glyph map covers every built-in profile with unique one-cell glyphs", () => {
    expect(Object.keys(PROFILE_GLYPHS).toSorted()).toEqual(
      Object.keys(DEFAULT_PROFILES).toSorted(),
    );
    const glyphs = Object.values(PROFILE_GLYPHS);
    expect(new Set(glyphs).size).toBe(glyphs.length);
    for (const glyph of glyphs) {
      expect(glyph).toBeDefined();
      expect(Bun.stringWidth(glyph!)).toBe(1);
    }
    expect(Bun.stringWidth(CUSTOM_PROFILE_GLYPH)).toBe(1);
    expect(glyphs).not.toContain(CUSTOM_PROFILE_GLYPH);
  });

  test("row labels use a glyph without the separator for every profile", () => {
    expect(
      profileRowLabel(buildRow({ kind: "profile", name: "mechanical", agent: "operator" })),
    ).toBe("→ ⚙ operator");
    expect(
      profileRowLabel(
        buildRow({ kind: "profile", name: "thinking", agent: "spectre", crosscheck: true }),
      ),
    ).toBe("⇄ ∴ spectre");
    expect(profileRowLabel(buildRow({ kind: "profile", name: "docs", agent: "operator" }))).toBe(
      "→ ◇ operator",
    );
    expect(
      profileRowLabel(buildRow({ kind: "profile", name: "nocturna-audit", agent: "nocturna" })),
    ).toBe("→ ◇ nocturna");
    expect(
      profileRowLabel(buildRow({ kind: "profile", name: "constructor", agent: "operator" })),
    ).toBe("→ ◇ operator");
    expect(
      profileRowLabel(buildRow({ kind: "profile", name: "toString", agent: "operator" })),
    ).toBe("→ ◇ operator");
    expect(profileRowLabel(buildRow({ kind: "main", agent: "spectre" }))).toBe("main · spectre");
    expect(profileRowLabel(buildRow({ kind: "compaction", agent: "spectre" }))).toBe("compaction");
    expect(
      profileRowLabel(
        buildRow({ kind: "profile", agent: "operator", forbidden: true, name: undefined }),
      ),
    ).toBe("⚠ no profile · operator");
  });

  test("band legends keep the full profile name beside its glyph", () => {
    expect(
      profileLegend(buildRow({ kind: "profile", name: "mechanical", agent: "operator" })),
    ).toBe("→ ⚙ mechanical · operator");
    expect(
      profileLegend(
        buildRow({ kind: "profile", name: "thinking", agent: "spectre", crosscheck: true }),
      ),
    ).toBe("⇄ ∴ thinking · spectre");
    expect(profileLegend(buildRow({ kind: "profile", name: "docs", agent: "operator" }))).toBe(
      "→ ◇ docs · operator",
    );
    expect(profileLegend(buildRow({ kind: "main", agent: "spectre" }))).toBe("main · spectre");
    expect(
      profileLegend(
        buildRow({ kind: "profile", agent: "operator", forbidden: true, name: undefined }),
      ),
    ).toBe("⚠ no profile · operator");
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
