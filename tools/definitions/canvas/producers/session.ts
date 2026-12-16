import { scriptText } from "../assets";
import { type BarePlan, barePlan } from "../document";
import { diagnostic } from "../problem";
import { safeJson } from "../render/html";
import { linkRfcsInText } from "../render/rfc";
import type { SessionDagPayload } from "./session-graph";

const STYLES = `
* { box-sizing: border-box; }
body { margin: 0; height: 100dvh; display: grid; grid-template-rows: auto minmax(0, 1fr);
  background: var(--bg); color: var(--fg); font: 14px/1.45 var(--font); }
header { display: flex; flex-wrap: wrap; gap: .8rem 2rem; align-items: center; justify-content: space-between;
  padding: .8rem 1rem; border-bottom: 1px solid var(--border); background: var(--surface); }
h1, h2, h3, p { margin: 0; }
h1 { font-size: 1.1rem; overflow-wrap: anywhere; }
h2 { font-size: 1rem; margin-bottom: .75rem; overflow-wrap: anywhere; }
h3 { font-size: .85rem; margin: 1rem 0 .45rem; }
small, #resume, #history-note { color: var(--muted); }
#partial-tree { color: var(--accent); margin-top: .35rem; }
#partial-tree p { margin: .25rem 0 0; white-space: pre-line; }
#session-id { font-family: var(--mono); overflow-wrap: anywhere; }
.controls { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; }
button, select, input { font: inherit; color: var(--fg); border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); padding: .3rem .55rem; }
input[type=search] { width: 10.5rem; }
button, select, summary { cursor: pointer; }
button:hover, button:focus-visible, button[aria-pressed=true] { border-color: var(--accent); }
button:disabled { opacity: .5; cursor: default; }
main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(15rem, 26vw); min-height: 0; }
figure { position: relative; margin: 0; min-height: 0; }
svg { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
svg:active { cursor: grabbing; }
#empty { position: absolute; inset: 45% 1rem auto; text-align: center; pointer-events: none; color: var(--muted); }
#search-status { position: absolute; bottom: .7rem; left: 1rem; background: var(--bg); color: var(--muted); }
.lane rect { fill: var(--surface); stroke: var(--border); }
.lane text { fill: var(--muted); font-size: 12px; font-family: var(--mono); }
.edge { color: var(--muted); stroke: currentColor; fill: none; stroke-width: 1.4; opacity: .65; }
.edge-call { color: var(--tool); }
.edge-return { color: var(--step); }
.edge-spawn { color: var(--subagent); stroke-dasharray: 6 5; }
.node, .child-toggle { cursor: pointer; outline: none; }
.card { fill: var(--bg); stroke: var(--border); }
.kind-bg, .toggle-bg { fill: var(--surface-alt); }
.stripe, .node-kind { fill: var(--tone); }
.node-title { fill: var(--fg); font-size: 13px; font-weight: 650; }
.node-kind { font: 600 10px var(--mono); text-transform: uppercase; }
.metric, .toggle-label { fill: var(--muted); font-size: 11px; }
.node:hover .card, .node:focus-visible .card, .node.selected .card { stroke: var(--accent); stroke-width: 2; }
.node.neighbor .card, .node.match .card { stroke: var(--tone); stroke-width: 2; }
.child-toggle:hover .toggle-bg, .child-toggle:focus-visible .toggle-bg { stroke: var(--accent); }
.node.fade, .edge.fade { opacity: .24; }
.edge.active { opacity: 1; stroke-width: 2.4; }
aside { background: var(--surface); border-left: 1px solid var(--border); padding: .85rem 1rem; overflow: auto; }
dl { display: grid; grid-template-columns: minmax(5rem, auto) 1fr; gap: .25rem .7rem; margin: .65rem 0; font-size: .8rem; }
dt { color: var(--muted); }
dd { margin: 0; overflow-wrap: anywhere; }
.badge { display: inline-block; font: 600 .7rem var(--mono); background: var(--surface-alt); color: var(--fg);
  margin: 0 .35rem .45rem 0; padding: .22rem .45rem; border-radius: 4px; }
.bar { display: flex; height: .6rem; overflow: hidden; border-radius: 3px; margin: .5rem 0; background: var(--surface-alt); }
.links { display: grid; gap: .35rem; }
.links button { text-align: left; min-width: 0; overflow-wrap: anywhere; }
details { border-top: 1px solid var(--border); margin-top: .55rem; padding-top: .55rem; }
pre { font: .78rem/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; margin: .4rem 0; }
@media (max-width: 720px) {
  main { grid-template-columns: 1fr; grid-template-rows: minmax(0, 3fr) minmax(0, 2fr); }
  aside { border-left: 0; border-top: 1px solid var(--border); }
}
`;
const partialBanner = (warnings: ReadonlyArray<string>): string => {
  if (warnings.length === 0) return "";
  return `<details id="partial-tree" open><summary>Partial session tree</summary><p>${Bun.escapeHTML(warnings.join("\n"))}</p></details>`;
};

export const sessionPlan = (payload: SessionDagPayload): BarePlan => {
  const title = `${payload.title} · Session DAG`;
  return barePlan({
    title,
    body: `<header>
  <div><h1>${linkRfcsInText(payload.title)}</h1><small id="session-id">${Bun.escapeHTML(payload.sessionID)}</small><p id="resume"></p>${partialBanner(payload.warnings)}</div>
  <div class="controls">
    <button id="fit" type="button" title="Fit to view (f)">Fit to view</button>
    <button id="zoom-in" type="button" aria-label="Zoom in">+</button>
    <button id="zoom-out" type="button" aria-label="Zoom out">−</button>
    <label>Color by <select id="color-by"><option value="kind">Kind</option><option value="tokens">Tokens</option><option value="duration">Duration</option><option value="status">Status</option></select></label>
    <input id="search" type="search" placeholder="Search nodes" aria-label="Search nodes">
    <button id="subagents" type="button" aria-pressed="true">Subagents</button>
  </div>
</header>
<main>
  <figure aria-label="Layered session graph"><svg id="graph" aria-label="Session DAG"></svg><p id="empty" hidden>No active-context messages in view.</p><output id="search-status" aria-live="polite"></output></figure>
  <aside id="inspector" aria-label="Inspector"></aside>
</main>`,
    styles: [STYLES],
    head: [
      `<script src="vendor/d3.min.js"></script>`,
      `<script id="session-dag-data" type="application/json">${safeJson(payload)}</script>`,
    ],
    scripts: [scriptText("session")],
    demands: [{ kind: "d3" }],
    warnings: payload.warnings.map((warning) => diagnostic("canvas/session-partial", warning)),
  });
};
