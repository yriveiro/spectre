import { describe, expect, test } from "bun:test";
import type { Review } from "../../tools/definitions/canvas/contract";
import type { Evidence } from "../../tools/definitions/canvas/diff/evidence";
import { prPlan } from "../../tools/definitions/canvas/producers/pr";

const pr = (evidence: Parameters<typeof prPlan>[0], review: Review): ComposedPlan => {
  const planned = prPlan(evidence, review);
  if (planned._tag === "Failure") return { ok: false, problem: primaryMessage(planned.failure) };
  return composePlan(planned.success);
};

import type {
  DiagramContent,
  DiagramDocument,
  ReportContent,
  ReportDocument,
} from "../../tools/definitions/canvas/contract";
import { primaryMessage } from "../../tools/definitions/canvas/problem";
import { diagramPlan, reportPlan } from "../../tools/definitions/canvas/render/documents";
import { type ComposedPlan, composePlan, normalized } from "./helpers";

const report = (content: ReportContent): ComposedPlan => {
  const planned = reportPlan(normalized<ReportDocument>(content));
  return planned._tag === "Failure"
    ? { ok: false, problem: primaryMessage(planned.failure) }
    : composePlan(planned.success);
};

const diagram = (content: DiagramContent): ComposedPlan => {
  const planned = diagramPlan(normalized<DiagramDocument>(content));
  return planned._tag === "Failure"
    ? { ok: false, problem: primaryMessage(planned.failure) }
    : composePlan(planned.success);
};

import {
  COMPARISON_KIT_CSS,
  contrastRatio,
  contrastViolations,
  DARK_COLORS,
  DASHBOARD_KIT_CSS,
  DESIGN_SYSTEM_ID,
  designProblem,
  designViolations,
  documentShell,
  EXPLAINER_KIT_CSS,
  LIGHT_COLORS,
  MAP_KIT_CSS,
  PLAN_KIT_CSS,
  PR_STORY_KIT_CSS,
  PRINT_COLORS,
  RUNBOOK_KIT_CSS,
} from "../../tools/definitions/canvas/render/design";
import { document } from "../../tools/definitions/canvas/render/shell";

const clean = (): string => document({ title: "Design fixture", body: "<p>x</p>" });

const rulesOf = (html: string): ReadonlyArray<string> =>
  designViolations(html).map((one) => one.rule);

describe("the design system tokens", () => {
  test("every theme defines the same color token set", () => {
    expect(Object.keys(DARK_COLORS).toSorted()).toEqual(Object.keys(LIGHT_COLORS).toSorted());
    expect(Object.keys(PRINT_COLORS).toSorted()).toEqual(Object.keys(LIGHT_COLORS).toSorted());
    expect(LIGHT_COLORS["--bg"]).toBe("#fbfbf9");
    expect(DARK_COLORS["--bg"]).toBe("#161615");
  });

  test("every text and signal token passes WCAG AA contrast in all three themes", () => {
    expect(contrastViolations()).toEqual([]);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
  });
});

