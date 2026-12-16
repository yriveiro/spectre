import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import {
  Content,
  type LayoutDocument,
  normalizeContent,
  PatchPlan,
} from "../../tools/definitions/canvas/contract";
import { renderPlan } from "../../tools/definitions/canvas/document";
import {
  applyPatch,
  decodeCanvasState,
  encodeCanvasState,
} from "../../tools/definitions/canvas/patch";
import { problemMessage } from "../../tools/definitions/canvas/problem";
import { designViolations, kitRules } from "../../tools/definitions/canvas/render/design";
import { layoutPlan } from "../../tools/definitions/canvas/render/layout";
import { verifyPlan } from "../../tools/definitions/canvas/verify";

const normalized = (payload: unknown): LayoutDocument => {
  const result = normalizeContent(payload as never);
  if (result._tag === "Failure") throw new Error(problemMessage(result.failure));
  if (result.success.kind !== "layout") throw new Error("expected layout");
  return result.success;
};

const failureMessage = (payload: unknown): string => {
  const result = normalizeContent(payload as never);
  if (result._tag === "Success") throw new Error("expected refusal");
  return result.failure.diagnostics[0]?.message ?? "";
};

const render = (doc: LayoutDocument): string => {
  const planned = layoutPlan(doc);
  if (planned._tag === "Failure") throw new Error(problemMessage(planned.failure));
  const html = renderPlan(planned.success);
  const checked = verifyPlan(planned.success, { "index.html": html });
  if (checked._tag === "Failure") throw new Error(problemMessage(checked.failure));
  expect(designViolations(html)).toEqual([]);
  return html;
};

const comparison = {
  kind: "layout",
  layout: "comparison",
  title: "Choose the event transport",
  lead: "Use the existing queue; a second broker adds no capability.",
  meta: [
    { label: "Decision", value: "Keep the queue" },
    { label: "Owner", value: "Platform" },
  ],
  blocks: [
    {
      kind: "options",
      heading: "Options",
      items: [
        {
          name: "Existing queue",
          badge: "Recommended",
          summary: "No migration.",
          effort: 2,
          pros: ["One path"],
          cons: ["No fan-out"],
          source: "RFC 9113",
          bestFor: "Ship this week",
        },
        {
          name: "Second broker",
          badge: "Deferred",
          summary: "New operation.",
          pros: ["Fan-out"],
          cons: ["New failure domain"],
        },
      ],
    },
    {
      kind: "matrix",
      heading: "Scorecard",
      options: ["Queue", "Broker"],
      rows: [
        {
          criterion: "Operational cost",
          cells: [
            { kind: "effort", level: 1, note: "existing runbook" },
            { kind: "effort", level: 4 },
          ],
        },
        {
          criterion: "Capability",
          cells: [
            { kind: "fact", text: "Request/reply" },
            { kind: "fact", text: "Fan-out" },
          ],
        },
      ],
    },
    {
      kind: "table",
      heading: "Summary",
      columns: ["Criterion", "Queue", "Broker"],
      rows: [["Cost", "Low", "High"]],
    },
    {
      kind: "checks",
      heading: "Guardrails",
      items: [{ text: "Keep the adapter", detail: "No producer changes." }],
    },
    {
      kind: "timeline",
      heading: "Rollout",
      items: [{ title: "Drain", text: "Wait for the backlog to clear." }],
    },
    {
      kind: "sources",
      heading: "Sources",
      items: [
        {
          label: "src/queue.ts",
          path: "src/queue.ts",
          commit: "abc1234",
          href: "https://example.test/commit/abc1234",
        },
        { label: "ADR", href: "https://example.test/adr" },
      ],
    },
  ],
};

