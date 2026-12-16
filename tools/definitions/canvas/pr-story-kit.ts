import { TOKEN_CSS } from "./design";

export const PR_STORY_KIT_PATH = "vendor/spectre-pr-story.css";

const PR_STORY_RULES = `main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-pr-story {
  --tone: var(--accent);
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spectre-pr-story .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-pr-story .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-pr-story .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-pr-story .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-pr-story .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-pr-story .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-pr-story .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-pr-story .meta-value code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.76rem; }
.spectre-pr-story .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-pr-story .panel { --tone: var(--accent); grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-pr-story .span-7 { grid-column: span 7; }
.spectre-pr-story .span-5 { grid-column: span 5; }
.spectre-pr-story .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-pr-story .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-pr-story .panel-title { flex: 1; min-width: 0; }
.spectre-pr-story .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-pr-story .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-pr-story .panel-info:hover, .spectre-pr-story .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-pr-story .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-pr-story .panel-info:hover::after, .spectre-pr-story .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-pr-story .tone-neutral { --tone: var(--muted); }
.spectre-pr-story .tone-warn { --tone: var(--cortex); }
.spectre-pr-story .tone-bad { --tone: var(--constraint); }
.spectre-pr-story .tone-good { --tone: var(--feature); }
.spectre-pr-story .tone-measure { --tone: var(--decision); }
.spectre-pr-story .tone-cause { --tone: var(--constraint); }
.spectre-pr-story .tone-action { --tone: var(--feature); }
.spectre-pr-story .tone-diff { --tone: var(--cortex); }
.spectre-pr-story .tone-question { --tone: var(--gotcha); }
.spectre-pr-story .tone-source { --tone: var(--lesson); }
.spectre-pr-story .story-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-pr-story .story-step { display: grid; grid-template-columns: 32px minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 16px; align-items: start; padding: 14px 0; position: relative; min-width: 0; }
.spectre-pr-story .story-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-pr-story .story-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 46px; bottom: -14px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-pr-story .story-copy { min-width: 0; }
.spectre-pr-story .story-title { display: block; font: 650 0.9rem/1.3 var(--font); color: var(--fg); }
.spectre-pr-story .story-text { margin: 4px 0 8px; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-pr-story .story-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.spectre-pr-story .code-chip { display: inline-block; padding: 2px 7px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.7rem/1.35 var(--mono); overflow-wrap: anywhere; }
.spectre-pr-story .story-evidence { min-width: 0; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); overflow: hidden; }
.spectre-pr-story .snippet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); font: 600 0.68rem/1.3 var(--mono); color: var(--muted); }
.spectre-pr-story .snippet-file { min-width: 0; overflow-wrap: anywhere; }
.spectre-pr-story .snippet-lines, .spectre-pr-story .annot-source-head > span { flex: none; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--muted); font: 700 0.64rem/1.3 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-pr-story .snippet-lines.is-new, .spectre-pr-story .annot-source-head > span.is-new, .spectre-pr-story .snippet-lines.is-pass { color: var(--feature); border-color: color-mix(in srgb, var(--feature) 40%, var(--border)); background: color-mix(in srgb, var(--feature) 10%, var(--surface)); }
.spectre-pr-story .snippet-lines.is-modified, .spectre-pr-story .annot-source-head > span.is-modified { color: var(--decision); border-color: color-mix(in srgb, var(--decision) 40%, var(--border)); background: color-mix(in srgb, var(--decision) 10%, var(--surface)); }
.spectre-pr-story pre.snippet { margin: 0; padding: 10px 12px; overflow-x: auto; border-radius: 0; background: none; font: 500 0.74rem/1.55 var(--mono); color: var(--fg); }
.spectre-pr-story pre.snippet code { padding: 0; background: none; font: inherit; }
.spectre-pr-story .diff { overflow-x: auto; background: var(--bg); font-family: var(--mono); font-size: 0.74rem; line-height: 1.55; }
.spectre-pr-story .diff-line { display: grid; grid-template-columns: 30px 16px minmax(0, 1fr); gap: 6px; padding: 1px 10px; }
.spectre-pr-story .diff-line .ln { color: var(--muted); text-align: right; user-select: none; }
.spectre-pr-story .diff-line .mark { color: var(--muted); text-align: center; }
.spectre-pr-story .diff-line code { padding: 0; background: none; color: inherit; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-pr-story .diff-line.add { background: var(--add-bg); color: var(--add-fg); }
.spectre-pr-story .diff-line.del { background: var(--del-bg); color: var(--del-fg); }
.spectre-pr-story .trace-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); font: 600 0.68rem/1.3 var(--mono); color: var(--muted); }
.spectre-pr-story .trace { display: grid; gap: 5px; padding: 10px 12px; }
.spectre-pr-story .trace-row { display: grid; grid-template-columns: minmax(86px, 0.8fr) minmax(0, 2fr) 56px; gap: 8px; align-items: center; min-width: 0; }
.spectre-pr-story .trace-name { color: var(--muted); font: 600 0.68rem/1.3 var(--mono); overflow-wrap: anywhere; }
.spectre-pr-story .trace-1 .trace-name { color: var(--fg); }
.spectre-pr-story .trace-track { position: relative; height: 10px; border-radius: 999px; background: var(--surface-alt); overflow: hidden; }
.spectre-pr-story .trace-bar { position: absolute; top: 0; bottom: 0; border-radius: 999px; background: var(--tone); }
.spectre-pr-story .trace-bar.is-root { background: color-mix(in srgb, var(--tone) 45%, var(--border)); }
.spectre-pr-story .trace-bar.is-wait { background: color-mix(in srgb, var(--tone) 30%, var(--border)); }
.spectre-pr-story .trace-bar.is-blocked { background: var(--constraint); }
.spectre-pr-story .trace-1 .trace-bar { left: 0; width: 100%; }
.spectre-pr-story .trace-2 .trace-bar { left: 0; width: 33%; }
.spectre-pr-story .trace-3 .trace-bar { left: 33%; width: 25%; }
.spectre-pr-story .trace-4 .trace-bar { left: 58%; width: 33%; }
.spectre-pr-story .trace-5 .trace-bar { left: 91%; width: 9%; }
.spectre-pr-story .trace-ms { color: var(--muted); font: 600 0.66rem/1.3 var(--mono); text-align: right; white-space: nowrap; }
.spectre-pr-story .trace-5 .trace-ms { color: var(--constraint); }
.spectre-pr-story .trace-note { margin: 0; padding: 0 12px 12px; color: var(--muted); font-size: 0.75rem; line-height: 1.4; }
.spectre-pr-story .test-lines { list-style: none; display: grid; gap: 6px; margin: 0; padding: 10px 12px; font: 500 0.75rem/1.45 var(--mono); }
.spectre-pr-story .test-lines li { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 6px; }
.spectre-pr-story .test-mark { color: var(--feature); font-weight: 700; }
.spectre-pr-story .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-pr-story .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-pr-story .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-pr-story .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-pr-story .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-pr-story .checks code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-pr-story .check-facts { display: grid; gap: 4px; margin: 6px 0 0; }
.spectre-pr-story .check-facts div { display: grid; grid-template-columns: 62px minmax(0, 1fr); gap: 8px; align-items: baseline; min-width: 0; }
.spectre-pr-story .check-facts dt { color: var(--muted); font: 700 0.64rem/1.4 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-pr-story .check-facts dd { margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; min-width: 0; }
.spectre-pr-story .check-facts dd .cite { margin-left: 0; }
.spectre-pr-story .cmd-code { display: inline-block; max-width: 100%; padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font: 500 0.72rem/1.5 var(--mono); overflow-wrap: anywhere; white-space: normal; }
.spectre-pr-story .command-row { margin-top: 4px; }
.spectre-pr-story .commit-link { overflow-wrap: anywhere; }
.spectre-pr-story .annot-sources { display: grid; grid-template-columns: 1fr; gap: 14px; align-items: start; }
.spectre-pr-story .annot-source { overflow: hidden; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); min-width: 0; }
.spectre-pr-story .annot-source-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); }
.spectre-pr-story .annot-source-head .code-chip { padding: 0; border: 0; background: none; font-size: 0.68rem; }
.spectre-pr-story .annot-diff { background: var(--bg); font-family: var(--mono); font-size: 0.72rem; line-height: 1.5; }
.spectre-pr-story .annot-line { display: grid; grid-template-columns: 28px 14px minmax(0, 1fr); gap: 6px; padding: 1px 10px; color: var(--fg); }
.spectre-pr-story .annot-line .ln { color: var(--muted); text-align: right; user-select: none; }
.spectre-pr-story .annot-line .mark { color: var(--muted); text-align: center; }
.spectre-pr-story .annot-line code { padding: 0; background: none; color: inherit; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-pr-story .annot-line.is-add { background: var(--add-bg); color: var(--add-fg); }
.spectre-pr-story .annot-line.is-del { background: var(--del-bg); color: var(--del-fg); }
.spectre-pr-story .annot-note { display: flex; align-items: baseline; gap: 8px; padding: 7px 10px 8px 36px; border-left: 3px solid var(--tone); background: color-mix(in srgb, var(--tone) 6%, var(--bg)); font-family: var(--font); }
.spectre-pr-story .note-q { flex: none; color: var(--tone); font: 700 0.64rem/1.4 var(--mono); letter-spacing: 0.05em; }
.spectre-pr-story .annot-note p { margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.45; }
.spectre-pr-story .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-pr-story .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-pr-story .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-pr-story .numbered-copy { min-width: 0; }
.spectre-pr-story .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-pr-story .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-pr-story .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-pr-story .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-pr-story .cite { display: inline-block; margin-left: 4px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); text-decoration: none; overflow-wrap: anywhere; }
.spectre-pr-story a.cite:hover { border-color: var(--accent); color: var(--fg); }
@media (max-width: 980px) {
  .spectre-pr-story .span-7, .spectre-pr-story .span-5 { grid-column: span 12; }
  .spectre-pr-story .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-pr-story .story-step { grid-template-columns: 32px minmax(0, 1fr); }
  .spectre-pr-story .story-evidence { grid-column: 2; }
}`;

export const PR_STORY_KIT_CSS = `${TOKEN_CSS}\n${PR_STORY_RULES}\n`;
