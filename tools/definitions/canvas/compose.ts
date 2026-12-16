import { Effect } from "effect";
import {
  deadAnchors,
  externalLoads,
  hasDoctype,
  outboundLinks,
  titleOf,
  unsafeLinks,
} from "./check";
import { COMPARISON_KIT_CSS, COMPARISON_KIT_PATH } from "./comparison-kit";
import type { Composed, DiagramContent, PageContent, ReportContent } from "./content";
import type { D3Resolver } from "./d3";
import { DASHBOARD_KIT_CSS, DASHBOARD_KIT_PATH } from "./dashboard-kit";
import { designAdvisories, designProblem } from "./design";
import { EXPLAINER_KIT_CSS, EXPLAINER_KIT_PATH } from "./explainer-kit";
import { MAP_KIT_CSS, MAP_KIT_PATH } from "./map-kit";
import { figure, headings, render as renderMarkdown } from "./markdown";
import { PLAN_KIT_CSS, PLAN_KIT_PATH } from "./plan-kit";
import { PR_STORY_KIT_CSS, PR_STORY_KIT_PATH } from "./pr-story-kit";
import { linkRfcsInText } from "./rfc";
import { RUNBOOK_KIT_CSS, RUNBOOK_KIT_PATH } from "./runbook-kit";
import { document as pageDocument } from "./shell";

type Guarded =
  | { readonly ok: true; readonly warnings: ReadonlyArray<string> }
  | { readonly ok: false; readonly problem: string };

export const generated = (html: string, files: Readonly<Record<string, string>>): Guarded => {
  const external = externalLoads(html, files);
  if (external.length > 0)
    return {
      ok: false as const,
      problem: `the generated page loads an external asset: ${external.map((one) => one.target).join(", ")}`,
    };
  const unsafe = unsafeLinks(html);
  if (unsafe.length > 0)
    return {
      ok: false as const,
      problem: `the generated page has an unsafe link: ${unsafe.join(", ")}`,
    };
  const dead = deadAnchors(html);
  if (dead.length > 0)
    return {
      ok: false as const,
      problem: `the generated page has a dead in-page anchor: ${dead.map((one) => `#${one}`).join(", ")}`,
    };
  return {
    ok: true as const,
    warnings: outboundLinks(html).map((link) => `outbound link stays a dependency: ${link}`),
  };
};

export const generatedDocument = (
  html: string,
  files: Readonly<Record<string, string>>,
): Guarded => {
  const problem = designProblem(html);
  if (problem !== undefined) return { ok: false as const, problem };
  return generated(html, files);
};

export const report = (content: ReportContent): Composed => {
  const rendered = renderMarkdown(content.markdown);
  if (!rendered.ok) return rendered;

  const body = rendered.value.html;
  const warnings: Array<string> = [...rendered.value.warnings];
  if (/^\s*<h1\b/i.test(body))
    warnings.push(
      "the report body starts with its own h1, so the page prints the title above another title",
    );

  const html = pageDocument({ title: content.title, body, toc: headings(body) });
  const files: Readonly<Record<string, string>> = { "index.html": html };
  const guarded = generatedDocument(html, files);
  if (!guarded.ok) return guarded;

  return {
    ok: true as const,
    title: content.title,
    files,
    warnings: [...warnings, ...guarded.warnings],
  };
};

export const diagram = (content: DiagramContent): Composed => {
  const built = figure(content.mermaid, content.caption);
  if (!built.ok) {
    const at = built.line === undefined ? "" : ` at line ${built.line} of the source`;
    return {
      ok: false as const,
      problem: `the diagram could not be rendered${at}: ${built.problem}`,
    };
  }

  const body = `<section class="summary summary-takeaway">
<h2 class="summary-label"><span class="kicker-mark" aria-hidden="true"></span>Takeaway</h2>
<p class="summary-text">${linkRfcsInText(content.takeaway)}</p>
</section>
${built.value}`;
  const html = pageDocument({ title: content.title, body });
  const files: Readonly<Record<string, string>> = { "index.html": html };
  const guarded = generatedDocument(html, files);
  if (!guarded.ok) return guarded;

  return { ok: true as const, title: content.title, files, warnings: guarded.warnings };
};

const ASSET_REF =
  /<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;