const explainer = {
  kind: "layout",
  layout: "explainer",
  title: "Why latency moved",
  lead: "Retries doubled the tail.",
  blocks: [
    { kind: "scope", text: "The checkout write path." },
    {
      kind: "timeline",
      heading: "Causes",
      items: [{ title: "Retry loop", text: "Every timeout retried once." }],
    },
    {
      kind: "metrics",
      items: [
        { label: "P99", value: "41 ms", delta: "+12 ms" },
        { label: "Errors", value: "0.4%" },
      ],
    },
    {
      kind: "chart",
      heading: "Before and after",
      unit: "ms",
      items: [{ label: "Write", before: 20, after: 41 }],
    },
    {
      kind: "diff",
      path: "src/retry.ts",
      lines: [
        { kind: "add", text: "retryOnce();" },
        { kind: "context", text: "return write();" },
      ],
    },
    { kind: "panel", heading: "Next step", markdown: "Monitor the tail.", tone: "action" },
  ],
};

const prStory = {
  kind: "layout",
  layout: "pr-story",
  title: "Add retry-once writes",
  lead: "Writes retry once and record the second attempt.",
  blocks: [
    {
      kind: "steps",
      heading: "Story",
      items: [
        {
          title: "Retry once",
          text: "The write path retries a timeout.",
          evidence: {
            kind: "diff",
            file: "src/retry.ts",
            status: "modified",
            lines: [
              { kind: "add", text: "retryOnce();" },
              { kind: "context", text: "return write();" },
            ],
          },
        },
        {
          title: "Trace",
          text: "The second attempt lands inside the window.",
          evidence: {
            kind: "trace",
            file: "trace",
            status: "pass",
            rows: [{ label: "write", ms: "12 ms", kind: "root" }],
          },
        },
        {
          title: "Tests",
          text: "The retry is covered.",
          evidence: {
            kind: "tests",
            file: "test/retry.test.ts",
            status: "new",
            lines: [{ text: "retries once", pass: true }],
          },
        },
        {
          title: "Code",
          text: "The helper stays small.",
          evidence: {
            kind: "code",
            file: "src/retry.ts",
            status: "modified",
            code: "export const retryOnce = () => true;",
            language: "ts",
          },
        },
      ],
    },
    {
      kind: "check-facts",
      heading: "Verification",
      items: [
        {
          text: "Unit tests pass",
          command: "bun test test/canvas/layout.test.ts",
          result: "Pass",
          source: "local run",
        },
      ],
    },
    {
      kind: "annotations",
      heading: "Reviewer notes",
      files: [
        {
          path: "src/retry.ts",
          status: "modified",
          lines: [{ kind: "add", text: "retryOnce();", note: { label: "Q", text: "Why once?" } }],
        },
      ],
    },
    {
      kind: "sources",
      heading: "Sources",
      items: [{ label: "src/retry.ts", path: "src/retry.ts" }],
    },
  ],
};

const plan = {
  kind: "layout",
  layout: "plan",
  title: "Ship retry-once",
  lead: "Land the guard behind a flag.",
  meta: [{ label: "Owner", value: "Platform" }],
  blocks: [
    {
      kind: "gantt",
      heading: "Roadmap",
      weeks: 5,
      rows: [
        { label: "Build", start: 1, end: 2, tone: "measure" },
        { label: "Rollout", start: 3, end: 4, tone: "good" },
      ],
      gates: [{ week: 2, label: "Gate 1" }],
      note: "A gate blocks the next phase.",
    },
    {
      kind: "phases",
      heading: "Phases",
      items: [
        {
          name: "Build",
          window: "W1-W2",
          goal: "Add the retry helper.",
          deliverables: ["Helper", "Tests"],
          exit: "Green suite.",
        },
      ],
    },
    {
      kind: "measure-table",
      heading: "Success metrics",
      rows: [{ signal: "P99", rule: "Under 50 ms", target: "p99-ms" }],
    },
    { kind: "checks", heading: "Guardrails", items: [{ text: "No double retry" }] },
    {
      kind: "gate",
      badge: "Gate 2",
      when: "Week 4",
      date: "Dec 20",
      time: "10:00",
      title: "Rollout review",
      description: "Compare the tail.",
      thresholds: ["P99 < 50 ms", "Errors < 1%"],
      owner: "Platform",
    },
    {
      kind: "sources",
      heading: "Sources",
      items: [{ label: "src/retry.ts", path: "src/retry.ts" }],
    },
  ],
};

