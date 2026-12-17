import { Effect } from "effect";
import type { Process } from "#tools/process";
import type { BrainService } from "../../brain";
import {
  type BoardDocument,
  type Citation,
  lineNumber,
  type NormalizedBoardSection,
  type NormalizedCalloutSection,
  type NormalizedChartSection,
  type NormalizedCodeSection,
  type NormalizedDiagramSection,
  type NormalizedEvidenceSection,
  type NormalizedKpiSection,
  type NormalizedTableSection,
  relativePath,
} from "../contract";
import { type CanvasPlan, canvasPlan } from "../document";
import { type Diagnostic, diagnostic, fail, type Outcome, succeed } from "../problem";
import { highlightBlock, languageForPath } from "../render/highlight";
import { figure, headings, render as renderMarkdown } from "../render/markdown";
import { linkRfcsInText } from "../render/rfc";
import { resolveEvidence } from "./evidence";

const esc = (value: string): string => Bun.escapeHTML(value);

const prose = (value: string): string => linkRfcsInText(value);

const slugOf = (heading: string): string => {
  const base = heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base === "" ? "section" : base;
};

type RenderedSection = {
  readonly html: string;
  readonly warnings: ReadonlyArray<Diagnostic>;
};

const verifyCitation = Effect.fn("spectre.canvas.board.verifyCitation")(function* (
  project: string,
  at: Citation | undefined,
  where: string,
) {
  if (at === undefined) return succeed("");
  const checkedPath = relativePath(
    at.path,
    `${where} cites "${at.path}", which must be a relative path inside the project`,
  );
  if (checkedPath._tag === "Failure") return checkedPath;
  const clean = checkedPath.success;
  const file = Bun.file(`${project}/${clean}`);
  const present = yield* Effect.result(
    Effect.tryPromise({ try: () => file.exists(), catch: (cause) => cause }),
  );
  if (present._tag === "Failure") {
    return fail(
      diagnostic(
        "canvas/citation-missing",
        `${where} cites "${clean}", which could not be checked in ${project}`,
      ),
    );
  }
  if (!present.success) {
    return fail(
      diagnostic(
        "canvas/citation-missing",
        `${where} cites "${clean}", which does not exist in ${project}`,
      ),
    );
  }
  const text = yield* Effect.result(
    Effect.tryPromise({ try: () => file.text(), catch: (cause) => cause }),
  );
  if (text._tag === "Failure") {
    return fail(
      diagnostic(
        "canvas/citation-missing",
        `${where} cites "${clean}", which could not be read in ${project}`,
      ),
    );
  }
  const body = text.success;
  const lines = body.split("\n");
  if (at.line !== undefined) {
    const message = `${where} cites ${clean}:${at.line}, which is outside the file's 1-${lines.length} line range`;
    const checkedLine = lineNumber(at.line, message);
    if (checkedLine._tag === "Failure") return checkedLine;
    if (checkedLine.success > lines.length)
      return fail(diagnostic("canvas/citation-line", message));
  }
  if (at.symbol !== undefined && at.symbol.trim() !== "") {
    if (!body.includes(at.symbol.trim())) {
      return fail(
        diagnostic(
          "canvas/citation-symbol",
          `${where} cites symbol "${at.symbol.trim()}" in ${clean}, which was not found in that file`,
        ),
      );
    }
  }
  const linePart = at.line === undefined ? "" : `:${at.line}`;
  const symPart =
    at.symbol === undefined || at.symbol.trim() === "" ? "" : ` · ${at.symbol.trim()}`;
  return succeed(
    `<p><span class="citation-badge">${esc(clean)}${linePart}${esc(symPart)}</span></p>`,
  );
});

const renderKpiSection = (section: NormalizedKpiSection, id: string): Outcome<RenderedSection> => {
  const cards = section.items
    .map((item) => {
      const tone = item.tone ?? "neutral";
      const delta =
        item.delta === undefined || item.delta.trim() === ""
          ? ""
          : `<span class="kpi-delta">${prose(item.delta)}</span>`;
      return `<div class="kpi-card" data-tone="${esc(tone)}">
<span class="kpi-label">${prose(item.label)}</span>
<span class="kpi-value">${prose(item.value)}</span>
${delta}
</div>`;
    })
    .join("\n");
  return succeed({
    html: `<section class="board-section" id="${esc(id)}">
<h2 id="${esc(id)}-h">${prose(section.heading)}</h2>
<div class="kpi-grid">${cards}</div>
</section>`,
    warnings: [],
  });
};

