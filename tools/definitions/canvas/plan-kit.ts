import { TOKEN_CSS } from "./design";

export const PLAN_KIT_PATH = "vendor/spectre-plan.css";

const PLAN_RULES = `
main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-plan { --tone: var(--accent); display: flex; flex-direction: column; gap: 24px; }
.spectre-plan .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-plan .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-plan .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-plan .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-plan .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-plan .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-plan .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-plan .tone-good { --tone: var(--feature); }
.spectre-plan .tone-measure { --tone: var(--decision); }
.spectre-plan .tone-question { --tone: var(--gotcha); }
.spectre-plan .tone-source { --tone: var(--lesson); }
.spectre-plan .tone-action { --tone: var(--feature); }
.spectre-plan .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-plan .panel { grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-plan .span-7 { grid-column: span 7; }
.spectre-plan .span-5 { grid-column: span 5; }
.spectre-plan .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-plan .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-plan .panel-title { flex: 1; min-width: 0; }
.spectre-plan .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-plan .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-plan .panel-info:hover, .spectre-plan .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-plan .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-plan .panel-info:hover::after, .spectre-plan .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-plan .gantt { display: grid; gap: 6px; }
.spectre-plan .gantt-head, .spectre-plan .gantt-row { display: grid; grid-template-columns: 170px repeat(5, minmax(0, 1fr)); gap: 6px; align-items: center; min-width: 0; }
.spectre-plan .gantt-head { padding: 0 0 6px; color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-plan .gantt-head span:not(.gantt-label) { text-align: center; padding: 4px 0; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); }
.spectre-plan .gantt-label { color: var(--muted); font: 700 0.68rem/1.3 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-plan .gantt-row { padding: 4px 0; }
.spectre-plan .gantt-slot { min-width: 0; }
.spectre-plan .gantt-p1 .gantt-bar { --bar-tone: var(--decision); }
.spectre-plan .gantt-p2 .gantt-bar { --bar-tone: var(--feature); }
.spectre-plan .gantt-p3 .gantt-bar { --bar-tone: var(--lesson); }
.spectre-plan .gantt-p1 .gantt-slot { grid-column: 2 / span 2; }
.spectre-plan .gantt-p2 .gantt-slot { grid-column: 3 / span 2; }
.spectre-plan .gantt-p3 .gantt-slot { grid-column: 5 / span 2; }
.spectre-plan .gantt-row { grid-column: 1 / -1; }
.spectre-plan .gantt-row > .gantt-label { grid-column: 1; }
.spectre-plan .gantt-row > .gantt-slot { grid-column: 2 / span 2; }
.spectre-plan .gantt-row.gantt-p2 > .gantt-slot { grid-column: 3 / span 2; }
.spectre-plan .gantt-row.gantt-p3 > .gantt-slot { grid-column: 5 / span 2; }
.spectre-plan .gantt-bar { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 7px 10px; border: 1px solid color-mix(in srgb, var(--bar-tone) 42%, var(--border)); border-radius: 8px; background: color-mix(in srgb, var(--bar-tone) 10%, var(--surface)); color: var(--fg); font: 600 0.72rem/1.35 var(--mono); overflow-wrap: anywhere; }
.spectre-plan .gantt-bar::before { content: ""; flex: none; width: 7px; height: 7px; border-radius: 999px; background: var(--bar-tone); }
.spectre-plan .gantt-gates { grid-column: 2 / -1; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.spectre-plan .gantt-gate { display: inline-flex; align-items: center; justify-content: center; padding: 4px 8px; border: 1px dashed color-mix(in srgb, var(--decision) 45%, var(--border)); border-radius: 8px; background: color-mix(in srgb, var(--decision) 6%, var(--bg)); color: var(--fg); font: 600 0.68rem/1.3 var(--mono); text-align: center; overflow-wrap: anywhere; }
.spectre-plan .gantt-gates .gate-1 { grid-column: 2; }
.spectre-plan .gantt-gates .gate-2 { grid-column: 4; }
.spectre-plan .gantt-note { margin: 10px 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
.spectre-plan .phases { display: grid; gap: 12px; }
.spectre-plan .phase-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-plan .phase-card { display: grid; grid-template-rows: auto auto 1fr auto; gap: 12px; min-width: 0; padding: 16px 18px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); border-radius: 14px; background: var(--surface); }
.spectre-plan .phase-head { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.spectre-plan .phase-kicker { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.spectre-plan .phase-index, .spectre-plan .phase-window { display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; white-space: nowrap; }
.spectre-plan .phase-head h3 { margin: 0; font-size: 1.25rem; line-height: 1.25; }
.spectre-plan .phase-goal { margin: 0; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-plan .phase-list { list-style: none; display: grid; gap: 8px; margin: 0; padding: 0; }
.spectre-plan .phase-list li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; align-items: start; color: var(--fg); font-size: 0.78rem; line-height: 1.45; }
.spectre-plan .phase-list li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: 1px; border-radius: 5px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.64rem/1 var(--mono); }
.spectre-plan .phase-exit { margin: 0; padding-top: 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.76rem; line-height: 1.5; }
.spectre-plan .phase-exit strong { color: var(--fg); }
.spectre-plan .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.spectre-plan .metric { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-plan .metric-label { color: var(--muted); font: 600 0.66rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-plan .metric-value { color: var(--fg); font: 650 1.05rem/1.2 var(--mono); }
.spectre-plan .metric-delta { color: var(--tone); font: 600 0.7rem/1.3 var(--mono); }
.spectre-plan .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-plan .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-plan .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-plan .numbered-copy { min-width: 0; }
.spectre-plan .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-plan .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-plan .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-plan .subsection-title { display: flex; align-items: center; gap: 8px; margin: 18px 0 12px; padding-top: 16px; border-top: 1px solid var(--border); color: var(--fg); font: 650 0.95rem/1.3 var(--font); }
.spectre-plan .subsection-title::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 999px; background: var(--tone); }
.spectre-plan .gate-badge { display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.66rem/1.2 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; white-space: nowrap; }
.spectre-plan .gate-when { color: var(--muted); font: 600 0.68rem/1.3 var(--mono); }
.spectre-plan .gate-option-footer { margin: 10px 0 0; padding-top: 10px; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
.spectre-plan .gate-option-footer strong { color: var(--fg); }
.spectre-plan .gate-ticket { overflow: hidden; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); border-radius: 10px; background: var(--bg); }
.spectre-plan .gate-ticket-band { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-bottom: 1px solid var(--border); background: var(--surface); }
.spectre-plan .gate-ticket-body { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 14px; align-items: center; padding: 12px; }
.spectre-plan .gate-date-block { display: grid; gap: 2px; padding-right: 14px; border-right: 1px solid var(--border); }
.spectre-plan .gate-big-date { color: var(--tone); font: 700 1.4rem/1.1 var(--mono); }
.spectre-plan .gate-time { color: var(--muted); font: 600 0.68rem/1.2 var(--mono); }
.spectre-plan .gate-ticket-copy strong { display: block; color: var(--fg); font-size: 0.86rem; }
.spectre-plan .gate-ticket-copy p { margin: 3px 0 7px; color: var(--muted); font-size: 0.78rem; line-height: 1.45; }
.spectre-plan .gate-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.spectre-plan .gate-chip { display: inline-flex; padding: 2px 6px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.64rem/1.3 var(--mono); }
.spectre-plan .gate-ticket .gate-option-footer { margin: 0; padding: 0 12px 12px; border-top: 0; }
.spectre-plan .measure-table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-plan table.measure-table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 560px; font-size: 0.78rem; }
.spectre-plan table.measure-table col.col-signal { width: 24%; }
.spectre-plan table.measure-table col.col-rule { width: 44%; }
.spectre-plan table.measure-table col.col-dest { width: 32%; }
.spectre-plan table.measure-table th, .spectre-plan table.measure-table td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-plan table.measure-table thead th { background: var(--surface); color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-plan table.measure-table tbody tr:last-child td { border-bottom: 0; }
.spectre-plan table.measure-table td { color: var(--muted); line-height: 1.45; }
.spectre-plan table.measure-table td:first-child { color: var(--fg); font-weight: 600; }
.spectre-plan .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-plan .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-plan .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-plan .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-plan .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-plan .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-plan .checks code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-plan .commit-link { overflow-wrap: anywhere; }
@media (max-width: 980px) {
  .spectre-plan .span-7, .spectre-plan .span-5 { grid-column: span 12; }
  .spectre-plan .phase-grid { grid-template-columns: 1fr; }
  .spectre-plan .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-plan .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-plan .gantt-head, .spectre-plan .gantt-row { grid-template-columns: 130px repeat(5, minmax(0, 1fr)); }
}`;

export const PLAN_KIT_CSS = `${TOKEN_CSS}\n${PLAN_RULES}\n`;
