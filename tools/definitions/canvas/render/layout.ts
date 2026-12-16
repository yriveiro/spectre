import type {
  AnnotationsBlock,
  CheckFactsBlock,
  ChecksBlock,
  ComparisonBlock,
  DashboardBlock,
  DiffBlock,
  EvidenceCard,
  ExplainerBlock,
  LayoutDocument,
  LayoutTone,
  MapBlock,
  MapLayoutBlock,
  MapNode,
  MapTone,
  MatrixBlock,
  MetricsBlock,
  OptionsBlock,
  PanelBlock,
  PhasesBlock,
  PlanBlock,
  ProseBlock,
  PrStoryBlock,
  RollbackBlock,
  RunbookBlock,
  SourceItem,
  StepsBlock,
  TableBlock,
  TimelineBlock,
} from "../contract";
import { type CanvasPlan, canvasPlan } from "../document";
import { type Diagnostic, diagnostic, fail, type Outcome, problem, succeed } from "../problem";
import { type KitId, kitRules } from "./design";
import { highlightBlock, languageForPath } from "./highlight";
import { headings, render as renderMarkdown } from "./markdown";
import { linkRfcsInText } from "./rfc";

/**
 * Typed layout renderer. Code owns every class name, panel head, number badge,
 * chart coordinate, and table header; the model supplies only structured block
 * facts. Each layout inlines its one kit's rules beside the shared shell
 * tokens, keeping a single style block and the design-system token triple.
 */

type AnyBlock =
  | ComparisonBlock
  | ExplainerBlock
  | PrStoryBlock
  | PlanBlock
  | DashboardBlock
  | RunbookBlock
  | MapLayoutBlock;

const esc = (value: string): string => Bun.escapeHTML(value);
const prose = (value: string): string => linkRfcsInText(value);

const toneOf = (tone: LayoutTone | undefined): string =>
  tone === undefined ? "" : ` tone-${tone}`;
const mapToneOf = (tone: MapTone | undefined): string =>
  tone === undefined ? "" : ` tone-${tone}`;

const markdownHtml = (markdown: string, warnings: Array<Diagnostic>): Outcome<string> => {
  const rendered = renderMarkdown(markdown);
  if (!rendered.ok)
    return fail(
      problem(
        diagnostic("canvas/markdown", rendered.problem, {
          repair: "fix the Markdown or Mermaid block named in the message, then publish again",
        }),
      ),
    );
  warnings.push(
    ...rendered.value.warnings.map((message) => diagnostic("canvas/markdown", message)),
  );
  return succeed(rendered.value.html);
};

const levelBars = (level: number, label: string): string => {
  const bars = [1, 2, 3, 4, 5]
    .map((one) => `<span class="level-seg${one <= level ? " is-on" : ""}"></span>`)
    .join("");
  return `<span class="level-bars" role="img" aria-label="${esc(label)}">${bars}</span>`;
};

const zeroPad = (value: number): string => String(value).padStart(2, "0");

const sourceItem = (item: SourceItem, ordinal: number): string => {
  if (item.path !== undefined) {
    const commit =
      item.commit === undefined
        ? ""
        : item.href === undefined
          ? ` · <code class="commit-link">${esc(item.commit)}</code>`
          : ` · <a class="commit-link" href="${esc(item.href)}">${esc(item.commit)}</a>`;
    return `<li class="numbered-step"><span class="numbered-num">${ordinal}</span><div class="numbered-copy"><div class="numbered-title">${prose(item.label)}</div><p class="numbered-text"><code>${esc(item.path)}</code>${commit}</p></div></li>`;
  }
  const link =
    item.href === undefined
      ? `<span class="cite">${prose(item.label)}</span>`
      : `<a class="cite" href="${esc(item.href)}">${prose(item.label)}</a>`;
  return `<li class="numbered-step"><span class="numbered-num">${ordinal}</span><div class="numbered-copy"><p class="numbered-text">${link}</p></div></li>`;
};

const renderProse = (
  block: ProseBlock,
  index: number,
  warnings: Array<Diagnostic>,
): Outcome<string> => {
  const rendered = markdownHtml(block.markdown, warnings);
  if (rendered._tag === "Failure") return rendered;
  const heading =
    block.heading === undefined
      ? ""
      : `<h2 class="summary-label" id="block-${index}-head"><span class="kicker-mark" aria-hidden="true"></span>${prose(block.heading)}</h2>`;
  return succeed(
    `<section class="block-section${toneOf(block.tone)}" data-block="prose">${heading}${rendered.success}</section>`,
  );
};

const renderPanel = (
  block: PanelBlock,
  index: number,
  warnings: Array<Diagnostic>,
): Outcome<string> => {
  const rendered = markdownHtml(block.markdown, warnings);
  if (rendered._tag === "Failure") return rendered;
  const info =
    block.info === undefined || block.info.trim() === ""
      ? ""
      : `<span class="panel-info" tabindex="0" role="note" aria-label="${esc(block.info)}" data-tip="${esc(block.info)}">?</span>`;
  return succeed(
    `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="panel"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2>${info}</div>${rendered.success}</article>`,
  );
};