const renderHorizontalChart = (
  section: NormalizedChartSection,
  maxVal: number,
  unit: string,
): string => {
  const rowH = 34;
  const height = section.data.length * rowH + 24;
  const rows = section.data
    .map((datum, idx) => {
      const y = idx * rowH + 14;
      const w = Math.max(4, Math.round((Math.abs(datum.value) / maxVal) * 380));
      return `<g transform="translate(0,${y})"><text x="160" y="16" text-anchor="end" font-size="12" fill="var(--fg)">${esc(datum.label)}</text><rect x="172" y="2" width="${w}" height="20" rx="3" fill="var(--accent)"/><text x="${180 + w}" y="16" font-size="12" font-family="var(--mono)" fill="var(--muted)">${datum.value}${esc(unit)}</text></g>`;
    })
    .join("\n");
  return `<svg viewBox="0 0 680 ${height}" role="img" aria-label="${esc(section.heading)}">${rows}</svg>`;
};

const renderLineChart = (section: NormalizedChartSection, maxVal: number, unit: string): string => {
  const plotW = 580;
  const plotH = 160;
  const pts = section.data.map((datum, idx) => ({
    x: Math.round(60 + idx * (plotW / Math.max(1, section.data.length - 1))),
    y: Math.round(30 + plotH - (datum.value / maxVal) * plotH),
    datum,
  }));
  const poly = pts.map((p) => `${p.x},${p.y}`).join(" ");
  const dots = pts
    .map(
      (p) =>
        `<circle cx="${p.x}" cy="${p.y}" r="4" fill="var(--accent)"/><text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="11" font-family="var(--mono)" fill="var(--fg)">${p.datum.value}${esc(unit)}</text><text x="${p.x}" y="${30 + plotH + 22}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(p.datum.label)}</text>`,
    )
    .join("\n");
  return `<svg viewBox="0 0 680 240" role="img" aria-label="${esc(section.heading)}"><line x1="50" y1="190" x2="640" y2="190" stroke="var(--border)"/><polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${poly}"/>${dots}</svg>`;
};

const renderChartSvg = (section: NormalizedChartSection): string => {
  const maxVal = Math.max(1, ...section.data.map((d) => Math.abs(d.value)));
  const unit = section.unit === undefined ? "" : ` ${section.unit}`;
  if (section.chart === "horizontal-bar") return renderHorizontalChart(section, maxVal, unit);
  if (section.chart === "line") return renderLineChart(section, maxVal, unit);
  const plotW = 580;
  const plotH = 160;
  const step = plotW / Math.max(1, section.data.length);
  const barW = Math.max(14, Math.min(64, Math.round(step * 0.62)));
  const bars = section.data
    .map((datum, idx) => {
      const h = Math.max(4, Math.round((Math.abs(datum.value) / maxVal) * plotH));
      const x = Math.round(60 + idx * step + (step - barW) / 2);
      const y = 30 + plotH - h;
      const cx = x + Math.round(barW / 2);
      return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="3" fill="var(--accent)"/><text x="${cx}" y="${y - 6}" text-anchor="middle" font-size="11" font-family="var(--mono)" fill="var(--fg)">${datum.value}${esc(unit)}</text><text x="${cx}" y="210" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(datum.label)}</text>`;
    })
    .join("\n");
  return `<svg viewBox="0 0 680 240" role="img" aria-label="${esc(section.heading)}"><line x1="50" y1="190" x2="640" y2="190" stroke="var(--border)"/>${bars}</svg>`;
};

const renderChartSection = (
  section: NormalizedChartSection,
  id: string,
): Outcome<RenderedSection> => {
  const note =
    section.note === undefined || section.note.trim() === ""
      ? ""
      : `<figcaption>${prose(section.note)}</figcaption>`;
  return succeed({
    html: `<section class="board-section" id="${esc(id)}">
<h2 id="${esc(id)}-h">${prose(section.heading)}</h2>
<figure class="chart-figure">${renderChartSvg(section)}${note}</figure>
</section>`,
    warnings: [],
  });
};

const renderTableHtml = (
  heading: string,
  id: string,
  columns: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  note?: string,
): string => {
  const ths = columns
    .map(
      (col, idx) =>
        `<th scope="col" data-col="${idx}" title="Sort by ${esc(col)}">${prose(col)}</th>`,
    )
    .join("");
  const trs = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${prose(cell)}</td>`).join("")}</tr>`)
    .join("\n");
  const noteHtml =
    note === undefined || note.trim() === "" ? "" : `<p class="note">${prose(note)}</p>`;
  return `<section class="board-section" id="${esc(id)}">
<h2 id="${esc(id)}-h">${prose(heading)}</h2>
${noteHtml}
<div class="data-table-wrap">
<table class="data-table" data-table>
<thead><tr>${ths}</tr></thead>
<tbody>
${trs}
</tbody>
</table>
</div>
</section>`;
};

const renderTableSection = (
  section: NormalizedTableSection,
  id: string,
): Outcome<RenderedSection> =>
  succeed({
    html: renderTableHtml(section.heading, id, section.columns, section.rows, section.note),
    warnings: [],
  });

const renderDiagramSection = (
  section: NormalizedDiagramSection,
  id: string,
): Outcome<RenderedSection> => {
  const built = figure(section.mermaid, section.caption);
  if (!built.ok) {
    return fail(
      diagnostic("canvas/mermaid", `Diagram section "${section.heading}" failed: ${built.problem}`),
    );
  }
  return succeed({
    html: `<section class="board-section" id="${esc(id)}">
