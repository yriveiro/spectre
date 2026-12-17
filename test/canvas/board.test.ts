import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Layer } from "effect";
import { Process, SpawnError } from "#tools/process";
import { brainAppLayer } from "../../tools/definitions/brain";
import { ledger as brainLedger } from "../../tools/definitions/brain/ledger";
import { type Content, normalizeContent } from "../../tools/definitions/canvas/contract";
import { renderPlan } from "../../tools/definitions/canvas/document";
import { primaryMessage } from "../../tools/definitions/canvas/problem";
import { boardPlan } from "../../tools/definitions/canvas/producers/board";
import { nocturnaBoard } from "../../tools/definitions/canvas/producers/nocturna";
import { verifyPlan } from "../../tools/definitions/canvas/verify";

const stubProcess = Layer.succeed(Process)({
  run: () => Effect.fail(new SpawnError({ message: "ripwire not stubbed in this test" })),
  available: () => Effect.succeed(true),
});
const xmlProcess = (out: string, code = 0, err = "") =>
  Layer.succeed(Process)({
    run: () => Effect.succeed({ out, err, code }),
    available: () => Effect.succeed(true),
  });
const board = (
  project: string,
  content: Content,
  processLayer: Layer.Layer<Process> = stubProcess,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const normalized = normalizeContent(content);
      if (normalized._tag === "Failure")
        return { ok: false as const, problem: primaryMessage(normalized.failure) };
      if (normalized.success.kind !== "board")
        return { ok: false as const, problem: "expected board content" };
      const planned = yield* boardPlan(project, normalized.success).pipe(
        Effect.provide(Layer.mergeAll(brainAppLayer({} as never), processLayer)),
      );
      if (planned._tag === "Failure")
        return { ok: false as const, problem: primaryMessage(planned.failure) };
      const files: Readonly<Record<string, string>> = {
        "index.html": renderPlan(planned.success),
      };
      const verified = verifyPlan(planned.success, files);
      if (verified._tag === "Failure")
        return { ok: false as const, problem: primaryMessage(verified.failure) };
      return {
        ok: true as const,
        title: verified.success.title,
        files: verified.success.files,
        warnings: verified.success.warnings.map((diagnostic) => diagnostic.message),
      };
    }),
  );

const PROJECT = join(Bun.env.TMPDIR ?? "/tmp", `canvas-board-${process.pid}`);

beforeEach(async () => {
  await rm(PROJECT, { recursive: true, force: true });
  await Bun.write(
    join(PROJECT, "src/sample.ts"),
    "export const computeScore = (x: number): number => x * 2;\nexport const BASE = 10;\n",
  );
  await Bun.write(join(PROJECT, ".spectre/run.md"), "## Round 1\n\nAll tests green.\n");
});

afterAll(async () => {
  await rm(PROJECT, { recursive: true, force: true });
});

