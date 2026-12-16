import { TOKEN_CSS } from "./design";

export const DASHBOARD_KIT_PATH = "vendor/spectre-dashboard.css";

const DASHBOARD_RULES = `
main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-dashboard { --tone: var(--accent); display: flex; flex-direction: column; gap: 24px; }
.spectre-dashboard .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-dashboard .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-dashboard .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-dashboard .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-dashboard .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-dashboard .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-dashboard .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-dashboard .tone-good { --tone: var(--feature); }
.spectre-dashboard .tone-measure { --tone: var(--decision); }
.spectre-dashboard .tone-question { --tone: var(--gotcha); }
.spectre-dashboard .tone-source { --tone: var(--lesson); }
.spectre-dashboard .tone-action { --tone: var(--feature); }
.spectre-dashboard .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.spectre-dashboard .kpi { display: grid; gap: 4px; min-width: 0; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.spectre-dashboard .kpi-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.spectre-dashboard .kpi-label { color: var(--muted); font: 600 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-dashboard .kpi-value { color: var(--fg); font: 650 1.45rem/1.15 var(--mono); }
.spectre-dashboard .kpi-delta { color: var(--tone); font: 600 0.72rem/1.25 var(--mono); }
.spectre-dashboard .spark { width: 64px; height: 22px; flex: none; overflow: visible; }
.spectre-dashboard .spark polyline { fill: none; stroke: var(--tone); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.spectre-dashboard .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-dashboard .panel { grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-dashboard .span-7 { grid-column: span 7; }
.spectre-dashboard .span-5 { grid-column: span 5; }
.spectre-dashboard .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-dashboard .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-dashboard .panel-title { flex: 1; min-width: 0; }
.spectre-dashboard .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-dashboard .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-dashboard .panel-info:hover, .spectre-dashboard .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-dashboard .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-dashboard .panel-info:hover::after, .spectre-dashboard .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-dashboard .chart-frame { padding: 10px 10px 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-dashboard svg.chart { display: block; width: 100%; height: auto; }
.spectre-dashboard .chart-grid { stroke: var(--border); stroke-width: 1; }
.spectre-dashboard .chart-target { stroke: var(--feature); stroke-width: 1.5; stroke-dasharray: 4 4; }
.spectre-dashboard .chart-marker { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 2 4; }
.spectre-dashboard .chart-line { fill: none; stroke: var(--tone); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.spectre-dashboard .chart-dot { fill: var(--tone); }
.spectre-dashboard .chart-text { fill: var(--muted); font: 600 11px/1 var(--mono); }
.spectre-dashboard .chart-label { fill: var(--fg); font: 600 11px/1 var(--mono); }
.spectre-dashboard .chart-key { display: flex; flex-wrap: wrap; gap: 16px; margin: 6px 0 0; padding-top: 8px; border-top: 1px solid var(--border); color: var(--muted); font: 500 0.78rem/1.3 var(--font); }
.spectre-dashboard .key-line { display: inline-block; width: 18px; height: 0; margin-right: 6px; border-top: 2px solid var(--tone); vertical-align: middle; }
.spectre-dashboard .key-target { border-top: 2px dashed var(--feature); }
.spectre-dashboard .status-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-dashboard .status-list li { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto auto; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 0.8rem; }
.spectre-dashboard .status-list li:first-child { padding-top: 0; }
.spectre-dashboard .status-list li:last-child { border-bottom: 0; padding-bottom: 0; }
.spectre-dashboard .status-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--muted); }
.spectre-dashboard .status-dot.is-good { background: var(--feature); }
.spectre-dashboard .status-dot.is-watch { background: var(--cortex); }
.spectre-dashboard .status-name { color: var(--fg); font-weight: 600; overflow-wrap: anywhere; }
.spectre-dashboard .status-metric { color: var(--muted); font: 600 0.72rem/1.3 var(--mono); white-space: nowrap; }
.spectre-dashboard .status-label { color: var(--muted); font: 700 0.64rem/1.2 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-dashboard .status-label.is-watch { color: var(--cortex); }
.spectre-dashboard .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-dashboard table.dash-table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 520px; font-size: 0.78rem; }
.spectre-dashboard table.dash-table col.col-endpoint { width: 34%; }
.spectre-dashboard table.dash-table col.col-req { width: 16%; }
.spectre-dashboard table.dash-table col.col-p99 { width: 16%; }
.spectre-dashboard table.dash-table col.col-err { width: 16%; }
.spectre-dashboard table.dash-table col.col-trend { width: 18%; }
.spectre-dashboard table.dash-table th, .spectre-dashboard table.dash-table td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-dashboard table.dash-table thead th { background: var(--surface); color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-dashboard table.dash-table tbody tr:last-child td { border-bottom: 0; }
.spectre-dashboard table.dash-table td { color: var(--muted); line-height: 1.45; }
.spectre-dashboard table.dash-table td:first-child { color: var(--fg); font: 600 0.74rem/1.4 var(--mono); overflow-wrap: anywhere; }
.spectre-dashboard .delta-good { color: var(--feature); font-weight: 600; }
.spectre-dashboard .delta-watch { color: var(--cortex); font-weight: 600; }
.spectre-dashboard .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-dashboard .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-dashboard .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-dashboard .numbered-copy { min-width: 0; }
.spectre-dashboard .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-dashboard .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-dashboard .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-dashboard .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-dashboard .capacity { display: grid; gap: 14px; }
.spectre-dashboard .meter-row { display: grid; gap: 6px; }
.spectre-dashboard .meter-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.spectre-dashboard .meter-label { color: var(--fg); font-size: 0.82rem; font-weight: 600; }
.spectre-dashboard .meter-value { color: var(--muted); font: 600 0.72rem/1.3 var(--mono); }
.spectre-dashboard .meter-track { height: 10px; border-radius: 999px; background: var(--surface-alt); overflow: hidden; }
.spectre-dashboard .meter-fill { height: 100%; border-radius: 999px; background: var(--tone); }
.spectre-dashboard .meter-cpu { width: 42%; }
.spectre-dashboard .meter-db { width: 61%; }
.spectre-dashboard .meter-queue { width: 18%; }
.spectre-dashboard .meter-note { margin: 12px 0 0; color: var(--muted); font-size: 0.74rem; line-height: 1.45; }
.spectre-dashboard .alert-list { list-style: none; display: grid; gap: 8px; margin: 0; padding: 0; }
.spectre-dashboard .alert-item { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; align-items: start; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-dashboard .alert-dot { width: 10px; height: 10px; margin-top: 3px; border-radius: 999px; background: var(--feature); }
.spectre-dashboard .alert-item.is-watch .alert-dot { background: var(--cortex); }
.spectre-dashboard .change-pr { color: var(--fg); font-weight: 600; }
.spectre-dashboard .alert-title { display: block; color: var(--fg); font-size: 0.82rem; font-weight: 600; line-height: 1.4; }
.spectre-dashboard .alert-meta { margin: 3px 0 0; color: var(--muted); font-size: 0.74rem; line-height: 1.45; }
.spectre-dashboard .commit-link { overflow-wrap: anywhere; }
.spectre-dashboard .recent-rail { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-dashboard .recent-rail li { display: grid; grid-template-columns: 72px 12px minmax(0, 1fr); gap: 8px; align-items: start; position: relative; padding: 10px 0; }
.spectre-dashboard .recent-rail li:first-child { padding-top: 0; }
.spectre-dashboard .recent-rail li:last-child { padding-bottom: 0; }
.spectre-dashboard .recent-rail li:not(:last-child)::before { content: ""; position: absolute; left: 85px; top: 20px; bottom: -4px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-dashboard .rail-time { color: var(--tone); font: 700 0.66rem/1.5 var(--mono); white-space: nowrap; }
.spectre-dashboard .rail-dot { width: 10px; height: 10px; margin: 4px auto 0; border-radius: 999px; border: 2px solid var(--tone); background: var(--bg); }
.spectre-dashboard .rail-copy strong { display: block; color: var(--fg); font-size: 0.82rem; line-height: 1.4; }
.spectre-dashboard .rail-copy p { margin: 2px 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
@media (max-width: 980px) {
  .spectre-dashboard .span-7, .spectre-dashboard .span-5 { grid-column: span 12; }
  .spectre-dashboard .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-dashboard .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}`;

export const DASHBOARD_KIT_CSS = `${TOKEN_CSS}\n${DASHBOARD_RULES}\n`;