const dashboard = {
  kind: "layout",
  layout: "dashboard",
  title: "Cache health",
  lead: "Healthy in two regions; one queue drains slowly.",
  blocks: [
    {
      kind: "kpis",
      items: [
        { label: "Hit rate", value: "94.2%", delta: "+1.8 pts", tone: "good", spark: [1, 2, 3, 4] },
        { label: "P99", value: "41 ms", tone: "neutral" },
      ],
    },
    {
      kind: "line-chart",
      heading: "Requests over time",
      unit: "req/s",
      items: [
        { label: "W1", value: 820 },
        { label: "W2", value: 910 },
      ],
      target: 900,
      marker: "Deploy",
    },
    {
      kind: "health",
      heading: "Services",
      items: [{ name: "api", metric: "99.4%", state: "good", label: "Healthy" }],
    },
    {
      kind: "dash-table",
      heading: "Endpoints",
      rows: [
        {
          endpoint: "/write",
          req: "820/s",
          p99: "41 ms",
          err: "0.1%",
          trend: "+2%",
          trendTone: "good",
        },
      ],
    },
    {
      kind: "recent",
      heading: "Recent changes",
      items: [
        {
          time: "09:10",
          title: "Deploy",
          text: "Retry guard enabled.",
          pr: "PR #14",
          href: "https://example.test/pr/14",
        },
      ],
    },
    {
      kind: "capacity",
      heading: "Capacity",
      items: [{ label: "Queue", value: "72%", percent: 72, meter: "queue" }],
      note: "Queue drains at one job per second.",
    },
    {
      kind: "alerts",
      heading: "Alerts",
      items: [{ title: "Queue depth", meta: "Watch — 72%", state: "watch" }],
    },
    {
      kind: "sources",
      heading: "Sources",
      items: [{ label: "src/cache.ts", path: "src/cache.ts" }],
    },
  ],
};

const runbook = {
  kind: "layout",
  layout: "runbook",
  title: "Recover the cache",
  lead: "Drain the queue before restarting the API.",
  meta: [{ label: "Owner", value: "Platform" }],
  blocks: [
    {
      kind: "triggers",
      heading: "Triggers",
      items: ["Queue depth above 90% for five minutes"],
      note: "Run this before paging the on-call lead.",
    },
    {
      kind: "facts",
      heading: "At a glance",
      items: [
        { label: "Service", value: "cache-api" },
        { label: "Flag", value: "--drain-queue" },
      ],
    },
    {
      kind: "rollback",
      heading: "Rollback procedure",
      items: [
        {
          title: "Drain",
          text: "Stop accepting new jobs.",
          warning: "Do not restart the worker yet.",
          command: { label: "Drain queue", code: "bun run cache:drain --flag --drain-queue" },
          verify: "queue depth reaches zero.",
        },
      ],
    },
    {
      kind: "verify-table",
      heading: "Verify recovery",
      rows: [{ signal: "P99", target: "< 50 ms", window: "5 min" }],
    },
    {
      kind: "escalation",
      heading: "Escalate",
      items: [{ time: "5 min", target: "On-call lead", text: "No progress · page lead" }],
    },
    {
      kind: "sources",
      heading: "Sources",
      items: [{ label: "src/cache.ts", path: "src/cache.ts" }],
    },
    {
      kind: "tickets",
      heading: "Follow-ups",
      items: [{ id: "RUN-1", title: "Add a drain alert", text: "Alert at 80%.", state: "Open" }],
    },
  ],
};

const map = {
  kind: "layout",
  layout: "map",
  title: "Request path",
  lead: "One queue sits between the edge and the worker.",
  blocks: [
    {
      kind: "map",
      phases: [
        { label: "Request", tone: "ui" },
        { label: "Work", tone: "tool" },
      ],
      blocks: [
        {
          label: "Edge",
          tone: "ui",
          nodes: [{ title: "Browser", subtitle: "fetch", icon: "▢", tone: "ui" }],
        },
        {
          label: "Policy",
          tone: "policy",
          dashed: true,
          subblocks: [
            {
              label: "Worker",
              nodes: [{ title: "Queue", subtitle: "drain", icon: "▤", tone: "tool" }],
            },
          ],
        },
      ],
      edges: [{ from: "Browser", to: "Queue", label: "POST /write", tone: "ui" }],
      legend: [
        { label: "User interface", tone: "ui" },
        { label: "Tool action", tone: "tool" },
      ],
    },
  ],
};