describe("board composer", () => {
  test("composes KPI cards, SVG charts, sortable tables, Pele diagrams, highlighted code, and brain/goal evidence", async () => {
    await Effect.runPromise(
      brainLedger(AbsolutePath.make(PROJECT)).mint({
        kind: "decision",
        claim: "Use local host computation for canvas charts.",
        subject: ["tools/definitions/canvas/board.ts"],
      }),
    );

    const result = await board(PROJECT, {
      kind: "board",
      title: "Canvas Architecture Workspace",
      summary: "Structured board rendered on the local host.",
      sections: [
        {
          key: "metrics",
          kind: "kpi",
          heading: "Token Cost",
          items: [
            { label: "Saved Output Tokens", value: "88%", delta: "-3.4k tokens", tone: "good" },
            { label: "Hydration Cost", value: "0 ms", tone: "neutral" },
          ],
        },
        {
          key: "chart-bars",
          kind: "chart",
          heading: "Tokens by Mode",
          chart: "bar",
          unit: "tok",
          note: "Measured per publish call",
          data: [
            { label: "Raw Page", value: 3800 },
            { label: "Board", value: 420 },
          ],
        },
        {
          key: "chart-horiz",
          kind: "chart",
          heading: "Horizontal Comparison",
          chart: "horizontal-bar",
          data: [
            { label: "Local SVG", value: 12 },
            { label: "Model D3", value: 95 },
          ],
        },
        {
          key: "chart-line",
          kind: "chart",
          heading: "Latency Trend",
          chart: "line",
          unit: "ms",
          data: [
            { label: "T1", value: 120 },
            { label: "T2", value: 80 },
            { label: "T3", value: 45 },
          ],
        },
        {
          key: "matrix",
          kind: "table",
          heading: "Feature Matrix",
          columns: ["Surface", "Status"],
          rows: [
            ["Highlight", "Ready"],
            ["Pele Zoom", "Ready"],
          ],
        },
        {
          key: "flow",
          kind: "diagram",
          heading: "Execution Flow",
          mermaid: "flowchart LR\n  Host --> Artifact",
          caption: "Zero LLM layout tokens",
        },
        {
          key: "snippet",
          kind: "code",
          heading: "Verified Implementation",
          code: "export const computeScore = (x: number): number => x * 2;",
          at: { path: "src/sample.ts", line: 1, symbol: "computeScore" },
        },
        {
          key: "adr",
          kind: "callout",
          heading: "ADR-1: Host Rendering",
          tone: "decision",
          markdown: "Render charts and tables in **Bun**.",
          at: { path: "src/sample.ts", line: 2, symbol: "BASE" },
        },
        {
          key: "brain-view",
          kind: "evidence",
          heading: "Project Brain Claims",
          source: { kind: "brain" },
        },
        {
          key: "goal-view",
          kind: "evidence",
          heading: "Goal Ledger",
          source: { kind: "goal" },
        },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(html).toContain("Canvas Architecture Workspace");
    expect(html).toContain("88%");
    expect(html).toContain('<figure class="chart-figure"><svg');
    expect(html).toContain("data-table");
    expect(html).toContain("data-pele-diagram");
    expect(html).toContain(
      '<span class="hl-k">export</span> <span class="hl-k">const</span> computeScore',
    );
    expect(html).toContain("src/sample.ts:1 · computeScore");
    expect(html).toContain("Use local host computation for canvas charts.");
    expect(html).toContain("All tests green.");
  });

  test("keeps keyed section ids stable and suffixes only unkeyed heading slugs", async () => {
    const result = await board(PROJECT, {
      kind: "board",
      title: "Section ids",
      sections: [
        { key: "metrics", kind: "callout", heading: "Metrics", markdown: "Keyed." },
        { kind: "callout", heading: "!!!", markdown: "Unkeyed." },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(html).toContain('id="metrics"');
    expect(html).not.toContain('id="metrics-1"');
    expect(html).toContain('id="section-2"');
  });

  test("normalizes relative citation paths before rendering", async () => {
    const result = await board(PROJECT, {
      kind: "board",
      title: "Citation path",
      sections: [
        {
          kind: "code",
          heading: "Sample",
          code: "export const computeScore = 1;",
          at: { path: "./src/sample.ts", line: 1 },
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.problem);
    expect(result.files["index.html"]).toContain("src/sample.ts:1");
    expect(result.files["index.html"]).not.toContain("./src/sample.ts");
  });

  test("refuses a citation to a non-existent file, out-of-range line, or missing symbol", async () => {
    const missingFile = await board(PROJECT, {
      kind: "board",
      title: "Bad Citation",
      sections: [
        {
          kind: "code",
          heading: "Missing",
          code: "const x = 1;",
          at: { path: "src/missing.ts", line: 1 },
        },
      ],
    });
    expect(missingFile.ok).toBe(false);
    if (missingFile.ok) throw new Error("expected refusal");
    expect(missingFile.problem).toContain("does not exist");

    const badLine = await board(PROJECT, {
      kind: "board",
      title: "Bad Line",
      sections: [
        {
          kind: "code",
          heading: "Out of range",
          code: "const x = 1;",
          at: { path: "src/sample.ts", line: 99 },
        },
      ],
    });
    expect(badLine.ok).toBe(false);
    if (badLine.ok) throw new Error("expected refusal");
    expect(badLine.problem).toContain("outside the file's");

    const badSymbol = await board(PROJECT, {
      kind: "board",
      title: "Bad Symbol",
      sections: [
        {
          kind: "callout",
          heading: "Missing sym",
          markdown: "Note",
          at: { path: "src/sample.ts", line: 1, symbol: "nonExistentSymbol" },
        },
      ],
    });
    expect(badSymbol.ok).toBe(false);
    if (badSymbol.ok) throw new Error("expected refusal");
    expect(badSymbol.problem).toContain("nonExistentSymbol");
  });

  test("composes a table with CSS-like session title text and single-escaped papercut target", async () => {
    const content = nocturnaBoard({
      status: "collected",
      project: "p",
      windowDays: 7,
      cutoffAt: 0,
      scannedInWindow: 1,
      skippedAnalyzed: 0,
      remainingUnanalyzed: 0,
      trackedInStorage: 0,
      truncated: false,
      unreadable: [],
      totals: {
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        toolCalls: 0,
        toolErrors: 0,
        retries: 0,
        compactions: 0,
      },
      topTools: [],
      topSkills: [],
      skillCoUse: [],
      skillCoverage: { live: 0, transcript: 0, hybrid: 0, none: 1, partial: 0 },
      sessions: [
        {
          id: "ses_css",
          title: "Fix inline style=background:url(icon.svg)",
          agent: "spectre",
          outcome: "succeeded",
          createdAt: 1,
          updatedAt: 2,
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
          userTurns: 1,
          assistantSteps: 1,
          retries: 0,
          compactions: 0,
          compacted: false,
          subagentsSpawned: 0,
          shellFailed: 0,
          skillsLoaded: [],
          telemetryCoverage: "none",
          telemetryPartial: false,
          tools: [],
          anomalyScore: 0,
        },
      ],
      papercuts: {
        status: "ok",
        openGroups: 1,
        newReportsInWindow: 1,
        scanTruncated: false,
        topGroups: [
          {
            groupId: "pc_1",
            targetKind: "tool",
            target: "tool &lt;alpha&gt; &amp; beta",
            projects: 1,
            occurrences: 2,
            reopened: false,
          },
        ],
      },
    });

    const result = await board(PROJECT, content);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(html).toContain("<td>Fix inline style=background:url(icon.svg)</td>");
    expect(html).toContain("<td>tool &lt;alpha&gt; &amp; beta</td>");
    expect(html).not.toContain("&amp;lt;");
    expect(html).not.toContain("&amp;amp;");
  });

  test("empty sections are refused by normalization with the contract messages", async () => {
    const noKpi = await board(PROJECT, {
      kind: "board",
      title: "Empty KPI",
      sections: [{ kind: "kpi", heading: "Totals", items: [] }],
    });
    expect(noKpi.ok).toBe(false);
    if (noKpi.ok) throw new Error("expected refusal");
    expect(noKpi.problem).toBe('KPI section "Totals" has no items');

    const noChart = await board(PROJECT, {
      kind: "board",
      title: "Empty chart",
      sections: [{ kind: "chart", heading: "Trend", chart: "line", data: [] }],
    });
    expect(noChart.ok).toBe(false);
    if (noChart.ok) throw new Error("expected refusal");
    expect(noChart.problem).toBe('Chart section "Trend" has no data points');

    const noColumns = await board(PROJECT, {
      kind: "board",
      title: "Empty table",
      sections: [{ kind: "table", heading: "Rows", columns: [], rows: [] }],
    });
    expect(noColumns.ok).toBe(false);
    if (noColumns.ok) throw new Error("expected refusal");
    expect(noColumns.problem).toBe('Table section "Rows" has no columns');
  });

  test("board plan receipts verify and design system passes", async () => {
    const normalized = normalizeContent({
      kind: "board",
      title: "Receipt Board",
      sections: [
        {
          key: "metrics",
          kind: "kpi",
          heading: "Metrics",
          items: [{ label: "Score", value: "1" }],
        },
      ],
    });
    expect(normalized._tag).toBe("Success");
    if (normalized._tag === "Failure" || normalized.success.kind !== "board") return;
    const planned = await Effect.runPromise(
      boardPlan(PROJECT, normalized.success).pipe(
        Effect.provide(Layer.mergeAll(brainAppLayer({} as never), stubProcess)),
      ),
    );
    expect(planned._tag).toBe("Success");
    if (planned._tag === "Failure") return;
    expect(planned.success.frame).toBe("canvas");
    expect(planned.success.mode).toBe("designed");
    const html = renderPlan(planned.success);
    const verified = verifyPlan(planned.success, { "index.html": html });
    expect(verified._tag).toBe("Success");
    if (verified._tag === "Failure") return;
    expect(verified.success.receipt.checked).toContain("design-system");
    expect(verified.success.receipt.checked).toContain("entry");
    expect(verified.success.receipt.checked).toContain("dead-anchor");
    expect(verified.success.files["index.html"]).toBe(html);
  });
});

describe("board evidence failures", () => {
  test("unreadable goal ledger refuses instead of claiming absence", async () => {
    await Bun.$`chmod 000 ${join(PROJECT, ".spectre/run.md")}`.quiet();
    try {
      const result = await board(PROJECT, {
        kind: "board",
        title: "Goal board",
        sections: [{ kind: "evidence", source: { kind: "goal" }, heading: "Goal" }],
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.problem).toContain("could not read the goal ledger");
    } finally {
      await Bun.$`chmod 644 ${join(PROJECT, ".spectre/run.md")}`.quiet();
    }
  });

  const withRipwireEnv = async (run: () => Promise<void>) => {
    const prev = process.env.SPECTRE_RIPWIRE;
    process.env.SPECTRE_RIPWIRE = "ripwire";
    try {
      await run();
    } finally {
      if (prev === undefined) delete process.env.SPECTRE_RIPWIRE;
      else process.env.SPECTRE_RIPWIRE = prev;
    }
  };

  test("ripwire hotspots renders canned XML through the stubbed Process", async () => {
    await withRipwireEnv(async () => {
      const result = await board(
        PROJECT,
        {
          kind: "board",
          title: "Hot board",
          sections: [
            {
              kind: "evidence",
              source: { kind: "ripwire", report: "hotspots" },
              heading: "Hotspots",
            },
          ],
        },
        xmlProcess(`<f p="src/a.ts" churn="3" ccx="9" score="27" top="run"/>`),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.files["index.html"]).toContain("src/a.ts");
    });
  });

  test("ripwire spawn failure is named in the refusal", async () => {
    await withRipwireEnv(async () => {
      const result = await board(PROJECT, {
        kind: "board",
        title: "Hot board",
        sections: [
          {
            kind: "evidence",
            source: { kind: "ripwire", report: "hotspots" },
            heading: "Hotspots",
          },
        ],
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.problem).toContain("could not run ripwire --hotspots:");
      expect(result.problem).toContain("could not start");
    });
  });

  test("ripwire nonzero exit names the exit code and stderr line", async () => {
    await withRipwireEnv(async () => {
      const result = await board(
        PROJECT,
        {
          kind: "board",
          title: "Hot board",
          sections: [
            {
              kind: "evidence",
              source: { kind: "ripwire", report: "hotspots" },
              heading: "Hotspots",
            },
          ],
        },
        xmlProcess("", 1, "boom\n"),
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.problem).toContain("exited 1: boom");
    });
  });
});
