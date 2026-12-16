import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { attachAssets, type D3Resolver } from "../../tools/definitions/canvas/assets";
import { normalizeContent, type PageContent } from "../../tools/definitions/canvas/contract";
import { renderPlan } from "../../tools/definitions/canvas/document";
import { problemMessage } from "../../tools/definitions/canvas/problem";
import { pagePlan } from "../../tools/definitions/canvas/render/documents";
import { verifyPlan } from "../../tools/definitions/canvas/verify";
import type { ComposedPlan } from "./helpers";

const fakeD3 =
  (version = "7.9.2", content = "/* d3 */"): D3Resolver =>
  () =>
    Effect.succeed({ ok: true as const, value: { version, content } });

const complete = (head: string, body: string): string =>
  `<!doctype html><html lang="en"><head><title>Test page</title>${head}</head><body>${body}</body></html>`;

const page = async (content: PageContent, d3: D3Resolver): Promise<ComposedPlan> => {
  const normalized = normalizeContent(content);
  if (normalized._tag === "Failure")
    return { ok: false, problem: problemMessage(normalized.failure) };
  if (normalized.success.kind !== "page") throw new Error("expected page");
  const planned = pagePlan(normalized.success);
  if (planned._tag === "Failure") return { ok: false, problem: problemMessage(planned.failure) };
  const html = renderPlan(planned.success);
  const attached = await Effect.runPromise(
    attachAssets(planned.success, { "index.html": html }, d3),
  );
  if (attached._tag === "Failure") return { ok: false, problem: problemMessage(attached.failure) };
  const checked = verifyPlan(planned.success, attached.success.files, {
    notices: attached.success.notices,
    attached: attached.success.attached,
  });
  if (checked._tag === "Failure") return { ok: false, problem: problemMessage(checked.failure) };
  return {
    ok: true,
    title: String(normalized.success.title),
    files: checked.success.files,
    warnings: checked.success.warnings.map((one) => one.message),
  };
};

const must = (result: ComposedPlan): Extract<ComposedPlan, { ok: true }> => {
  if (!result.ok) throw new Error(result.problem);
  return result;
};

describe("page asset pipeline", () => {
  test("publishes a complete document verbatim", async () => {
    const source = complete("", "<h1>Tool</h1>");
    const composed = must(await page({ kind: "page", title: "Tool", html: source }, fakeD3()));
    expect(composed.title).toBe("Tool");
    expect(composed.files["index.html"]).toBe(source);
    expect(composed.warnings).toEqual([]);
  });

  test("refuses a fragment that is not one complete document", async () => {
    const result = await page({ kind: "page", title: "T", html: "<p>hi</p>" }, fakeD3());
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.problem).toContain("one complete HTML document");
  });

  test("attaches the d3 bundle and records its version when the page asks for it", async () => {
    const source = complete("", '<script src="vendor/d3.min.js"></script><div id="chart"></div>');
    const result = await page({ kind: "page", title: "Chart", html: source }, fakeD3());
    const composed = must(result);
    expect(composed.files["vendor/d3.min.js"]).toBe("/* d3 */");
    expect(composed.files["index.html"]).toContain('<meta name="d3-version" content="7.9.2">');
    expect(composed.warnings).toContain("attached the installed d3 7.9.2 at vendor/d3.min.js");
  });

  test("does not call the resolver when the page names no d3", async () => {
    const resolver: D3Resolver = () => Effect.die(new Error("the resolver must not run"));
    const result = await page(
      { kind: "page", title: "T", html: complete("", "<p>x</p>") },
      resolver,
    );
    expect(result.ok).toBe(true);
  });

  test("refuses with the resolver's problem when d3 cannot be read", async () => {
    const source = complete("", '<script src="vendor/d3.min.js"></script>');
    const result = await page({ kind: "page", title: "T", html: source }, () =>
      Effect.succeed({ ok: false as const, problem: "d3 is not installed" }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.problem).toBe("d3 is not installed");
  });

  test("warns about a CDN script because the reader can see the dependency", async () => {
    const source = complete('<script src="https://cdn.test/d3.js"></script>', "<p>x</p>");
    const composed = must(await page({ kind: "page", title: "T", html: source }, fakeD3()));
    expect(composed.warnings).toContain(
      "external load stays a dependency of the page: https://cdn.test/d3.js",
    );
  });

  test("refuses a relative load the artifact does not hold", async () => {
    const source = complete("", '<img src="logo.png">');
    const result = await page({ kind: "page", title: "T", html: source }, fakeD3());
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.problem).toContain("logo.png");
  });

  test("warns when the document has no title", async () => {
    const source = "<!doctype html><html><head></head><body></body></html>";
    const composed = must(await page({ kind: "page", title: "T", html: source }, fakeD3()));
    expect(composed.warnings.some((one) => one.includes("<title>"))).toBe(true);
  });

  test("warns about a missing doctype but still publishes", async () => {
    const source = "<html><head><title>X</title></head><body></body></html>";
    const composed = must(await page({ kind: "page", title: "T", html: source }, fakeD3()));
    expect(composed.warnings.some((one) => one.includes("quirks mode"))).toBe(true);
  });

  test("warns about a dead in-page anchor", async () => {
    const source = complete("", '<a href="#nope">x</a>');
    const composed = must(await page({ kind: "page", title: "T", html: source }, fakeD3()));
    expect(composed.warnings).toContain("in-page anchor has no target: #nope");
  });

  test("refuses an unsafe link", async () => {
    const source = complete("", '<a href="javascript:alert(1)">x</a>');
    const result = await page({ kind: "page", title: "T", html: source }, fakeD3());
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.problem).toContain("javascript:alert(1)");
  });

  test("warns about raw colors in a freeform page without refusing it", async () => {
    const source = complete("<style>body { color: #123456; }</style>", "<p>x</p>");
    const composed = must(await page({ kind: "page", title: "T", html: source }, fakeD3()));
    expect(composed.warnings.some((one) => one.includes("design-system/raw-color"))).toBe(true);
  });
});