const renderTable = (block: TableBlock, index: number): string => {
  const head = block.columns
    .map((column, col) => `<th scope="col" data-col="${col}">${prose(column)}</th>`)
    .join("");
  const rows = block.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${prose(cell)}</td>`).join("")}</tr>`)
    .join("\n");
  const note =
    block.note === undefined || block.note.trim() === ""
      ? ""
      : `<p class="note">${prose(block.note)}</p>`;
  return `<section class="block-section${toneOf(block.tone)}" id="block-${index}" data-block="table"><h2 id="block-${index}-h">${prose(block.heading)}</h2>${note}<div class="table-wrap"><div class="table-wrap-inner"><table class="data-table" data-table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div></div></section>`;
};

const renderChecks = (block: ChecksBlock, index: number): string => {
  const items = block.items
    .map(
      (item) =>
        `<li><strong>${prose(item.text)}</strong>${item.detail === undefined || item.detail.trim() === "" ? "" : `<p>${prose(item.detail)}</p>`}</li>`,
    )
    .join("\n");
  return `<section class="block-section${toneOf(block.tone)}" id="block-${index}" data-block="checks"><h2 id="block-${index}-h">${prose(block.heading)}</h2><ul class="checks">${items}</ul></section>`;
};

const renderTimeline = (block: TimelineBlock, index: number): string => {
  const items = block.items
    .map(
      (item, ordinal) =>
        `<li class="numbered-step"><span class="numbered-num">${ordinal + 1}</span><div class="numbered-copy"><div class="numbered-title">${prose(item.title)}</div><p class="numbered-text">${prose(item.text)}</p></div></li>`,
    )
    .join("\n");
  return `<section class="block-section${toneOf(block.tone)}" id="block-${index}" data-block="timeline"><h2 id="block-${index}-h">${prose(block.heading)}</h2><ol class="numbered-list">${items}</ol></section>`;
};

const renderSources = (
  block: {
    readonly kind: "sources";
    readonly heading: string;
    readonly items: ReadonlyArray<SourceItem>;
  },
  index: number,
): string => {
  const items = block.items.map((item, ordinal) => sourceItem(item, ordinal + 1)).join("\n");
  return `<article class="panel tone-source" id="block-${index}" data-block="sources"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ol class="numbered-list">${items}</ol></article>`;
};

const renderMetrics = (block: MetricsBlock, index: number): string => {
  const tiles = block.items
    .map(
      (item) =>
        `<div class="metric${toneOf(block.tone)}"><span class="metric-label">${prose(item.label)}</span><span class="metric-value">${prose(item.value)}</span>${item.delta === undefined ? "" : `<span class="metric-delta">${prose(item.delta)}</span>`}</div>`,
    )
    .join("\n");
  const heading =
    block.heading === undefined
      ? ""
      : `<h2 class="summary-label" id="block-${index}-h"><span class="kicker-mark" aria-hidden="true"></span>${prose(block.heading)}</h2>`;
  return `<section class="block-section${toneOf(block.tone)}" id="block-${index}" data-block="metrics">${heading}<div class="metrics">${tiles}</div></section>`;
};