<h2 id="${esc(id)}-h">${prose(section.heading)}</h2>
${built.value}
</section>`,
    warnings: [],
  });
};

const renderCodeSection = Effect.fn("spectre.canvas.board.code")(function* (
  project: string,
  section: NormalizedCodeSection,
  id: string,
) {
  const cited = yield* verifyCitation(project, section.at, `Code section "${section.heading}"`);
  if (cited._tag === "Failure") return cited;
  const lang =
    section.language ?? (section.at !== undefined ? languageForPath(section.at.path) : "plain");
  const copyBtn = `<button type="button" class="code-copy" data-code-copy aria-label="Copy code">Copy</button>`;
  return succeed({
    html: `<section class="board-section" id="${esc(id)}">
<h2 id="${esc(id)}-h">${prose(section.heading)}</h2>
${cited.success}
<pre>${copyBtn}<code class="language-${esc(lang)}" data-language="${esc(lang)}">${highlightBlock(section.code, lang)}</code></pre>
</section>`,
    warnings: [],
  });
});

const renderCalloutSection = Effect.fn("spectre.canvas.board.callout")(function* (
  project: string,
  section: NormalizedCalloutSection,
  id: string,
) {
  const cited = yield* verifyCitation(project, section.at, `Callout section "${section.heading}"`);
  if (cited._tag === "Failure") return cited;
  const rendered = renderMarkdown(section.markdown);
  if (!rendered.ok) {
    return fail(
      diagnostic(
        "canvas/markdown",
        `Callout section "${section.heading}" could not render Markdown: ${rendered.problem}`,
      ),
    );
  }
  const tone = section.tone ?? "info";
  return succeed({
    html: `<section class="board-section callout" id="${esc(id)}" data-tone="${esc(tone)}">
<h2 id="${esc(id)}-h">${prose(section.heading)}</h2>
${cited.success}
${rendered.value.html}
</section>`,
    warnings: rendered.value.warnings.map((message) => diagnostic("canvas/markdown", message)),
  });
});

const renderEvidenceSection = Effect.fn("spectre.canvas.board.evidenceSection")(function* (
  project: string,
  section: NormalizedEvidenceSection,
  id: string,
) {
  const resolved = yield* resolveEvidence(project, section.heading, section.source, section.note);
  if (resolved._tag === "Failure") return resolved;
  if (resolved.success.kind === "table") {
    return succeed({
      html: renderTableHtml(
        section.heading,
        id,
        resolved.success.columns,
        resolved.success.rows,
        resolved.success.note,
      ),
      warnings: [],
    });
  }
  return succeed({
    html: `<section class="board-section callout" id="${esc(id)}">
<h2 id="${esc(id)}-h">${prose(section.heading)}</h2>
${resolved.success.html}
</section>`,
    warnings: resolved.success.warnings.map((message) => diagnostic("canvas/markdown", message)),
  });
});

const renderSection = Effect.fn("spectre.canvas.board.section")(function* (
  project: string,
  section: NormalizedBoardSection,
  index: number,
) {
  const id = section.key ?? `${slugOf(section.heading)}-${index + 1}`;
  switch (section.kind) {
    case "kpi":
      return renderKpiSection(section, id);
    case "chart":
      return renderChartSection(section, id);
    case "table":
      return renderTableSection(section, id);
    case "diagram":
      return renderDiagramSection(section, id);
    case "code":
      return yield* renderCodeSection(project, section, id);
    case "callout":
      return yield* renderCalloutSection(project, section, id);
    case "evidence":
      return yield* renderEvidenceSection(project, section, id);
    default: {
      const _exhaustive: never = section;
      return _exhaustive;
    }
  }
});

export const boardPlan: (
  project: string,
  doc: BoardDocument,
) => Effect.Effect<Outcome<CanvasPlan>, never, Process | BrainService> = Effect.fn(
  "spectre.canvas.board",
)(function* (project: string, doc: BoardDocument) {
  const warnings: Array<Diagnostic> = [];
  const blocks: Array<string> = [];

  if (doc.summary !== undefined && doc.summary.trim() !== "") {
    const rendered = renderMarkdown(doc.summary);
    if (!rendered.ok) {
      return fail(
        diagnostic(
          "canvas/markdown",
          `the board summary could not be rendered: ${rendered.problem}`,
        ),
      );
    }
    blocks.push(`<section class="summary">${rendered.value.html}</section>`);
    warnings.push(
      ...rendered.value.warnings.map((message) => diagnostic("canvas/markdown", message)),
    );
  }

  for (const [index, section] of doc.sections.entries()) {
    const built = yield* renderSection(project, section, index);
    if (built._tag === "Failure") return built;
    blocks.push(built.success.html);
    warnings.push(...built.success.warnings);
  }

  const body = blocks.join("\n");
  return succeed(canvasPlan({ title: doc.title, body, toc: headings(body), warnings }));
});
