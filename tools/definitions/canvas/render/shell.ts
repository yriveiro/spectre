import { scriptText } from "../assets";
import { documentShell, TOKEN_CSS } from "./design";
import type { Heading } from "./markdown";
import { linkRfcsInText } from "./rfc";

/**
 * The one document shell every generated page is wrapped in. It owns the page
 * components, the diff table, the navigator and the print rules; tokens come
 * from the design system and a composer fills slots and never writes a
 * stylesheet. Every value that reaches an attribute or a text node passes
 * `Bun.escapeHTML`, and the CSS names no external asset, so a generated page
 * is one self-contained file.
 */

export type TocEntry = Heading;

export type DocumentInput = {
  readonly title: string;
  readonly body: string;
  readonly toc?: ReadonlyArray<TocEntry>;
  readonly styles?: ReadonlyArray<string>;
};

const tocHtml = (toc: ReadonlyArray<TocEntry>): string => {
  if (toc.length === 0) return "";
  const items = toc
    .map(
      (entry) =>
        `<li class="toc-${entry.level}"><a href="#${Bun.escapeHTML(entry.id)}">${Bun.escapeHTML(entry.text)}</a></li>`,
    )
    .join("\n");
  return `<nav class="toc" aria-label="Contents">
<h2>Contents</h2>
<ol>
${items}
</ol>
</nav>`;
};

const STYLE_BASE = `*, *::before, *::after { box-sizing: border-box; }
html { background: var(--bg); }
body { margin: 0; background: var(--bg); color: var(--fg); font: var(--text-base)/1.6 var(--font); text-rendering: optimizeLegibility; }
main { max-width: 1100px; margin: 0 auto; padding: calc(var(--space) * 4) calc(var(--space) * 2.5) calc(var(--space) * 8); }
a { color: var(--fg); text-decoration-color: var(--muted); text-underline-offset: 0.15em; }
a:hover { text-decoration-color: var(--accent); }
a:focus-visible, button:focus-visible, [tabindex]:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.skip-link { position: absolute; left: -9999px; top: 0; background: var(--surface); color: var(--fg); padding: var(--space) calc(var(--space) * 1.5); }
.skip-link:focus { left: var(--space); top: var(--space); z-index: 10; }
.page-header { border-bottom: 1px solid var(--border); background: linear-gradient(180deg, var(--surface), var(--bg)); }
.page-header .header-inner { max-width: 1100px; margin: 0 auto; padding: calc(var(--space) * 4) calc(var(--space) * 2.5) calc(var(--space) * 3); }
.page-header h1 { margin: 0; font-size: clamp(1.6rem, 1.25rem + 1.2vw, 2.2rem); line-height: 1.15; letter-spacing: -0.025em; overflow-wrap: anywhere; text-wrap: balance; }
.kicker { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 600 var(--text-sm)/1.2 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.kicker-mark { width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.page-footer { max-width: 1100px; margin: 0 auto; padding: 0 calc(var(--space) * 2.5) calc(var(--space) * 6); color: var(--muted); font-size: var(--text-sm); text-align: center; }
h2 { font-size: var(--text-lg); line-height: 1.3; margin: calc(var(--space) * 5) 0 calc(var(--space) * 2); }
h3 { font-size: var(--text-base); line-height: 1.4; margin: calc(var(--space) * 3) 0 var(--space); }
p, ul, ol { margin: 0 0 calc(var(--space) * 2); }
code { font-family: var(--mono); font-size: 0.9em; background: var(--surface-alt); padding: 0.1em 0.3em; border-radius: 3px; overflow-wrap: anywhere; }
pre { position: relative; overflow-x: auto; background: var(--surface-alt); padding: calc(var(--space) * 2); border-radius: 6px; }
pre code { background: none; padding: 0; }
.code-copy { position: absolute; top: 0.4rem; right: 0.4rem; appearance: none; border: 1px solid var(--border); background: var(--bg); color: var(--muted); border-radius: 4px; padding: 0.12rem 0.45rem; font: 500 var(--text-sm)/1.25 var(--font); cursor: pointer; opacity: 0.85; }
.code-copy:hover { border-color: var(--accent); color: var(--fg); opacity: 1; }
.hl-k { color: var(--hl-k); font-weight: 600; } .hl-s { color: var(--hl-s); } .hl-c { color: var(--hl-c); font-style: italic; }
.hl-n { color: var(--hl-n); } .hl-t { color: var(--hl-t); } .hl-f { color: var(--hl-f); } .hl-p { color: var(--hl-p); }`;

