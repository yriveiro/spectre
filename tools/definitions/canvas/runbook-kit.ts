import { TOKEN_CSS } from "./design";

export const RUNBOOK_KIT_PATH = "vendor/spectre-runbook.css";

const RUNBOOK_RULES = `
main { max-width: 1160px; }
.page-header .header-inner, .page-footer { max-width: 1160px; }
.spectre-runbook { --tone: var(--accent); display: flex; flex-direction: column; gap: 24px; }
.spectre-runbook .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-runbook .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-runbook .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-runbook .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-runbook .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-runbook .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-runbook .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-runbook .tone-good { --tone: var(--feature); }
.spectre-runbook .tone-measure { --tone: var(--decision); }
.spectre-runbook .tone-question { --tone: var(--gotcha); }
.spectre-runbook .tone-source { --tone: var(--lesson); }
.spectre-runbook .tone-action { --tone: var(--feature); }
.spectre-runbook .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-runbook .panel { grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-runbook .span-7 { grid-column: span 7; }
.spectre-runbook .span-5 { grid-column: span 5; }
.spectre-runbook .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-runbook .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-runbook .panel-title { flex: 1; min-width: 0; }
.spectre-runbook .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-runbook .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-runbook .panel-info:hover, .spectre-runbook .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-runbook .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-runbook .panel-info:hover::after, .spectre-runbook .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-runbook .trigger-list { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-runbook .trigger-list li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; align-items: start; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-runbook .trigger-list strong { color: var(--fg); }
.spectre-runbook .trigger-mark { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-runbook .trigger-note { margin: 12px 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
.spectre-runbook .glance-facts { display: grid; gap: 8px; margin: 0; }
.spectre-runbook .glance-facts div { display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 10px; align-items: baseline; padding: 8px 0; border-bottom: 1px solid var(--border); }
.spectre-runbook .glance-facts div:first-child { padding-top: 0; }
.spectre-runbook .glance-facts div:last-child { border-bottom: 0; padding-bottom: 0; }
.spectre-runbook .glance-facts dt { color: var(--muted); font: 700 0.64rem/1.4 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-runbook .glance-facts dd { margin: 0; color: var(--fg); font-size: 0.82rem; line-height: 1.45; overflow-wrap: anywhere; }
.spectre-runbook .glance-facts code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .run-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .run-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 16px; align-items: start; position: relative; padding: 16px 0; min-width: 0; }
.spectre-runbook .run-step:first-child { padding-top: 0; }
.spectre-runbook .run-step:last-child { padding-bottom: 0; }
.spectre-runbook .run-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 52px; bottom: -6px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-runbook .run-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-runbook .run-body { display: grid; gap: 10px; min-width: 0; }
.spectre-runbook .run-title { color: var(--fg); font: 650 1rem/1.3 var(--font); }
.spectre-runbook .run-text { margin: 0; color: var(--muted); font-size: 0.84rem; line-height: 1.55; }
.spectre-runbook .run-warning { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 8px 10px; border: 1px dashed color-mix(in srgb, var(--cortex) 45%, var(--border)); border-radius: 8px; background: color-mix(in srgb, var(--cortex) 6%, var(--bg)); color: var(--muted); font-size: 0.78rem; line-height: 1.45; }
.spectre-runbook .run-warning::before { content: "!"; flex: none; color: var(--cortex); font: 700 0.72rem/1.45 var(--mono); }
.spectre-runbook .cmd-block { overflow: hidden; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-runbook .cmd-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); }
.spectre-runbook pre.cmd-code { margin: 0; padding: 10px 12px; overflow-x: auto; border-radius: 0; background: none; color: var(--fg); font: 500 0.78rem/1.55 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-runbook pre.cmd-code code { padding: 0; background: none; font: inherit; }
.spectre-runbook .run-verify { display: flex; align-items: flex-start; gap: 8px; margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-runbook .run-verify::before { content: "✓"; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: 1px; border-radius: 5px; border: 1px solid color-mix(in srgb, var(--feature) 42%, var(--border)); background: color-mix(in srgb, var(--feature) 8%, var(--surface)); color: var(--feature); font: 700 0.64rem/1 var(--mono); }
.spectre-runbook .run-verify strong { color: var(--fg); }
.spectre-runbook .run-verify code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-runbook .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-runbook .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-runbook .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-runbook .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-runbook .checks code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-runbook .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-runbook .numbered-copy { min-width: 0; }
.spectre-runbook .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-runbook .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-runbook .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-runbook .commit-link { overflow-wrap: anywhere; }
.spectre-runbook .verify-table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-runbook table.verify-table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 420px; font-size: 0.78rem; }
.spectre-runbook table.verify-table col.col-signal { width: 34%; }
.spectre-runbook table.verify-table col.col-target { width: 34%; }
.spectre-runbook table.verify-table col.col-window { width: 32%; }
.spectre-runbook table.verify-table th, .spectre-runbook table.verify-table td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-runbook table.verify-table thead th { background: var(--surface); color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-runbook table.verify-table tbody tr:last-child td { border-bottom: 0; }
.spectre-runbook table.verify-table td { color: var(--muted); line-height: 1.45; }
.spectre-runbook table.verify-table td:first-child { color: var(--fg); font-weight: 600; }
.spectre-runbook table.verify-table td:nth-child(2) { color: var(--tone); font: 650 0.78rem/1.45 var(--mono); }
.spectre-runbook .esc-ladder { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .esc-ladder li { display: grid; grid-template-columns: 76px 12px minmax(0, 1fr); gap: 8px; align-items: start; position: relative; padding: 10px 0; }
.spectre-runbook .esc-ladder li:first-child { padding-top: 0; }
.spectre-runbook .esc-ladder li:last-child { padding-bottom: 0; }
.spectre-runbook .esc-ladder li:not(:last-child)::before { content: ""; position: absolute; left: 89px; top: 22px; bottom: -4px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-runbook .ladder-time { color: var(--tone); font: 700 0.64rem/1.5 var(--mono); white-space: nowrap; }
.spectre-runbook .ladder-dot { width: 10px; height: 10px; margin: 4px auto 0; border-radius: 999px; border: 2px solid var(--tone); background: var(--bg); }
.spectre-runbook .ladder-copy strong { display: block; color: var(--fg); font-size: 0.82rem; line-height: 1.35; }
.spectre-runbook .ladder-copy p { margin: 2px 0 0; color: var(--muted); font-size: 0.75rem; line-height: 1.45; }
.spectre-runbook .follow-tickets { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .follow-tickets li { display: grid; gap: 3px; padding: 10px 0; border-bottom: 1px solid var(--border); }
.spectre-runbook .follow-tickets li:first-child { padding-top: 0; }
.spectre-runbook .follow-tickets li:last-child { border-bottom: 0; padding-bottom: 0; }
.spectre-runbook .ticket-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.spectre-runbook .ticket-id { color: var(--tone); font: 700 0.66rem/1.2 var(--mono); letter-spacing: 0.04em; }
.spectre-runbook .ticket-state { display: inline-flex; padding: 1px 6px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.64rem/1.3 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-runbook .follow-tickets strong { color: var(--fg); font-size: 0.8rem; line-height: 1.35; }
.spectre-runbook .follow-tickets p { margin: 0; color: var(--muted); font-size: 0.74rem; line-height: 1.45; }
@media (max-width: 980px) {
  .spectre-runbook .span-7, .spectre-runbook .span-5 { grid-column: span 12; }
  .spectre-runbook .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}`;

export const RUNBOOK_KIT_CSS = `${TOKEN_CSS}\n${RUNBOOK_RULES}\n`;