describe("the consistency check", () => {
  test("passes a shell document", () => {
    const html = clean();
    expect(html).toContain(`data-design-system="${DESIGN_SYSTEM_ID}"`);
    expect(designViolations(html)).toEqual([]);
    expect(designProblem(html)).toBeUndefined();
  });

  test("passes a document styled with the workflow map kit", () => {
    const html = documentShell({
      title: "Map",
      styles: MAP_KIT_CSS,
      body: '<div class="spectre-map"></div>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes a document styled with the explainer kit", () => {
    const html = documentShell({
      title: "Explainer",
      styles: EXPLAINER_KIT_CSS,
      body: '<article class="spectre-explainer"></article>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes a document styled with the comparison kit", () => {
    const html = documentShell({
      title: "Comparison",
      styles: COMPARISON_KIT_CSS,
      body: '<article class="spectre-comparison"></article>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes a document styled with the PR story kit", () => {
    const html = documentShell({
      title: "PR story",
      styles: PR_STORY_KIT_CSS,
      body: '<article class="spectre-pr-story"></article>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes a document styled with the plan kit", () => {
    const html = documentShell({
      title: "Plan",
      styles: PLAN_KIT_CSS,
      body: '<article class="spectre-plan"></article>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes a document styled with the dashboard kit", () => {
    const html = documentShell({
      title: "Dashboard",
      styles: DASHBOARD_KIT_CSS,
      body: '<article class="spectre-dashboard"></article>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes a document styled with the runbook kit", () => {
    const html = documentShell({
      title: "Runbook",
      styles: RUNBOOK_KIT_CSS,
      body: '<article class="spectre-runbook"></article>',
    });
    expect(designViolations(html)).toEqual([]);
  });

  test("passes canvas report and diagram renders", () => {
    const reportResult = report({
      kind: "report",
      title: "Checkout latency",
      markdown: "## What changed\n\np95 fell.\n\n```mermaid\nflowchart LR\n  A --> B\n```",
    });
    if (!reportResult.ok) throw new Error(reportResult.problem);
    const reportHtml = reportResult.files["index.html"] ?? "";
    expect(designViolations(reportHtml)).toEqual([]);

    const diagramResult = diagram({
      kind: "diagram",
      title: "Publish path",
      takeaway: "One design system wraps every figure.",
      mermaid: "flowchart LR\n  A[compose] --> B[publish]",
    });
    if (!diagramResult.ok) throw new Error(diagramResult.problem);
    expect(designViolations(diagramResult.files["index.html"] ?? "")).toEqual([]);
  });

  test("passes a canvas-pr render", () => {
    const evidence: Evidence = {
      token: "pr-7-c002efd-abcdef",
      directory: "/tmp/evidence",
      subject: {
        kind: "pull-request",
        number: 7,
        repository: "yriveiro/spectre",
        url: "https://github.com/yriveiro/spectre/pull/7",
        title: "Design system",
        author: "yriveiro",
        state: "open",
        headSha: "c002efd",
        baseRef: "main",
        headRef: "design-system",
        additions: 1,
        deletions: 0,
        changedFiles: 1,
        isDraft: false,
        body: "",
      },
      files: [
        {
          status: "read",
          index: 1,
          path: "src/a.ts",
          additions: 1,
          deletions: 0,
          rows: [
            { kind: "hunk", header: "@@ -1,1 +1,2 @@" },
            { kind: "context", old: 1, new: 1, text: "one" },
            { kind: "added", new: 2, text: "two" },
          ],
        },
      ],
      cross: {
        kind: "matched",
        parsed: { files: 1, additions: 1, deletions: 0 },
        reported: { files: 1, additions: 1, deletions: 0 },
      },
      problems: [],
      rows: [],
    };
    const review: Review = {
      summary: "The page renders through the shared design system.",
      groups: [{ heading: "Core", paths: ["src/a.ts"] }],
      points: [
        {
          kind: "change",
          text: "One added row.",
          at: { path: "src/a.ts", side: "head", line: 2 },
        },
      ],
    };
    const result = pr(evidence, review);
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(designViolations(html)).toEqual([]);
  });

  test("rejects a drifted palette value and names the token", () => {
    const html = clean().replace("--accent: #7a4b00;", "--accent: #ff0000;");
    const violations = designViolations(html);
    expect(violations.some((one) => one.rule === "design-system/drifted-token")).toBe(true);
    expect(violations.some((one) => one.message.includes("--accent"))).toBe(true);
    expect(designProblem(html)).toContain("design-system/drifted-token");
  });

  test("rejects a missing dark-theme token and reports theme parity", () => {
    const html = clean().replace("  --accent: #f0b45e;\n", "");
    const rules = rulesOf(html);
    expect(rules).toContain("design-system/missing-token");
    expect(rules).toContain("design-system/theme-parity");
  });

  test("rejects a raw color and a hardcoded font family in authored CSS", () => {
    const html = clean().replace(
      "</style>",
      ".drift { color: #ff00ff; font-family: Georgia, serif; }\n</style>",
    );
    const rules = rulesOf(html);
    expect(rules).toContain("design-system/raw-color");
    expect(rules).toContain("design-system/one-voice");
  });

  test("rejects a font size below the legibility floor", () => {
    const html = clean().replace("</style>", ".tiny { font-size: 8px; }\n</style>");
    expect(rulesOf(html)).toContain("design-system/legibility-floor");
  });

  test("rejects an undefined token reference", () => {
    const html = document({ title: "T", body: '<p style="color: var(--missing)">x</p>' });
    const violations = designViolations(html);
    expect(violations.some((one) => one.rule === "design-system/undefined-token")).toBe(true);
    expect(violations.some((one) => one.message.includes("--missing"))).toBe(true);
  });

  test("rejects a document without the design-system marker or a second style block", () => {
    const noMarker = clean().replace(` data-design-system="${DESIGN_SYSTEM_ID}"`, "");
    expect(rulesOf(noMarker)).toContain("design-system/marker");

    const twoStyles = clean().replace("</head>", "<style>.x { color: var(--fg); }</style></head>");
    expect(rulesOf(twoStyles)).toContain("design-system/style-block");
  });

  test("rejects duplicate ids and an unlabeled control", () => {
    const duplicate = document({
      title: "T",
      body: '<p id="same">a</p><p id="same">b</p>',
    });
    expect(rulesOf(duplicate)).toContain("design-system/duplicate-id");

    const control = document({ title: "T", body: '<button type="button"></button>' });
    expect(rulesOf(control)).toContain("design-system/control-label");
  });

  test("does not treat data-id attributes or style text as duplicate ids", () => {
    const html = document({
      title: "T",
      body: '<div data-id="App"></div><div data-id="App"></div>',
    });
    expect(rulesOf(html)).not.toContain("design-system/duplicate-id");
  });
});