const STYLE_COMPONENTS = `.toc { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: calc(var(--space) * 2) calc(var(--space) * 2.5); margin-bottom: calc(var(--space) * 5); }
.toc h2 { margin: 0 0 var(--space); font-size: var(--text-base); }
.toc ol { margin: 0; padding-left: calc(var(--space) * 2.5); }
.toc-3 { margin-left: calc(var(--space) * 2); }
.summary { max-width: 72ch; }
.summary-takeaway { max-width: 1100px; margin: 0 auto calc(var(--space) * 4); }
.summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.summary-text { margin: 0; font-size: 1.35rem; line-height: 1.5; }
.meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: calc(var(--space) * 2) calc(var(--space) * 3); margin: 0 0 calc(var(--space) * 4); }
.meta div { display: flex; flex-direction: column; gap: 0.15rem; }
.meta dt { color: var(--muted); font-size: var(--text-sm); letter-spacing: 0.04em; text-transform: uppercase; }
.meta dd { margin: 0; overflow-wrap: anywhere; }
.callout, .limits { background: var(--surface); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 6px; padding: calc(var(--space) * 2) calc(var(--space) * 2.5); margin: calc(var(--space) * 4) 0; }
.callout h2, .limits h2 { margin-top: 0; }
.group { border: 1px solid var(--border); border-radius: 6px; padding: calc(var(--space) * 2) calc(var(--space) * 2.5); margin-bottom: calc(var(--space) * 2); }
.group h3 { margin-top: 0; }
.group ul { margin-bottom: 0; columns: 2; column-gap: calc(var(--space) * 4); }
.group li { break-inside: avoid; }
.file-nav { margin: calc(var(--space) * 4) 0; }
.file-nav ol { columns: 2; column-gap: calc(var(--space) * 4); padding-left: calc(var(--space) * 2.5); }
.file-nav li { break-inside: avoid; margin-bottom: var(--space); overflow-wrap: anywhere; }
.file-nav .counts, .file-nav .reason { color: var(--muted); font-size: var(--text-sm); }
.review-path { max-width: 80ch; }
.points { padding-left: calc(var(--space) * 2.5); }
.point { margin-bottom: calc(var(--space) * 2); }
.point .at, .point .source { color: var(--muted); font-size: var(--text-sm); }
.point .note { color: var(--muted); }
.badge { display: inline-block; border: 1px solid var(--border); border-radius: 999px; padding: 0 0.55em; font: 600 var(--text-sm)/1.5 var(--font); color: var(--muted); }
.point-requirement .badge { color: var(--accent); border-color: var(--accent); }
.file { margin: calc(var(--space) * 4) 0; }
.file h3 { font-family: var(--mono); font-size: var(--text-base); overflow-wrap: anywhere; }
.unreadable { background: var(--surface); border-left: 3px solid var(--border); padding: var(--space) calc(var(--space) * 2); color: var(--muted); }
.diff-scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: 6px; }
table.diff { border-collapse: collapse; width: max-content; min-width: 100%; font-family: var(--mono); font-size: var(--text-sm); line-height: 1.5; }
table.diff th { position: sticky; top: 0; background: var(--surface-alt); color: var(--muted); font: 600 var(--text-sm)/1.4 var(--font); text-align: left; padding: calc(var(--space) * 0.5) var(--space); border-bottom: 1px solid var(--border); }
table.diff td { padding: 0 var(--space); vertical-align: top; }
table.diff td.ln { color: var(--muted); text-align: right; white-space: nowrap; user-select: none; width: 1%; }
table.diff td.code { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 14rem; }
table.diff .marker { display: inline-block; width: 1ch; color: var(--muted); }
td.removed { background: var(--del-bg); color: var(--del-fg); }
td.added { background: var(--add-bg); color: var(--add-fg); }
tr.hunk td { background: var(--surface-alt); color: var(--muted); padding: calc(var(--space) * 0.5) var(--space); }
tr.annotation td { background: var(--surface); border-left: 3px solid var(--accent); padding: var(--space) calc(var(--space) * 2); font-family: var(--font); font-size: var(--text-base); color: var(--fg); }`;

const BLOCK_TOKENS = [
  "--lesson",
  "--cortex",
  "--feature",
  "--decision",
  "--relates",
  "--constraint",
] as const;

const BLOCK_STYLE = BLOCK_TOKENS.map((token, index) => {
  const nth = index + 1;
  return `figure.diagram .pele-cluster:nth-of-type(6n+${nth}) > rect { fill: color-mix(in srgb, var(${token}) 12%, var(--surface)); fill-opacity: 1; stroke: color-mix(in srgb, var(${token}) 55%, var(--border)); stroke-width: 1.5; }
figure.diagram .pele-cluster:nth-of-type(6n+${nth}) .pele-cluster-label, figure.diagram .pele-cluster-title:nth-of-type(6n+${nth}) .pele-cluster-label { fill: var(${token}); font-weight: 700; }`;
}).join("\n");

