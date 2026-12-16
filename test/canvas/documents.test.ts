import { describe, expect, test } from "bun:test";
import {
  type DiagramDocument,
  normalizeContent,
  type PageDocument,
  type ReportDocument,
} from "../../tools/definitions/canvas/contract";
import { renderPlan } from "../../tools/definitions/canvas/document";
import { type Outcome, problemMessage } from "../../tools/definitions/canvas/problem";
import { diagramPlan, pagePlan, reportPlan } from "../../tools/definitions/canvas/render/documents";
import { verifyPlan } from "../../tools/definitions/canvas/verify";

const doc = <A>(content: unknown): A => {
  const normalized = normalizeContent(content as never);
  if (normalized._tag === "Failure") throw new Error(problemMessage(normalized.failure));
  return normalized.success as A;
};

const planOf = <A>(result: Outcome<A>): A => {
  if (result._tag === "Failure") throw new Error(problemMessage(result.failure));
  return result.success;
};

const failureText = (result: Outcome<unknown>): string => {
  if (result._tag === "Success") throw new Error("expected failure");
  return problemMessage(result.failure);
};

describe("reportPlan", () => {
  test("renders Markdown, Mermaid, RFC links, TOC, and highlighting through the canvas shell", () => {
    const report = doc<ReportDocument>({
      kind: "report",
      title: "Checkout latency",
      markdown:
        "## Finding\n\nThe tail moved after RFC 9113 retries.\n\n```ts\nconst x = 1\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n## Limits\n\nOne region.",
    });
    const plan = planOf(reportPlan(report));
    const html = renderPlan(plan);

    expect(html).toContain("<svg");
    expect(html).toContain('<figure class="diagram" data-pele-diagram');
    expect(html).toContain('<a href="#finding">Finding</a>');
    expect(html).toContain('<a href="#limits">Limits</a>');
    expect(html).toContain('href="https://www.rfc-editor.org/rfc/rfc9113.html"');
    expect(html).toContain('class="language-ts"');
    expect(html).toContain("code-copy");
    expect(html).not.toContain("cdn.");

    const checked = verifyPlan(plan, { "index.html": html });
    expect(checked._tag).toBe("Success");
    if (checked._tag === "Failure") throw new Error(problemMessage(checked.failure));
    expect(checked.success.warnings.map((one) => one.message)).toEqual([
      "outbound link stays a dependency: https://www.rfc-editor.org/rfc/rfc9113.html",
    ]);
  });

  test("warns when the body starts with its own h1 and about outbound links", () => {
    const report = doc<ReportDocument>({
      kind: "report",
      title: "T",
      markdown: "# Own title\n\n[site](https://example.test)",
    });
    const plan = planOf(reportPlan(report));
    expect(plan.warnings.some((one) => one.message.includes("h1"))).toBe(true);
    const checked = verifyPlan(plan, { "index.html": renderPlan(plan) });
    expect(checked._tag).toBe("Success");
    if (checked._tag === "Failure") return;
    expect(checked.success.warnings.map((one) => one.message)).toEqual([
      "the report body starts with its own h1, so the page prints the title above another title",
      "outbound link stays a dependency: https://example.test",
    ]);
  });

  test("refuses a Mermaid error with the block number and Pele's message", () => {
    const report = doc<ReportDocument>({
      kind: "report",
      title: "T",
      markdown: "```mermaid\nflowchart LR\n  A -->\n```",
    });
    const result = reportPlan(report);
    expect(result._tag).toBe("Failure");
    const message = failureText(result);
    expect(message).toContain("Mermaid block 1");
    expect(message).toContain("Parse error");
  });

  test("refuses a dead anchor instead of shipping one", () => {
    const report = doc<ReportDocument>({
      kind: "report",
      title: "T",
      markdown: "[x](#missing)",
    });
    const plan = planOf(reportPlan(report));
    const checked = verifyPlan(plan, { "index.html": renderPlan(plan) });
    expect(checked._tag).toBe("Failure");
    if (checked._tag === "Failure") {
      expect(checked.failure.diagnostics[0]?.code).toBe("canvas/dead-anchor");
      expect(problemMessage(checked.failure)).toContain("#missing");
    }
  });
});