const fixtures: ReadonlyArray<[string, unknown, string, string]> = [
  ["comparison", comparison, "spectre-comparison", ".spectre-comparison {"],
  ["explainer", explainer, "spectre-explainer", ".spectre-explainer {"],
  ["pr-story", prStory, "spectre-pr-story", ".spectre-pr-story {"],
  ["plan", plan, "spectre-plan", ".spectre-plan {"],
  ["dashboard", dashboard, "spectre-dashboard", ".spectre-dashboard {"],
  ["runbook", runbook, "spectre-runbook", ".spectre-runbook {"],
  ["map", map, "spectre-map", ".spectre-map {"],
];

describe("typed layouts", () => {
  for (const [label, payload, wrapper, kitRule] of fixtures) {
    test(`${label} renders through its kit and passes the design gate`, () => {
      const doc = normalized(payload);
      const planned = layoutPlan(doc);
      expect(planned._tag).toBe("Success");
      if (planned._tag === "Failure") return;
      expect(planned.success.styles).toContain(kitRules(doc.layout));
      const html = render(doc);
      expect(html).toContain(`class="${wrapper}"`);
      expect(html).toContain(kitRule);
      expect(html).toContain("answer-lead");
    });
  }

  test("renders every comparison block's classes and escapes text", () => {
    const html = render(normalized(comparison));
    expect(html).toContain('class="options"');
    expect(html).toContain("option-card");
    expect(html).toContain("level-bars");
    expect(html).toContain("table");
    expect(html).toContain('class="matrix"');
    expect(html).toContain("option-footer");
    expect(html).toContain("checks");
    expect(html).toContain("numbered-list");
    expect(html).toContain("https://www.rfc-editor.org/rfc/rfc9113.html");
  });

  test("renders layout-specific blocks across the other six kits", () => {
    const explainerHtml = render(normalized(explainer));
    expect(explainerHtml).toContain('class="scope"');
    expect(explainerHtml).toContain('class="chart"');
    expect(explainerHtml).toContain("diff-line add");
    expect(explainerHtml).toContain("chart-key");

    const prHtml = render(normalized(prStory));
    expect(prHtml).toContain("story-list");
    expect(prHtml).toContain("story-evidence");
    expect(prHtml).toContain("snippet-head");
    expect(prHtml).toContain("trace-row");
    expect(prHtml).toContain("test-lines");
    expect(prHtml).toContain("check-facts");
    expect(prHtml).toContain("cmd-code");
    expect(prHtml).toContain("annot-sources");
    expect(prHtml).toContain("annot-note");

    const planHtml = render(normalized(plan));
    expect(planHtml).toContain("gantt-bar");
    expect(planHtml).toContain("gantt-gate");
    expect(planHtml).toContain("phase-grid");
    expect(planHtml).toContain("phase-card");
    expect(planHtml).toContain("measure-table");
    expect(planHtml).toContain("gate-ticket");
    expect(planHtml).toContain("gate-chips");

    const dashboardHtml = render(normalized(dashboard));
    expect(dashboardHtml).toContain("kpi-grid");
    expect(dashboardHtml).toContain("spark");
    expect(dashboardHtml).toContain("chart-frame");
    expect(dashboardHtml).toContain("status-list");
    expect(dashboardHtml).toContain("dash-table");
    expect(dashboardHtml).toContain("recent-rail");
    expect(dashboardHtml).toContain("meter-fill meter-queue");
    expect(dashboardHtml).toContain("alert-list");

    const runbookHtml = render(normalized(runbook));
    expect(runbookHtml).toContain("trigger-list");
    expect(runbookHtml).toContain("glance-facts");
    expect(runbookHtml).toContain("run-list");
    expect(runbookHtml).toContain("run-verify");
    expect(runbookHtml).toContain("verify-table");
    expect(runbookHtml).toContain("esc-ladder");
    expect(runbookHtml).toContain("follow-tickets");
    expect(runbookHtml).toContain("cache:drain --flag --drain-queue");

    const mapHtml = render(normalized(map));
    expect(mapHtml).toContain("map-phases");
    expect(mapHtml).toContain("map-block");
    expect(mapHtml).toContain("map-node");
    expect(mapHtml).toContain("map-subblock");
    expect(mapHtml).toContain("map-edge");
    expect(mapHtml).toContain("map-legend");
  });
});

