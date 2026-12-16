import { TOKEN_CSS } from "./design";

export const EXPLAINER_KIT_PATH = "vendor/spectre-explainer.css";

const EXPLAINER_RULES = `.spectre-explainer {
  --tone: var(--accent);
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spectre-explainer .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-explainer .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-explainer .summary-text { margin: 0; font-size: 1.35rem; line-height: 1.5; }
.spectre-explainer .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-explainer .scope { margin: 0 0 calc(var(--space) * 3); }
.spectre-explainer .scope-text { margin: 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.5; }
.spectre-explainer .block-section { margin: 0; }
.spectre-explainer .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.spectre-explainer .metric { --tone: var(--accent); display: flex; align-items: center; justify-content: center; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.spectre-explainer .metric-body { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; }
.spectre-explainer .metric-label { font: 600 0.68rem/1.2 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.spectre-explainer .metric-value { font: 650 1.35rem/1.15 var(--mono); color: var(--fg); }
.spectre-explainer .metric-delta { font: 600 0.72rem/1.25 var(--mono); color: var(--tone); }
.spectre-explainer .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-explainer .panel { --tone: var(--accent); grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-explainer .span-5 { grid-column: span 5; }
.spectre-explainer .span-7 { grid-column: span 7; }
.spectre-explainer .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-explainer .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-explainer .panel-title { flex: 1; min-width: 0; }
.spectre-explainer .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-explainer .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-explainer .panel-info:hover, .spectre-explainer .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-explainer .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-explainer .panel-info:hover::after, .spectre-explainer .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-explainer .tone-neutral { --tone: var(--muted); }
.spectre-explainer .tone-warn { --tone: var(--cortex); }
.spectre-explainer .tone-bad { --tone: var(--constraint); }
.spectre-explainer .tone-good { --tone: var(--feature); }
.spectre-explainer .tone-measure { --tone: var(--decision); }
.spectre-explainer .tone-cause { --tone: var(--constraint); }
.spectre-explainer .tone-action { --tone: var(--feature); }
.spectre-explainer .tone-diff { --tone: var(--cortex); }
.spectre-explainer .tone-question { --tone: var(--gotcha); }
.spectre-explainer .tone-source { --tone: var(--lesson); }
.spectre-explainer .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-explainer .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-explainer .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-explainer .numbered-copy { min-width: 0; }
.spectre-explainer .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-explainer .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-explainer .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-explainer .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-explainer .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-explainer .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-explainer .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-explainer .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-explainer .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-explainer .questions { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-explainer .questions li { position: relative; padding-left: 34px; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-explainer .questions li::before { content: "?"; position: absolute; left: 0; top: 0; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-explainer .chart { display: grid; gap: 12px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-explainer .bar-row { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; gap: 12px; align-items: center; }
.spectre-explainer .bar-label { font: 700 var(--text-sm)/1.2 var(--mono); color: var(--fg); }
.spectre-explainer .bar-track { display: grid; gap: 5px; }
.spectre-explainer .bar { height: 11px; border-radius: 999px; min-width: 4px; }
.spectre-explainer .bar-before { background: color-mix(in srgb, var(--muted) 38%, var(--border)); }
.spectre-explainer .bar-after { background: var(--tone); }
.spectre-explainer .bar-values { display: grid; gap: 3px; font: 500 0.72rem/1.1 var(--mono); color: var(--muted); text-align: right; white-space: nowrap; }
.spectre-explainer .chart-key { display: flex; gap: 16px; flex-wrap: wrap; margin: 4px 0 0; padding-top: 10px; border-top: 1px solid var(--border); color: var(--muted); font: 500 0.78rem/1.3 var(--font); }
.spectre-explainer .key-swatch { display: inline-block; width: 18px; height: 8px; border-radius: 999px; margin-right: 6px; vertical-align: middle; }
.spectre-explainer .key-before { background: color-mix(in srgb, var(--muted) 38%, var(--border)); }
.spectre-explainer .key-after { background: var(--tone); }
.spectre-explainer .cite { display: inline-block; margin-left: 4px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); text-decoration: none; overflow-wrap: anywhere; }
.spectre-explainer a.cite:hover { border-color: var(--accent); color: var(--fg); }
.spectre-explainer .code-path { display: inline-block; margin-bottom: 10px; padding: 2px 7px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.72rem/1.3 var(--mono); }
.spectre-explainer .diff { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); font-family: var(--mono); font-size: 0.78rem; line-height: 1.55; }
.spectre-explainer .diff-line { display: grid; grid-template-columns: 44px 20px minmax(0, 1fr); gap: 6px; padding: 2px 10px; }
.spectre-explainer .diff-line .ln { color: var(--muted); text-align: right; user-select: none; }
.spectre-explainer .diff-line .mark { color: var(--muted); text-align: center; }
.spectre-explainer .diff-line code { padding: 0; background: none; color: inherit; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-explainer .diff-line.add { background: var(--add-bg); color: var(--add-fg); }
.spectre-explainer .diff-line.del { background: var(--del-bg); color: var(--del-fg); }
@media (max-width: 980px) {
  .spectre-explainer .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-explainer .span-5, .spectre-explainer .span-7 { grid-column: span 12; }
}`;

export const EXPLAINER_KIT_CSS = `${TOKEN_CSS}\n${EXPLAINER_RULES}\n`;