describe("diagramPlan", () => {
  test("builds a figure page with the takeaway and caption", () => {
    const diagram = doc<DiagramDocument>({
      kind: "diagram",
      title: "Publish path",
      takeaway: "Nothing <reaches> the reader until publish returns an id.",
      mermaid: "flowchart LR\n  A[compose] --> B[publish]",
      caption: "Spectre's side of the path.",
    });
    const plan = planOf(diagramPlan(diagram));
    const html = renderPlan(plan);
    expect(html).toContain("<svg");
    expect(html).toContain("diagram-fullscreen");
    expect(html).toContain("Nothing &lt;reaches&gt; the reader until publish returns an id.");
    expect(html).toContain("<figcaption>Spectre&#x27;s side of the path.</figcaption>");
    expect(html).toContain('<section class="summary summary-takeaway">');
  });

  test("refuses a Mermaid error with Pele's message", () => {
    const diagram = doc<DiagramDocument>({
      kind: "diagram",
      title: "T",
      takeaway: "x",
      mermaid: "flowchart LR\n  A -->",
    });
    const result = diagramPlan(diagram);
    expect(result._tag).toBe("Failure");
    expect(failureText(result)).toContain("Parse error");
  });
});

describe("pagePlan", () => {
  test("accepts a complete document and renders it verbatim", () => {
    const source =
      '<!doctype html><html lang="en"><head><title>Custom</title></head><body><p>x</p></body></html>';
    const page = doc<PageDocument>({ kind: "page", title: "Custom", html: source });
    const plan = planOf(pagePlan(page));
    expect(renderPlan(plan)).toBe(source);
    const checked = verifyPlan(plan, { "index.html": source });
    expect(checked._tag).toBe("Success");
  });

  test("refuses a fragment that is not one complete document", () => {
    const page = doc<PageDocument>({ kind: "page", title: "T", html: "<p>hi</p>" });
    const result = pagePlan(page);
    expect(result._tag).toBe("Failure");
    expect(failureText(result)).toContain("one complete HTML document");
  });

  test("a freeform page warns about design drift and dead anchors but refuses unsafe links and missing assets", () => {
    const drifted =
      '<!doctype html><html><head><title>T</title><style>body { color: #123456; }</style></head><body><a href="#nope">x</a></body></html>';
    const driftedPage = doc<PageDocument>({ kind: "page", title: "T", html: drifted });
    const plan = planOf(pagePlan(driftedPage));
    const checked = verifyPlan(plan, { "index.html": drifted });
    expect(checked._tag).toBe("Success");
    if (checked._tag === "Success") {
      expect(
        checked.success.receipt.warnings.some((one) =>
          one.message.includes("design-system/raw-color"),
        ),
      ).toBe(true);
      expect(checked.success.receipt.warnings.some((one) => one.message.includes("#nope"))).toBe(
        true,
      );
    }

    const unsafeHtml =
      '<!doctype html><html><head><title>T</title></head><body><a href="javascript:alert(1)">x</a></body></html>';
    const unsafePage = doc<PageDocument>({ kind: "page", title: "T", html: unsafeHtml });
    const unsafePlan = planOf(pagePlan(unsafePage));
    const unsafe = verifyPlan(unsafePlan, { "index.html": unsafeHtml });
    expect(unsafe._tag).toBe("Failure");
    if (unsafe._tag === "Failure") {
      expect(unsafe.failure.diagnostics[0]?.code).toBe("canvas/unsafe-link");
      expect(problemMessage(unsafe.failure)).toContain("javascript:alert(1)");
    }

    const missingHtml =
      '<!doctype html><html><head><title>T</title></head><body><img src="logo.png"></body></html>';
    const missingPage = doc<PageDocument>({ kind: "page", title: "T", html: missingHtml });
    const missingPlan = planOf(pagePlan(missingPage));
    const missing = verifyPlan(missingPlan, { "index.html": missingHtml });
    expect(missing._tag).toBe("Failure");
    if (missing._tag === "Failure") {
      expect(missing.failure.diagnostics[0]?.code).toBe("canvas/asset-missing");
      expect(problemMessage(missing.failure)).toContain("logo.png");
    }
  });
});
