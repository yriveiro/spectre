import { TOKEN_CSS } from "./design";

export const COMPARISON_KIT_PATH = "vendor/spectre-comparison.css";

const COMPARISON_RULES = `main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-comparison {
  --tone: var(--accent);
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spectre-comparison .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-comparison .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-comparison .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-comparison .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-comparison .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-comparison .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-comparison .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-comparison .options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-comparison .option-card { --tone: var(--accent); display: grid; grid-template-rows: auto auto auto 1fr auto; gap: 12px; padding: 16px 18px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); border-radius: 14px; background: var(--surface); }
.spectre-comparison .option-card > * { min-width: 0; }
.spectre-comparison .option-head { display: flex; flex-direction: column; gap: 10px; padding-bottom: 12px; margin-bottom: 2px; border-bottom: 1px solid var(--border); }
.spectre-comparison .option-kicker { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; }
.spectre-comparison .option-index { font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-comparison .option-head h2 { margin: 0; font-size: 1.3rem; line-height: 1.25; }
.spectre-comparison .option-badge { padding: 2px 8px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.68rem/1.2 var(--mono); white-space: nowrap; }
.spectre-comparison .option-summary { margin: 0; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-comparison .stat-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; padding: 10px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.spectre-comparison .stat-cell { display: grid; gap: 5px; justify-items: start; min-width: 0; }
.spectre-comparison .stat-label { color: var(--muted); font: 600 0.66rem/1.2 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-comparison .level-bars { display: inline-flex; flex: none; gap: 3px; }
.spectre-comparison .level-bars span { width: 9px; height: 9px; border-radius: 2px; border: 1px solid var(--border); background: transparent; }
.spectre-comparison .level-bars span.is-on { background: var(--tone); border-color: var(--tone); }
.spectre-comparison .pros-cons { list-style: none; display: grid; gap: 6px; margin: 0; padding: 0; }
.spectre-comparison .pros-cons li { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 8px; font-size: 0.78rem; line-height: 1.45; }
.spectre-comparison .pc-mark { font: 700 0.75rem/1.4 var(--mono); text-align: center; }
.spectre-comparison .pro .pc-mark { color: var(--feature); }
.spectre-comparison .con .pc-mark { color: var(--constraint); }
.spectre-comparison .option-footer { display: grid; gap: 4px; padding-top: 12px; border-top: 1px solid var(--border); }
.spectre-comparison .option-footer p { margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-comparison .option-footer strong { color: var(--fg); }
.spectre-comparison .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-comparison .panel { --tone: var(--accent); grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-comparison .span-7 { grid-column: span 7; }
.spectre-comparison .span-5 { grid-column: span 5; }
.spectre-comparison .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-comparison .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-comparison .panel-title { flex: 1; min-width: 0; }
.spectre-comparison .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-comparison .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-comparison .panel-info:hover, .spectre-comparison .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-comparison .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-comparison .panel-info:hover::after, .spectre-comparison .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-comparison .tone-neutral { --tone: var(--muted); }
.spectre-comparison .tone-warn { --tone: var(--cortex); }
.spectre-comparison .tone-bad { --tone: var(--constraint); }
.spectre-comparison .tone-good { --tone: var(--feature); }
.spectre-comparison .tone-measure { --tone: var(--decision); }
.spectre-comparison .tone-cause { --tone: var(--constraint); }
.spectre-comparison .tone-action { --tone: var(--feature); }
.spectre-comparison .tone-diff { --tone: var(--cortex); }
.spectre-comparison .tone-question { --tone: var(--gotcha); }
.spectre-comparison .tone-source { --tone: var(--lesson); }
.spectre-comparison .matrix-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-comparison table.matrix { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 620px; font-size: 0.78rem; }
.spectre-comparison table.matrix col.col-criterion { width: 22%; }
.spectre-comparison table.matrix col.col-option { width: 26%; }
.spectre-comparison table.matrix th, .spectre-comparison table.matrix td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-comparison table.matrix thead th { background: var(--surface); color: var(--muted); font: 700 0.68rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-comparison table.matrix tbody tr:last-child td { border-bottom: 0; }
.spectre-comparison table.matrix td.criterion { color: var(--fg); font-weight: 600; white-space: normal; }
.spectre-comparison .matrix .fact { display: block; color: var(--fg); font-weight: 600; line-height: 1.35; }
.spectre-comparison .matrix .effort { display: inline-flex; align-items: center; }
.spectre-comparison .matrix .level-bars { flex: none; gap: 2px; }
.spectre-comparison .matrix .level-bars span { width: 7px; height: 7px; border-radius: 2px; border: 1px solid var(--border); background: transparent; }
.spectre-comparison .matrix .level-bars span.is-on { background: var(--tone); border-color: var(--tone); }
.spectre-comparison .matrix .note { display: block; margin-top: 4px; color: var(--muted); line-height: 1.4; }
.spectre-comparison .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-comparison .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-comparison .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-comparison .numbered-copy { min-width: 0; }
.spectre-comparison .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-comparison .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-comparison .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-comparison .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-comparison .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-comparison .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-comparison .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-comparison .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-comparison .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-comparison .cite { display: inline-block; margin-left: 4px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); text-decoration: none; overflow-wrap: anywhere; }
.spectre-comparison a.cite:hover { border-color: var(--accent); color: var(--fg); }
@media (max-width: 980px) {
  .spectre-comparison .options { grid-template-columns: 1fr; }
  .spectre-comparison .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-comparison .span-7, .spectre-comparison .span-5 { grid-column: span 12; }
}`;

export const COMPARISON_KIT_CSS = `${TOKEN_CSS}\n${COMPARISON_RULES}\n`;