const renderChart = (
  block: {
    readonly kind: "chart";
    readonly heading: string;
    readonly unit?: string;
    readonly items: ReadonlyArray<{ label: string; before: number; after: number }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const max = Math.max(
    1,
    ...block.items.flatMap((item) => [Math.abs(item.before), Math.abs(item.after)]),
  );
  const rows = block.items
    .map((item) => {
      const before = Math.round((Math.abs(item.before) / max) * 100);
      const after = Math.round((Math.abs(item.after) / max) * 100);
      return `<div class="chart-row"><span class="chart-label">${prose(item.label)}</span><div class="chart-bars"><span class="bar-before" style="width:${before}%"></span><span class="bar-after" style="width:${after}%"></span></div><span class="chart-number">${esc(String(item.before))}${esc(block.unit ?? "")} → ${esc(String(item.after))}${esc(block.unit ?? "")}</span></div>`;
    })
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="chart"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="chart" role="img" aria-label="${esc(block.heading)}">${rows}<div class="chart-key"><span class="key-item"><span class="key-before"></span>Before</span><span class="key-item"><span class="key-after"></span>After</span></div></div></article>`;
};

const renderDiff = (block: DiffBlock, index: number): string => {
  const heading =
    block.heading === undefined ? "" : `<h2 id="block-${index}-h">${prose(block.heading)}</h2>`;
  const lines = block.lines
    .map(
      (line) =>
        `<div class="diff-line ${line.kind}"><span class="marker">${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}</span>${esc(line.text)}</div>`,
    )
    .join("\n");
  return `<section class="block-section" id="block-${index}" data-block="diff">${heading}<p class="code-path"><code>${esc(block.path)}</code></p><div class="diff">${lines}</div></section>`;
};

const renderOptions = (block: OptionsBlock, index: number): string => {
  const cards = block.items
    .map((item, ordinal) => {
      const badge =
        item.badge === undefined ? "" : `<span class="option-badge">${prose(item.badge)}</span>`;
      const effort =
        item.effort === undefined
          ? ""
          : `<div class="stat-row"><div class="stat-cell"><span class="stat-label">Effort</span>${levelBars(item.effort, `Effort: ${item.effort} of 5`)}</div></div>`;
      const pros = (item.pros ?? [])
        .map((one) => `<li class="pro"><span class="pc-mark">✓</span>${prose(one)}</li>`)
        .join("");
      const cons = (item.cons ?? [])
        .map((one) => `<li class="con"><span class="pc-mark">×</span>${prose(one)}</li>`)
        .join("");
      const footerParts = [
        ...(item.source === undefined ? [] : [`<strong>Source.</strong> ${prose(item.source)}`]),
        ...(item.bestFor === undefined
          ? []
          : [`<strong>Best for.</strong> ${prose(item.bestFor)}`]),
      ];
      const footer =
        footerParts.length === 0
          ? ""
          : `<div class="option-footer">${footerParts.map((one) => `<p>${one}</p>`).join("")}</div>`;
      return `<article class="option-card"><div class="option-head"><div class="option-kicker"><span class="option-index">${ordinal + 1}</span>${badge}</div><h3>${prose(item.name)}</h3></div><p class="option-summary">${prose(item.summary)}</p>${effort}<ul class="pros-cons">${pros}${cons}</ul>${footer}</article>`;
    })
    .join("\n");
  return `<section class="block-section" id="block-${index}" data-block="options"><h2 id="block-${index}-h">${prose(block.heading)}</h2><div class="options">${cards}</div></section>`;
};

const renderMatrix = (block: MatrixBlock, index: number): string => {
  const columns = block.options
    .map(
      (_, _ordinal) =>
        `<col class="col-option" style="width:${Math.max(12, Math.floor(56 / block.options.length))}%">`,
    )
    .join("");
  const head = block.options.map((option) => `<th scope="col">${prose(option)}</th>`).join("");
  const rows = block.rows
    .map((row) => {
      const cells = row.cells
        .map((cell) => {
          if (cell.kind === "fact") {
            const note =
              cell.note === undefined || cell.note.trim() === ""
                ? ""
                : `<span class="note">${prose(cell.note)}</span>`;
            return `<td><span class="fact">${prose(cell.text)}</span>${note}</td>`;
          }
          const note =
            cell.note === undefined || cell.note.trim() === ""
              ? ""
              : `<span class="note">${prose(cell.note)}</span>`;
          return `<td><div class="effort">${levelBars(cell.level, `Effort: ${cell.level} of 5`)}${note}</div></td>`;
        })
        .join("");
      return `<tr><th scope="row" class="criterion">${prose(row.criterion)}</th>${cells}</tr>`;
    })
    .join("\n");
  const note =
    block.note === undefined || block.note.trim() === ""
      ? ""
      : `<p class="note">${prose(block.note)}</p>`;
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="matrix"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div>${note}<div class="matrix-wrap"><table class="matrix"><colgroup><col class="col-criterion" style="width:22%">${columns}</colgroup><thead><tr><th scope="col">Criterion</th>${head}</tr></thead><tbody>${rows}</tbody></table></div></article>`;
};

const renderScope = (
  block: { readonly kind: "scope"; readonly heading?: string; readonly text: string },
  index: number,
): string => {
  const label = block.heading ?? "Scope";
  return `<section class="scope" id="block-${index}" data-block="scope"><p class="summary-label"><span class="kicker-mark" aria-hidden="true"></span>${prose(label)}</p><p class="scope-text">${prose(block.text)}</p></section>`;
};

const renderGantt = (
  block: {
    readonly kind: "gantt";
    readonly heading?: string;
    readonly weeks?: number;
    readonly rows: ReadonlyArray<{ label: string; start: number; end: number; tone?: LayoutTone }>;
    readonly gates?: ReadonlyArray<{ week: number; label: string }>;
    readonly note?: string;
  },
  index: number,
): string => {
  const weeks = block.weeks ?? 5;
  const weekHeads = Array.from(
    { length: weeks },
    (_, w) => `<span class="gantt-week">W${w + 1}</span>`,
  ).join("");
  const rows = block.rows
    .map((row) => {
      const cols = Array.from({ length: weeks }, (_, w) => {
        const active = w + 1 >= row.start && w + 1 <= row.end;
        return active
          ? `<span class="gantt-bar${toneOf(row.tone)}" data-start="${row.start}" data-end="${row.end}" style="grid-column:${row.start} / ${row.end + 1}"></span>`
          : "";
      }).join("");
      return `<div class="gantt-row"><span class="gantt-label">${prose(row.label)}</span><div class="gantt-slot">${cols}</div></div>`;
    })
    .join("\n");
  const gates =
    block.gates === undefined || block.gates.length === 0
      ? ""
      : `<div class="gantt-gates-row" style="display:grid;grid-template-columns:repeat(${weeks},1fr);gap:8px">${block.gates.map((gate) => `<span class="gantt-gate gate-${gate.week}" style="grid-column:${gate.week} / span 1">${prose(gate.label)}</span>`).join("")}</div>`;
  const note =
    block.note === undefined || block.note.trim() === ""
      ? ""
      : `<p class="gantt-note">${prose(block.note)}</p>`;
  const heading = block.heading === undefined ? "Roadmap" : block.heading;
  return `<article class="panel tone-measure" id="block-${index}" data-block="gantt"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(heading)}</h2></div><div class="gantt"><div class="gantt-head"><span class="gantt-label">Phase</span>${weekHeads}</div>${rows}${gates}</div>${note}</article>`;
};

const renderPhases = (block: PhasesBlock, index: number): string => {
  const heading =
    block.heading === undefined
      ? ""
      : `<h2 class="summary-label" id="block-${index}-h"><span class="kicker-mark" aria-hidden="true"></span>${prose(block.heading)}</h2>`;
  const cards = block.items
    .map((phase, ordinal) => {
      const tone = phase.tone ?? (ordinal === 0 ? "measure" : ordinal === 1 ? "good" : "source");
      const deliverables = phase.deliverables.map((one) => `<li>✓ ${prose(one)}</li>`).join("");
      return `<article class="phase-card${toneOf(tone)}"><div class="phase-head"><div class="phase-kicker"><span class="phase-index">${ordinal + 1}</span><span class="phase-window">${prose(phase.window)}</span></div><h3>${prose(phase.name)}</h3></div><p class="phase-goal">${prose(phase.goal)}</p><ul class="phase-list">${deliverables}</ul><p class="phase-exit"><strong>Exit gate.</strong> ${prose(phase.exit)}</p></article>`;
    })
    .join("\n");
  return `<section class="block-section" id="block-${index}" data-block="phases">${heading}<div class="phase-grid">${cards}</div></section>`;
};

const renderMeasureTable = (
  block: {
    readonly kind: "measure-table";
    readonly heading: string;
    readonly rows: ReadonlyArray<{ signal: string; rule: string; target: string }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.rows
    .map(
      (row) =>
        `<tr><td>${prose(row.signal)}</td><td>${prose(row.rule)}</td><td>${prose(row.target)}</td></tr>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="measure-table"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="measure-table-wrap"><table class="measure-table"><colgroup><col style="width:24%"><col style="width:44%"><col style="width:32%"></colgroup><thead><tr><th scope="col">Signal</th><th scope="col">Rule</th><th scope="col">Destination</th></tr></thead><tbody>${rows}</tbody></table></div></article>`;
};

const renderGate = (
  block: {
    readonly kind: "gate";
    readonly heading?: string;
    readonly badge: string;
    readonly when: string;
    readonly date: string;
    readonly time: string;
    readonly title: string;
    readonly description: string;
    readonly thresholds: ReadonlyArray<string>;
    readonly owner: string;
  },
  index: number,
): string => {
  const heading =
    block.heading === undefined
      ? ""
      : `<div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div>`;
  const chips = block.thresholds
    .map((one) => `<span class="gate-chip">${prose(one)}</span>`)
    .join("");
  return `<article class="panel tone-measure" id="block-${index}" data-block="gate">${heading}<div class="gate-ticket"><div class="gate-ticket-band"><span class="gate-badge">${prose(block.badge)}</span><span class="gate-when">${prose(block.when)}</span></div><div class="gate-ticket-body"><div class="gate-date-block"><span class="gate-big-date">${prose(block.date)}</span><span class="gate-time">${prose(block.time)}</span></div><div class="gate-ticket-copy"><h3>${prose(block.title)}</h3><p>${prose(block.description)}</p><div class="gate-chips">${chips}</div></div></div><div class="gate-option-footer">Owner: ${prose(block.owner)}</div></div></article>`;
};

const renderKpis = (
  block: {
    readonly kind: "kpis";
    readonly items: ReadonlyArray<{
      label: string;
      value: string;
      delta?: string;
      tone?: LayoutTone;
      spark?: ReadonlyArray<number>;
    }>;
  },
  index: number,
): string => {
  const tiles = block.items
    .map((item) => {
      const spark =
        item.spark === undefined || item.spark.length === 0
          ? ""
          : (() => {
              const max = Math.max(1, ...item.spark.map((v) => Math.abs(v)));
              const min = Math.min(0, ...item.spark);
              const span = Math.max(1, max - min);
              const points = item.spark
                .map((value, i) => {
                  const x =
                    item.spark === undefined || item.spark.length === 1
                      ? 32
                      : (i / (item.spark.length - 1)) * 64;
                  const y = 22 - ((value - min) / span) * 22;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(" ");
              return `<svg class="spark" viewBox="0 0 64 22" role="img" aria-label="${esc(item.label)} trend"><polyline points="${points}"/></svg>`;
            })();
      return `<div class="kpi${toneOf(item.tone)}"><div class="kpi-head"><span class="kpi-label">${prose(item.label)}</span>${spark}</div><span class="kpi-value">${prose(item.value)}</span>${item.delta === undefined ? "" : `<span class="kpi-delta">${prose(item.delta)}</span>`}</div>`;
    })
    .join("\n");
  return `<section class="block-section" id="block-${index}" data-block="kpis"><div class="kpi-grid">${tiles}</div></section>`;
};

const renderLineChart = (
  block: {
    readonly kind: "line-chart";
    readonly heading: string;
    readonly unit?: string;
    readonly items: ReadonlyArray<{ label: string; value: number }>;
    readonly target?: number;
    readonly marker?: string;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const values = block.items.map((one) => one.value);
  const max = Math.max(1, ...values.map(Math.abs), block.target ?? 0);
  const min = Math.min(0, ...values, block.target ?? 0);
  const span = Math.max(1, max - min);
  const xAt = (i: number): number =>
    block.items.length === 1 ? 300 : 50 + (i / (block.items.length - 1)) * 500;
  const yAt = (value: number): number => 180 - ((value - min) / span) * 150;
  const points = block.items
    .map((one, i) => `${xAt(i).toFixed(1)},${yAt(one.value).toFixed(1)}`)
    .join(" ");
  const dots = block.items
    .map(
      (one, i) =>
        `<circle class="chart-dot" cx="${xAt(i).toFixed(1)}" cy="${yAt(one.value).toFixed(1)}" r="3"/><text class="chart-label" x="${xAt(i).toFixed(1)}" y="198" text-anchor="middle">${esc(one.label)}</text>`,
    )
    .join("");
  const grid = [40, 80, 120, 160]
    .map((y) => `<line class="chart-grid" x1="40" y1="${y}" x2="570" y2="${y}"/>`)
    .join("");
  const target =
    block.target === undefined
      ? ""
      : `<line class="chart-target" x1="40" y1="${yAt(block.target).toFixed(1)}" x2="570" y2="${yAt(block.target).toFixed(1)}"/><text class="chart-text" x="570" y="${(yAt(block.target) - 5).toFixed(1)}" text-anchor="end">Target</text>`;
  const marker =
    block.marker === undefined
      ? ""
      : `<line class="chart-marker" x1="430" y1="30" x2="430" y2="180"/><text class="chart-label" x="434" y="28">${esc(block.marker)}</text>`;
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="line-chart"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="chart-frame"><svg class="chart" viewBox="0 0 600 210" role="img" aria-label="${esc(block.heading)}">${grid}${target}${marker}<polyline class="chart-line" points="${points}"/>${dots}<text class="chart-text" x="40" y="24">${esc(block.unit ?? "")}</text></svg></div><div class="chart-key"><span class="key-item"><span class="key-line"></span>Measured</span><span class="key-item"><span class="key-target"></span>Target</span></div></article>`;
};

const renderHealth = (
  block: {
    readonly kind: "health";
    readonly heading: string;
    readonly items: ReadonlyArray<{
      name: string;
      metric: string;
      state: "good" | "watch";
      label?: string;
    }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const items = block.items
    .map(
      (item) =>
        `<li><span class="status-dot is-${item.state}"></span><span class="status-name">${prose(item.name)}</span><span class="status-metric">${prose(item.metric)}</span><span class="status-label is-${item.state}">${prose(item.label ?? item.state)}</span></li>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="health"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ul class="status-list">${items}</ul></article>`;
};

const renderDashTable = (
  block: {
    readonly kind: "dash-table";
    readonly heading: string;
    readonly rows: ReadonlyArray<{
      endpoint: string;
      req: string;
      p99: string;
      err: string;
      trend: string;
      trendTone: "good" | "watch";
    }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.rows
    .map(
      (row) =>
        `<tr><td>${prose(row.endpoint)}</td><td>${prose(row.req)}</td><td>${prose(row.p99)}</td><td>${prose(row.err)}</td><td class="delta-${row.trendTone}">${prose(row.trend)}</td></tr>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="dash-table"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="table-wrap"><table class="dash-table"><colgroup><col class="col-endpoint"><col class="col-req"><col class="col-p99"><col class="col-err"><col class="col-trend"></colgroup><thead><tr><th scope="col">Endpoint</th><th scope="col">Req/s</th><th scope="col">P99</th><th scope="col">Errors</th><th scope="col">Trend</th></tr></thead><tbody>${rows}</tbody></table></div></article>`;
};

const renderRecent = (
  block: {
    readonly kind: "recent";
    readonly heading: string;
    readonly items: ReadonlyArray<{
      time: string;
      title: string;
      text: string;
      pr?: string;
      href?: string;
    }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const items = block.items
    .map((item) => {
      const pr =
        item.pr === undefined
          ? ""
          : item.href === undefined
            ? ` <span class="change-pr">${prose(item.pr)}</span>`
            : ` <a class="change-pr" href="${esc(item.href)}">${prose(item.pr)}</a>`;
      return `<li><span class="rail-time">${prose(item.time)}</span><span class="rail-dot"></span><div class="rail-copy"><strong>${prose(item.title)}</strong><p>${prose(item.text)}${pr}</p></div></li>`;
    })
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="recent"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ul class="recent-rail">${items}</ul></article>`;
};

const renderCapacity = (
  block: {
    readonly kind: "capacity";
    readonly heading: string;
    readonly items: ReadonlyArray<{
      label: string;
      value: string;
      percent: number;
      meter: "cpu" | "db" | "queue";
    }>;
    readonly note?: string;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.items
    .map(
      (item) =>
        `<div class="meter-row"><div class="meter-head"><span class="meter-label">${prose(item.label)}</span><span class="meter-value">${prose(item.value)}</span></div><div class="meter-track"><span class="meter-fill meter-${item.meter}" style="width:${item.percent}%"></span></div></div>`,
    )
    .join("\n");
  const note =
    block.note === undefined || block.note.trim() === ""
      ? ""
      : `<p class="meter-note">${prose(block.note)}</p>`;
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="capacity"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="capacity">${rows}${note}</div></article>`;
};

const renderAlerts = (
  block: {
    readonly kind: "alerts";
    readonly heading: string;
    readonly items: ReadonlyArray<{ title: string; meta: string; state: "watch" | "resolved" }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const items = block.items
    .map(
      (item) =>
        `<li class="alert-item is-${item.state}"><span class="alert-dot"></span><div><div class="alert-title">${prose(item.title)}</div><div class="alert-meta">${prose(item.meta)}</div></div></li>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="alerts"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ul class="alert-list">${items}</ul></article>`;
};

const renderEvidenceCard = (evidence: EvidenceCard): string => {
  const head = `<div class="snippet-head"><code class="snippet-file">${prose(evidence.file)}</code><span class="snippet-lines is-${evidence.status}">${esc(evidence.status)}</span></div>`;
  switch (evidence.kind) {
    case "code":
      return `<aside class="story-evidence">${head}<pre class="snippet"><code>${highlightBlock(evidence.code, evidence.language ?? languageForPath(evidence.file))}</code></pre></aside>`;
    case "diff": {
      const lines = evidence.lines
        .map(
          (line) =>
            `<div class="diff-line ${line.kind}"><span class="marker">${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}</span>${esc(line.text)}</div>`,
        )
        .join("\n");
      return `<aside class="story-evidence">${head}<div class="diff">${lines}</div></aside>`;
    }
    case "trace": {
      const rows = evidence.rows
        .map(
          (row) =>
            `<div class="trace-row is-${row.kind}"><span class="trace-bar"></span><span class="trace-label">${prose(row.label)}</span><span class="trace-ms">${prose(row.ms)}</span>${row.note === undefined ? "" : `<span class="trace-note">${prose(row.note)}</span>`}</div>`,
        )
        .join("\n");
      return `<aside class="story-evidence">${head}<div class="trace"><div class="trace-head">Trace</div>${rows}</div></aside>`;
    }
    case "tests": {
      const lines = evidence.lines
        .map(
          (line) =>
            `<div class="test-line"><span class="test-mark">${line.pass ? "✓" : "×"}</span>${prose(line.text)}</div>`,
        )
        .join("\n");
      return `<aside class="story-evidence">${head}<div class="test-lines">${lines}</div></aside>`;
    }
    default: {
      const _exhaustive: never = evidence;
      return _exhaustive;
    }
  }
};

const renderSteps = (block: StepsBlock, index: number): string => {
  const heading =
    block.heading === undefined
      ? ""
      : `<div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div>`;
  const steps = block.items
    .map((step, ordinal) => {
      const chips =
        step.chips === undefined || step.chips.length === 0
          ? ""
          : `<div class="story-chips">${step.chips.map((chip) => `<span class="code-chip">${esc(chip)}</span>`).join("")}</div>`;
      return `<li class="story-step"><span class="story-num">${ordinal + 1}</span><div class="story-copy"><h3 class="story-title">${prose(step.title)}</h3><p class="story-text">${prose(step.text)}</p>${chips}</div>${renderEvidenceCard(step.evidence)}</li>`;
    })
    .join("\n");
  return `<article class="panel tone-measure" id="block-${index}" data-block="steps">${heading}<ol class="story-list">${steps}</ol></article>`;
};

const renderCheckFacts = (block: CheckFactsBlock, index: number): string => {
  const items = block.items
    .map((item) => {
      const rows = [
        ...(item.command === undefined
          ? []
          : `<div><dt>Command</dt><dd><pre class="cmd-code"><code>${highlightBlock(item.command, "bash")}</code></pre></dd></div>`),
        ...(item.result === undefined
          ? []
          : `<div><dt>Result</dt><dd>${prose(item.result)}</dd></div>`),
        ...(item.source === undefined
          ? []
          : `<div><dt>Source</dt><dd>${prose(item.source)}</dd></div>`),
      ].join("");
      return `<li><strong>${prose(item.text)}</strong>${item.detail === undefined ? "" : `<p>${prose(item.detail)}</p>`}<dl class="check-facts">${rows}</dl></li>`;
    })
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="check-facts"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ul class="checks">${items}</ul></article>`;
};

const renderAnnotations = (block: AnnotationsBlock, index: number): string => {
  const files = block.files
    .map((file) => {
      const lines = file.lines
        .map((line) => {
          const note =
            line.note === undefined
              ? ""
              : `<div class="annot-note"><span class="note-q">${prose(line.note.label)}</span> ${prose(line.note.text)}</div>`;
          return `<div class="annot-line is-${line.kind}"><span class="marker">${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}</span><code>${esc(line.text)}</code>${note}</div>`;
        })
        .join("\n");
      return `<div class="annot-source"><div class="annot-source-head"><code class="code-chip">${prose(file.path)}</code><span class="snippet-lines is-${file.status}">${esc(file.status)}</span></div><div class="annot-diff">${lines}</div></div>`;
    })
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="annotations"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="annot-sources">${files}</div></article>`;
};

const renderTriggers = (
  block: {
    readonly kind: "triggers";
    readonly heading: string;
    readonly items: ReadonlyArray<string>;
    readonly note?: string;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const items = block.items
    .map(
      (item) =>
        `<div class="trigger-row"><span class="trigger-mark">!</span><span>${prose(item)}</span></div>`,
    )
    .join("\n");
  const note =
    block.note === undefined || block.note.trim() === ""
      ? ""
      : `<p class="trigger-note">${prose(block.note)}</p>`;
  return `<article class="panel${toneOf(block.tone ?? "question")}" id="block-${index}" data-block="triggers"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="trigger-list">${items}</div>${note}</article>`;
};

const renderFacts = (
  block: {
    readonly kind: "facts";
    readonly heading: string;
    readonly items: ReadonlyArray<{ label: string; value: string }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.items
    .map((item) => `<div><dt>${prose(item.label)}</dt><dd>${prose(item.value)}</dd></div>`)
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="facts"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><dl class="glance-facts">${rows}</dl></article>`;
};

const renderRollback = (block: RollbackBlock, index: number): string => {
  const steps = block.items
    .map((item, ordinal) => {
      const warning =
        item.warning === undefined || item.warning.trim() === ""
          ? ""
          : `<div class="run-warning">${prose(item.warning)}</div>`;
      const command =
        item.command === undefined
          ? ""
          : `<div class="cmd-block"><div class="cmd-head">${prose(item.command.label)}</div><pre class="cmd-code"><code>${highlightBlock(item.command.code, "bash")}</code></pre></div>`;
      const verify =
        item.verify === undefined || item.verify.trim() === ""
          ? ""
          : `<p class="run-verify"><span class="badge">✓</span> Verify. ${prose(item.verify)}</p>`;
      return `<li class="run-step"><span class="run-num">${ordinal + 1}</span><div class="run-body"><h3 class="run-title">${prose(item.title)}</h3><p class="run-text">${prose(item.text)}</p>${warning}${command}${verify}</div></li>`;
    })
    .join("\n");
  return `<article class="panel${toneOf(block.tone ?? "measure")}" id="block-${index}" data-block="rollback"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ol class="run-list">${steps}</ol></article>`;
};

const renderVerifyTable = (
  block: {
    readonly kind: "verify-table";
    readonly heading: string;
    readonly rows: ReadonlyArray<{ signal: string; target: string; window: string }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.rows
    .map(
      (row) =>
        `<tr><td>${prose(row.signal)}</td><td class="target-cell">${prose(row.target)}</td><td>${prose(row.window)}</td></tr>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="verify-table"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><div class="verify-table-wrap"><table class="verify-table"><colgroup><col class="col-signal" style="width:34%"><col class="col-target" style="width:34%"><col class="col-window" style="width:32%"></colgroup><thead><tr><th scope="col">Signal</th><th scope="col">Target</th><th scope="col">Window</th></tr></thead><tbody>${rows}</tbody></table></div></article>`;
};

const renderEscalation = (
  block: {
    readonly kind: "escalation";
    readonly heading: string;
    readonly items: ReadonlyArray<{ time: string; target: string; text: string }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.items
    .map(
      (item) =>
        `<li><span class="ladder-time">${prose(item.time)}</span><span class="ladder-dot"></span><div class="ladder-copy"><strong>${prose(item.target)}</strong><p>${prose(item.text)}</p></div></li>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone)}" id="block-${index}" data-block="escalation"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ol class="esc-ladder">${rows}</ol></article>`;
};

const renderTickets = (
  block: {
    readonly kind: "tickets";
    readonly heading: string;
    readonly items: ReadonlyArray<{ id: string; title: string; text: string; state?: string }>;
    readonly tone?: LayoutTone;
  },
  index: number,
): string => {
  const rows = block.items
    .map(
      (item) =>
        `<li><div class="ticket-top"><span class="ticket-id">${prose(item.id)}</span><span class="ticket-state">${prose(item.state ?? "Open")}</span></div><strong>${prose(item.title)}</strong><p>${prose(item.text)}</p></li>`,
    )
    .join("\n");
  return `<article class="panel${toneOf(block.tone ?? "action")}" id="block-${index}" data-block="tickets"><div class="panel-head"><span class="panel-index">${zeroPad(index)}</span><h2 class="panel-title">${prose(block.heading)}</h2></div><ul class="follow-tickets">${rows}</ul></article>`;
};

const mapNodes = (nodes: ReadonlyArray<MapNode>): string =>
  nodes
    .map(
      (node) =>
        `<div class="map-node${mapToneOf(node.tone)}"><span class="map-node-icon" aria-hidden="true">${esc(node.icon ?? "•")}</span><div class="map-node-text"><strong>${prose(node.title)}</strong>${node.subtitle === undefined ? "" : `<small>${prose(node.subtitle)}</small>`}</div></div>`,
    )
    .join("\n");

const renderMap = (block: MapBlock, index: number): string => {
  const phases =
    block.phases === undefined
      ? ""
      : `<div class="map-phases">${block.phases.map((phase) => `<div class="map-phase${mapToneOf(phase.tone)}"><span>${prose(phase.label)}</span></div>`).join("")}</div>`;
  const blocks = block.blocks
    .map((container) => {
      const nodes = container.nodes === undefined ? "" : mapNodes(container.nodes);
      const subs =
        container.subblocks === undefined
          ? ""
          : container.subblocks
              .map(
                (sub) =>
                  `<div class="map-subblock"><span class="map-subblock-label">${prose(sub.label)}</span>${mapNodes(sub.nodes)}</div>`,
              )
              .join("\n");
      return `<div class="map-block${mapToneOf(container.tone)}${container.dashed === true ? " is-dashed" : ""}" data-block="${esc(container.label)}" style="position:relative;left:auto;top:auto;margin:0 0 16px"><span class="map-block-label">${prose(container.label)}</span>${nodes}${subs}</div>`;
    })
    .join("\n");
  const edges =
    block.edges === undefined
      ? ""
      : `<div class="map-edge-list">${block.edges.map((edge) => `<span class="map-edge${mapToneOf(edge.tone)}${edge.dashed === true ? " is-dashed" : ""}" style="position:relative;left:auto;top:auto;transform:none">${prose(edge.from)} → ${prose(edge.to)}${edge.label === undefined ? "" : ` · ${prose(edge.label)}`}</span>`).join("\n")}</div>`;
  const legend =
    block.legend === undefined
      ? ""
      : `<div class="map-legend"><h2>Legend</h2><ul class="map-legend-items">${block.legend.map((item) => `<li class="${mapToneOf(item.tone).trim()}"><span class="map-legend-swatch${mapToneOf(item.tone)}"></span>${prose(item.label)}</li>`).join("")}</ul></div>`;
  return `<section class="block-section" id="block-${index}" data-block="map">${phases}<div class="map-blocks">${blocks}</div>${edges}${legend}</section>`;
};

const renderBlock = (
  block: AnyBlock,
  index: number,
  warnings: Array<Diagnostic>,
): Outcome<string> => {
  switch (block.kind) {
    case "prose":
      return renderProse(block, index, warnings);
    case "panel":
      return renderPanel(block, index, warnings);
    case "table":
      return succeed(renderTable(block, index));
    case "checks":
      return succeed(renderChecks(block, index));
    case "timeline":
      return succeed(renderTimeline(block, index));
    case "sources":
      return succeed(renderSources(block, index));
    case "metrics":
      return succeed(renderMetrics(block, index));
    case "chart":
      return succeed(renderChart(block, index));
    case "diff":
      return succeed(renderDiff(block, index));
    case "options":
      return succeed(renderOptions(block, index));
    case "matrix":
      return succeed(renderMatrix(block, index));
    case "scope":
      return succeed(renderScope(block, index));
    case "gantt":
      return succeed(renderGantt(block, index));
    case "phases":
      return succeed(renderPhases(block, index));
    case "measure-table":
      return succeed(renderMeasureTable(block, index));
    case "gate":
      return succeed(renderGate(block, index));
    case "kpis":
      return succeed(renderKpis(block, index));
    case "line-chart":
      return succeed(renderLineChart(block, index));
    case "health":
      return succeed(renderHealth(block, index));
    case "dash-table":
      return succeed(renderDashTable(block, index));
    case "recent":
      return succeed(renderRecent(block, index));
    case "capacity":
      return succeed(renderCapacity(block, index));
    case "alerts":
      return succeed(renderAlerts(block, index));
    case "steps":
      return succeed(renderSteps(block, index));
    case "check-facts":
      return succeed(renderCheckFacts(block, index));
    case "annotations":
      return succeed(renderAnnotations(block, index));
    case "triggers":
      return succeed(renderTriggers(block, index));
    case "facts":
      return succeed(renderFacts(block, index));
    case "rollback":
      return succeed(renderRollback(block, index));
    case "verify-table":
      return succeed(renderVerifyTable(block, index));
    case "escalation":
      return succeed(renderEscalation(block, index));
    case "tickets":
      return succeed(renderTickets(block, index));
    case "map":
      return succeed(renderMap(block, index));
    default: {
      const _exhaustive: never = block;
      return _exhaustive;
    }
  }
};

const KIT_OF: Record<LayoutDocument["layout"], KitId> = {
  map: "map",
  explainer: "explainer",
  comparison: "comparison",
  "pr-story": "pr-story",
  plan: "plan",
  dashboard: "dashboard",
  runbook: "runbook",
};

const OVERVIEW_LABEL: Record<LayoutDocument["layout"], string> = {
  map: "Overview",
  explainer: "Answer",
  comparison: "Recommendation",
  "pr-story": "Overview",
  plan: "Goal",
  dashboard: "Overview",
  runbook: "Runbook",
};

export const layoutPlan = (doc: LayoutDocument): Outcome<CanvasPlan> => {
  const warnings: Array<Diagnostic> = [];
  const parts: Array<string> = [];

  if (doc.lead !== undefined) {
    parts.push(
      `<section class="answer"><p class="summary-label"><span class="kicker-mark" aria-hidden="true"></span>${OVERVIEW_LABEL[doc.layout]}</p><p class="answer-lead">${linkRfcsInText(doc.lead)}</p></section>`,
    );
  }
  if (doc.meta !== undefined) {
    const items = doc.meta
      .map(
        (item) =>
          `<div class="meta-item"><dt class="meta-key">${prose(item.label)}</dt><dd class="meta-value">${prose(item.value)}</dd></div>`,
      )
      .join("\n");
    parts.push(`<dl class="decision-meta">${items}</dl>`);
  }

  for (const [index, block] of doc.blocks.entries()) {
    const rendered = renderBlock(block as AnyBlock, index + 1, warnings);
    if (rendered._tag === "Failure") return rendered;
    parts.push(rendered.success);
  }

  const body = `<article class="spectre-${doc.layout}">${parts.join("\n")}</article>`;
  const plan = canvasPlan({
    title: doc.title,
    body,
    toc: headings(body),
    warnings,
    styles: [kitRules(KIT_OF[doc.layout])],
  });
  return succeed(plan);
};