const referencesAsset = (html: string, target: string): boolean => {
  for (const match of html.matchAll(ASSET_REF)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? "")
      .trim()
      .replace(/^\.\//, "")
      .split(/[?#]/)[0];
    if (value === target) return true;
  }
  return false;
};

const withD3Version = (html: string, version: string): string =>
  html.replace(
    /<head(\s[^>]*)?>/i,
    (head) => `${head}\n<meta name="d3-version" content="${Bun.escapeHTML(version)}">`,
  );

export const page = Effect.fn("spectre.canvas.compose.page")(function* (
  content: PageContent,
  d3: D3Resolver,
) {
  if (content.html.trim() === "")
    return {
      ok: false as const,
      problem: "the page is empty; it must be one complete HTML document",
    };
  if (!hasDoctype(content.html) && !/<html[\s>]/i.test(content.html))
    return {
      ok: false as const,
      problem: "the page must be one complete HTML document: add <!doctype html> or an <html> root",
    };

  const warnings: Array<string> = [];
  if (!hasDoctype(content.html))
    warnings.push("the page has no <!doctype>, so the browser may render it in quirks mode");
  if (titleOf(content.html) === undefined)
    warnings.push(
      "the page has no <title>; the artifact title is separate, but the document itself has no title",
    );
  warnings.push(...designAdvisories(content.html));

  const unsafe = unsafeLinks(content.html);
  if (unsafe.length > 0)
    return { ok: false as const, problem: `the page has an unsafe link: ${unsafe.join(", ")}` };

  let html = content.html;
  const files: Record<string, string> = { "index.html": html };

  if (referencesAsset(html, "vendor/d3.min.js")) {
    const resolved = yield* d3();
    if (!resolved.ok) return { ok: false as const, problem: resolved.problem };
    files["vendor/d3.min.js"] = resolved.value.content;
    html = withD3Version(html, resolved.value.version);
    files["index.html"] = html;
    warnings.push(`attached the installed d3 ${resolved.value.version} at vendor/d3.min.js`);
  }
  if (referencesAsset(html, MAP_KIT_PATH)) {
    files[MAP_KIT_PATH] = MAP_KIT_CSS;
    warnings.push(`attached the Spectre workflow map kit at ${MAP_KIT_PATH}`);
  }
  if (referencesAsset(html, EXPLAINER_KIT_PATH)) {
    files[EXPLAINER_KIT_PATH] = EXPLAINER_KIT_CSS;
    warnings.push(`attached the Spectre explainer kit at ${EXPLAINER_KIT_PATH}`);
  }
  if (referencesAsset(html, COMPARISON_KIT_PATH)) {
    files[COMPARISON_KIT_PATH] = COMPARISON_KIT_CSS;
    warnings.push(`attached the Spectre comparison kit at ${COMPARISON_KIT_PATH}`);
  }
  if (referencesAsset(html, PR_STORY_KIT_PATH)) {
    files[PR_STORY_KIT_PATH] = PR_STORY_KIT_CSS;
    warnings.push(`attached the Spectre PR story kit at ${PR_STORY_KIT_PATH}`);
  }
  if (referencesAsset(html, PLAN_KIT_PATH)) {
    files[PLAN_KIT_PATH] = PLAN_KIT_CSS;
    warnings.push(`attached the Spectre plan kit at ${PLAN_KIT_PATH}`);
  }
  if (referencesAsset(html, DASHBOARD_KIT_PATH)) {
    files[DASHBOARD_KIT_PATH] = DASHBOARD_KIT_CSS;
    warnings.push(`attached the Spectre dashboard kit at ${DASHBOARD_KIT_PATH}`);
  }
  if (referencesAsset(html, RUNBOOK_KIT_PATH)) {
    files[RUNBOOK_KIT_PATH] = RUNBOOK_KIT_CSS;
    warnings.push(`attached the Spectre runbook kit at ${RUNBOOK_KIT_PATH}`);
  }

  const loads = externalLoads(html, files);
  const missing = loads.filter((one) => one.kind === "missing");
  if (missing.length > 0)
    return {
      ok: false as const,
      problem: `the page loads a file that is not in the artifact: ${missing.map((one) => one.target).join(", ")}`,
    };
  for (const one of loads)
    if (one.kind === "remote")
      warnings.push(`external load stays a dependency of the page: ${one.target}`);
  for (const anchor of deadAnchors(html)) warnings.push(`in-page anchor has no target: #${anchor}`);
  for (const link of outboundLinks(html))
    warnings.push(`outbound link navigates the artifact frame: ${link}`);

  return { ok: true as const, title: content.title, files, warnings };
});