const STYLE_INTERACTIVE = `figure.diagram { position: relative; margin: calc(var(--space) * 3) 0; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: calc(var(--space) * 2); }
figure.diagram .pele-stage, figure.diagram .diagram-frame { position: relative; overflow: hidden; border-radius: 4px; background: var(--bg); min-height: 6rem; display: flex; align-items: center; justify-content: center; }
figure.diagram svg { max-width: 100%; height: auto; display: block; }
figure.diagram .pele-cluster-title > text:first-child { display: none; }
${BLOCK_STYLE}
.pele-controls { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.25rem; margin-bottom: var(--space); }
.pele-btn { appearance: none; border: 1px solid var(--border); background: var(--bg); color: var(--fg); border-radius: 4px; padding: 0.15rem 0.5rem; font: 500 var(--text-sm)/1.3 var(--font); cursor: pointer; }
.pele-btn:hover { border-color: var(--accent); color: var(--accent); }
figure.diagram[data-fullscreen="true"] { position: fixed; inset: 0; z-index: 9999; margin: 0; border-radius: 0; border: 0; display: flex; flex-direction: column; padding: calc(var(--space) * 2.5); background: var(--bg); }
figure.diagram[data-fullscreen="true"] .pele-stage, figure.diagram[data-fullscreen="true"] .diagram-frame { flex: 1; min-height: 0; border: 1px solid var(--border); }
figure.diagram[data-fullscreen="true"] svg { max-height: 100%; }
figcaption { color: var(--muted); font-size: var(--text-sm); margin-top: var(--space); text-align: center; }
.board-section { margin: calc(var(--space) * 4) 0; }
.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: calc(var(--space) * 2); margin: calc(var(--space) * 2) 0; }
.kpi-card { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: calc(var(--space) * 2) calc(var(--space) * 2.5); display: flex; flex-direction: column; gap: 0.25rem; }
.kpi-card[data-tone="good"] { border-left: 3px solid var(--add-fg); }
.kpi-card[data-tone="warn"] { border-left: 3px solid var(--accent); }
.kpi-card[data-tone="bad"] { border-left: 3px solid var(--del-fg); }
.kpi-label { color: var(--muted); font-size: var(--text-sm); text-transform: uppercase; letter-spacing: 0.04em; }
.kpi-value { font-size: var(--text-xl); font-weight: 650; line-height: 1.2; font-family: var(--mono); }
.kpi-delta { color: var(--muted); font-size: var(--text-sm); font-family: var(--mono); }
.data-table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 6px; margin: calc(var(--space) * 2) 0; }
table.data-table { border-collapse: collapse; width: 100%; font-size: var(--text-sm); }
table.data-table th, table.data-table td { padding: calc(var(--space) * 1.2) calc(var(--space) * 2); text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
table.data-table th { background: var(--surface); color: var(--muted); font-weight: 600; cursor: pointer; user-select: none; white-space: nowrap; }
table.data-table th:hover { color: var(--accent); }
table.data-table tbody tr:last-child td { border-bottom: 0; }
table.data-table tbody tr:hover td { background: var(--surface); }
.chart-figure { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: calc(var(--space) * 2.5); margin: calc(var(--space) * 2) 0; }
.chart-figure svg { width: 100%; height: auto; display: block; }
.citation-badge { display: inline-flex; align-items: center; gap: 0.35rem; font-family: var(--mono); font-size: var(--text-sm); color: var(--muted); background: var(--surface-alt); border: 1px solid var(--border); border-radius: 4px; padding: 0.1rem 0.45rem; }
.callout[data-tone="risk"] { border-left-color: var(--del-fg); }
.callout[data-tone="decision"] { border-left-color: var(--add-fg); }
@media (pointer: coarse), (max-width: 720px) {
  .pele-btn, .code-copy { min-height: var(--tap); }
}
@media (max-width: 720px) {
  main { padding: calc(var(--space) * 2) calc(var(--space) * 1.5) calc(var(--space) * 6); }
  .page-header .header-inner { padding: calc(var(--space) * 3) calc(var(--space) * 1.5) calc(var(--space) * 2); }
  .page-header h1 { font-size: 1.6rem; }
  .group ul, .file-nav ol { columns: 1; }
  table.diff td.code { min-width: 12rem; }
}
@media print {
  .toc, .file-nav, .skip-link, .page-footer, .pele-controls, .diagram-fullscreen, .code-copy { display: none; }
  main { max-width: none; padding: 0; }
  a { color: inherit; text-decoration: underline; }
  .diff-scroll { overflow: visible; border-color: var(--border); }
  .file { break-inside: avoid; }
  table.diff { font-size: 9pt; }
}`;

const STYLE = `\n${TOKEN_CSS}\n${STYLE_BASE}\n${STYLE_COMPONENTS}\n${STYLE_INTERACTIVE}\n`;

const PELE_RUNTIME = `<script>${scriptText("shell")}</script>`;

export const document = ({ title, body, toc = [], styles = [] }: DocumentInput): string => {
  const needsRuntime =
    body.includes("data-pele-diagram") ||
    body.includes('class="diagram"') ||
    body.includes("data-code-copy") ||
    body.includes("data-table");
  const runtime = needsRuntime ? PELE_RUNTIME : "";
  const styleText = styles.length === 0 ? STYLE : `${STYLE}\n${styles.join("\n")}`;
  return documentShell({
    title,
    styles: styleText,
    body: `<a class="skip-link" href="#main">Skip to content</a>
<header class="page-header">
<div class="header-inner">
<p class="kicker"><span class="kicker-mark" aria-hidden="true"></span>Spectre canvas</p>
<h1>${linkRfcsInText(title)}</h1>
</div>
</header>
<main id="main">
${tocHtml(toc)}
${body}
</main>
<footer class="page-footer"><p>Built by Spectre. This page loads no external asset.</p></footer>`,
    scripts: runtime,
  });
};