describe("layout schema and normalization invariants", () => {
  test("each layout rejects another layout's block", () => {
    const gantt = plan.blocks[0];
    expect(
      Schema.decodeUnknownOption(Content)({
        kind: "layout",
        layout: "dashboard",
        title: "Bad",
        blocks: [gantt],
      })._tag,
    ).toBe("None");
    const mapBlock = map.blocks[0];
    expect(
      Schema.decodeUnknownOption(Content)({
        kind: "layout",
        layout: "comparison",
        title: "Bad",
        blocks: [mapBlock],
      })._tag,
    ).toBe("None");
  });

  test("normalization keeps titles, leads, meta, and blocks non-empty and specific", () => {
    expect(failureMessage({ ...comparison, title: " " })).toBe(
      "the layout title must not be empty",
    );
    expect(failureMessage({ ...comparison, lead: "  " })).toBe("the layout lead must not be empty");
    expect(failureMessage({ ...comparison, meta: [] })).toBe(
      "the layout meta must contain at least one item",
    );
    expect(failureMessage({ ...comparison, blocks: [] })).toBe(
      "the layout must contain at least one block",
    );
    expect(
      failureMessage({
        ...comparison,
        blocks: [{ kind: "options", heading: "Options", items: [] }],
      }),
    ).toBe('layout options block "Options" has no options');
    expect(
      failureMessage({
        ...comparison,
        blocks: [
          {
            kind: "matrix",
            heading: "Scorecard",
            options: ["A", "B"],
            rows: [{ criterion: "Cost", cells: [{ kind: "fact", text: "one" }] }],
          },
        ],
      }),
    ).toBe('layout matrix block "Scorecard" row 1 has 1 cells; the matrix has 2 options');
    expect(
      failureMessage({
        ...plan,
        blocks: [
          {
            kind: "gantt",
            weeks: 4,
            rows: [{ label: "Build", start: 1, end: 5 }],
          },
        ],
      }),
    ).toBe('gantt row "Build" must span weeks within 1..4');
    expect(
      failureMessage({
        ...dashboard,
        blocks: [
          {
            kind: "capacity",
            heading: "Capacity",
            items: [{ label: "Queue", value: "90%", percent: 120, meter: "queue" }],
          },
        ],
      }),
    ).toBe('capacity meter "Queue" percent must be an integer from 0 to 100');
    expect(
      failureMessage({
        ...map,
        blocks: [{ kind: "map", blocks: [{ label: "Empty", nodes: [] }] }],
      }),
    ).toBe('map block "Empty" has no nodes or subblocks');
  });

  test("a layout is stored, state round-trips it, and only set-title patches are representable", () => {
    const doc = normalized(comparison);
    expect(doc.layout).toBe("comparison");
    const state = encodeCanvasState(doc);
    expect(JSON.parse(state)).toMatchObject({ version: 1, document: { kind: "layout" } });
    const decoded = decodeCanvasState({ ".spectre-canvas.json": state });
    expect(decoded._tag).toBe("Success");
    if (decoded._tag === "Failure") throw new Error(problemMessage(decoded.failure));
    expect(decoded.success.kind).toBe("layout");

    const patched = applyPatch(doc, {
      kind: "layout",
      ops: [{ op: "set-title", title: "Renamed layout" }],
    });
    expect(patched._tag).toBe("Success");
    if (patched._tag === "Failure") throw new Error(problemMessage(patched.failure));
    expect(patched.success.kind).toBe("layout");
    if (patched.success.kind === "layout")
      expect(String(patched.success.title)).toBe("Renamed layout");

    expect(
      Schema.decodeUnknownOption(PatchPlan)({
        kind: "layout",
        ops: [{ op: "set-summary", summary: "nope" }],
      })._tag,
    ).toBe("None");
  });
});