describe("page kit attachment", () => {
  const kitCases: ReadonlyArray<{
    readonly path: string;
    readonly label: string;
    readonly contains: ReadonlyArray<string>;
  }> = [
    {
      path: "vendor/spectre-map.css",
      label: "workflow map",
      contains: [".spectre-map {", "--map-block-gap: 40px;", "--map-chip-pad-inline: 9px;"],
    },
    {
      path: "vendor/spectre-explainer.css",
      label: "explainer",
      contains: [".spectre-explainer {", ".numbered-step", ".panel-info::after"],
    },
    {
      path: "vendor/spectre-comparison.css",
      label: "comparison",
      contains: [".spectre-comparison {", "table.matrix", ".option-footer"],
    },
    {
      path: "vendor/spectre-pr-story.css",
      label: "PR story",
      contains: [".spectre-pr-story {", ".story-step", ".annot-note", ".trace-bar"],
    },
    {
      path: "vendor/spectre-plan.css",
      label: "plan",
      contains: [".spectre-plan {", ".gantt-bar", ".measure-table", ".gate-ticket", ".phase-card"],
    },
    {
      path: "vendor/spectre-dashboard.css",
      label: "dashboard",
      contains: [".spectre-dashboard {", ".kpi-grid", ".chart-line", ".recent-rail", ".dash-table"],
    },
    {
      path: "vendor/spectre-runbook.css",
      label: "runbook",
      contains: [
        ".spectre-runbook {",
        ".cmd-block",
        ".run-step",
        ".verify-table",
        ".esc-ladder",
        ".follow-tickets",
      ],
    },
  ];

  for (const one of kitCases) {
    test(`attaches the ${one.label} kit when the page links its stylesheet`, async () => {
      const source = complete(
        `<link rel="stylesheet" href="${one.path}">`,
        '<div class="kit"></div>',
      );
      const composed = must(await page({ kind: "page", title: "Kit", html: source }, fakeD3()));
      const kit = composed.files[one.path] ?? "";
      for (const piece of one.contains) expect(kit).toContain(piece);
      expect(composed.warnings).toContain(`attached the Spectre ${one.label} kit at ${one.path}`);
    });
  }
});
