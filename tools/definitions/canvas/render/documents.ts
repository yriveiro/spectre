import type { DiagramDocument, PageDocument, ReportDocument } from "../contract";
import { type CanvasPlan, canvasPlan, type Plan, type RawPlan, rawPlan } from "../document";
import { diagnostic, fail, type Outcome, problem, succeed } from "../problem";
import { hasDoctype } from "./html";
import { figure, headings, render as renderMarkdown } from "./markdown";
import { linkRfcsInText } from "./rfc";

/**
 * Plan builders for the three authored document kinds. Report and diagram
 * plans come out of the shared designed shell; page keeps its own authored HTML
 * under the freeform policy. No validation gate lives here.
 */

export const reportPlan = (doc: ReportDocument): Outcome<CanvasPlan> => {
  const rendered = renderMarkdown(doc.markdown);
  if (!rendered.ok)
    return fail(
      problem(
        diagnostic("canvas/markdown", rendered.problem, {
          repair: "fix the Markdown or Mermaid block the message names, then publish again",
        }),
      ),
    );

  const body = rendered.value.html;
  const warnings = rendered.value.warnings.map((message) => diagnostic("canvas/markdown", message));
  if (/^\s*<h1\b/i.test(body))
    warnings.push(
      diagnostic(
        "canvas/report-h1",
        "the report body starts with its own h1, so the page prints the title above another title",
      ),
    );

  return succeed(
    canvasPlan({
      title: doc.title,
      body,
      toc: headings(body),
      warnings,
    }),
  );
};

export const diagramPlan = (doc: DiagramDocument): Outcome<CanvasPlan> => {
  const built = figure(doc.mermaid, doc.caption);
  if (!built.ok) {
    const at = built.line === undefined ? "" : ` at line ${built.line} of the source`;
    return fail(
      problem(
        diagnostic("canvas/mermaid", `the diagram could not be rendered${at}: ${built.problem}`, {
          repair: "fix the Mermaid source named in the message, then publish again",
        }),
      ),
    );
  }

  const body = `<section class="summary summary-takeaway">
<h2 class="summary-label"><span class="kicker-mark" aria-hidden="true"></span>Takeaway</h2>
<p class="summary-text">${linkRfcsInText(doc.takeaway)}</p>
</section>
${built.value}`;
  return succeed(canvasPlan({ title: doc.title, body }));
};

export const pagePlan = (doc: PageDocument): Outcome<RawPlan> => {
  if (!hasDoctype(doc.html) && !/<html[\s>]/i.test(doc.html))
    return fail(
      problem(
        diagnostic(
          "canvas/empty",
          "the page must be one complete HTML document: add <!doctype html> or an <html> root",
          {
            repair:
              "publish one complete HTML document, or use a structured content kind instead of `page`",
          },
        ),
      ),
    );
  return succeed(rawPlan({ title: doc.title, html: doc.html }));
};

export type AuthoredDocument = ReportDocument | DiagramDocument | PageDocument;

/** One entry for report, diagram, and page; other kinds have their own producers. */
export const authoredPlan = (doc: AuthoredDocument): Outcome<Plan> => {
  switch (doc.kind) {
    case "report":
      return reportPlan(doc);
    case "diagram":
      return diagramPlan(doc);
    case "page":
      return pagePlan(doc);
    default: {
      const _exhaustive: never = doc;
      return _exhaustive;
    }
  }
};
