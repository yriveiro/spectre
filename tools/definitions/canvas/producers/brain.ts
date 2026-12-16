import type { BrainSnapshot, NeuronNode } from "../../brain";
import { scriptText } from "../assets";
import type { BrainRecipe } from "../contract";
import { type BarePlan, barePlan } from "../document";
import { type Diagnostic, diagnostic, fail, type Outcome, succeed } from "../problem";
import { deadAnchors, externalLoads, outboundLinks, safeJson, unsafeLinks } from "../render/html";
import { render as renderMarkdown } from "../render/markdown";
import { linkRfcsInText } from "../render/rfc";

type ClientNeuron = Omit<NeuronNode, "body"> & {
  readonly bodyHtml: string | null;
};

type ClientPayload = Omit<BrainSnapshot, "neurons"> & {
  readonly focusId: string | null;
  readonly neurons: ReadonlyArray<ClientNeuron>;
};

const resolveFocus = (
  neurons: ReadonlyArray<NeuronNode>,
  asked: string | undefined,
):
  | { readonly ok: true; readonly id: string | null }
  | { readonly ok: false; readonly problem: string } => {
  const trimmed = asked?.trim() ?? "";
  if (trimmed === "") {
    const firstActive = neurons.find((one) => one.status === "active") ?? neurons[0];
    return { ok: true as const, id: firstActive?.id ?? null };
  }
  const exact = neurons.find((one) => one.id === trimmed);
  if (exact !== undefined) return { ok: true as const, id: exact.id };
  const matches = neurons.filter((one) => one.id.startsWith(trimmed));
  if (matches.length === 1) return { ok: true as const, id: matches[0]?.id ?? null };
  if (matches.length === 0)
    return {
      ok: false as const,
      problem: `focus "${trimmed}" matches no neuron in .spectre/brain`,
    };
  return {
    ok: false as const,
    problem: `focus "${trimmed}" matches ${matches.length} neurons (${matches.map((m) => m.short).join(", ")}); give a longer prefix`,
  };
};

const guardBody = (
  html: string,
):
  | { readonly ok: true; readonly warnings: ReadonlyArray<string> }
  | { readonly ok: false; readonly problem: string } => {
  const external = externalLoads(html, {});
  if (external.length > 0)
    return {
      ok: false as const,
      problem: `the generated page loads an external asset: ${external.map((one) => one.target).join(", ")}`,
    };
  const unsafe = unsafeLinks(html);
  if (unsafe.length > 0)
    return {
      ok: false as const,
      problem: `the generated page has an unsafe link: ${unsafe.join(", ")}`,
    };
  const dead = deadAnchors(html);
  if (dead.length > 0)
    return {
      ok: false as const,
      problem: `the generated page has a dead in-page anchor: ${dead.map((one) => `#${one}`).join(", ")}`,
    };
  return {
    ok: true as const,
    warnings: outboundLinks(html).map((link) => `outbound link stays a dependency: ${link}`),
  };
};

const renderBodyHtml = (neuron: NeuronNode, warnings: Array<Diagnostic>): string | null => {
  if (neuron.body === null) return null;
  const built = renderMarkdown(neuron.body);
  if (!built.ok) {
    warnings.push(
      diagnostic(
        "canvas/brain-body",
        `neuron ${neuron.short} markdown body fell back to escaped text: ${built.problem}`,
      ),
    );
    return `<pre>${Bun.escapeHTML(neuron.body)}</pre>`;
  }
  const checked = guardBody(built.value.html);
  if (!checked.ok) {
    warnings.push(
      diagnostic(
        "canvas/brain-body",
        `neuron ${neuron.short} markdown body rendered as plain text: ${checked.problem}`,
      ),
    );
    return `<pre>${Bun.escapeHTML(neuron.body)}</pre>`;
  }
  warnings.push(
    ...built.value.warnings.map((message) => diagnostic("canvas/brain-body", message)),
    ...checked.warnings.map((message) => diagnostic("canvas/brain-body", message)),
  );
  return built.value.html;
};

const SHELL_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body { height: 100%; margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.5 var(--font); }
.app { display: grid; grid-template-rows: auto auto 1fr; height: 100vh; overflow: hidden; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 18px; border-bottom: 1px solid var(--border); background: var(--surface); }
.brand h1 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -0.01em; }
.brand p { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
.vitals { display: flex; flex-wrap: wrap; gap: 8px; }
.vital { padding: 5px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); min-width: 108px; }
.vital .v { font: 600 14.5px/1.15 var(--mono); }
.vital .l { font-size: 11px; color: var(--muted); margin-top: 2px; }
.vital.warn { border-color: color-mix(in srgb, var(--alert) 55%, var(--border)); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 8px 18px; border-bottom: 1px solid var(--border); background: var(--bg); font-size: 12px; }
.group { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.group-label { color: var(--muted); font-weight: 600; margin-right: 2px; text-transform: uppercase; font-size: 10px; letter-spacing: 0.06em; }
button, input[type="search"] { font: 12px/1.2 var(--font); color: var(--fg); background: var(--surface); border: 1px solid var(--border); border-radius: 5px; padding: 5px 9px; }
button { cursor: pointer; }
button:hover { border-color: var(--accent); }
button.active { background: color-mix(in srgb, var(--accent) 18%, var(--surface)); border-color: var(--accent); font-weight: 600; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; vertical-align: middle; }
input[type="search"] { width: 185px; background: var(--bg); }`;

const PANELS_CSS = `
.workspace { display: grid; grid-template-columns: 1fr 400px; min-height: 0; overflow: hidden; }
@media (max-width: 960px) { .workspace { grid-template-columns: 1fr; grid-template-rows: 1fr 45%; } }
.stage { position: relative; min-height: 0; overflow: hidden; background: radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--border) 45%, transparent) 1px, transparent 0) 0 0 / 22px 22px; }
#graphSvg { width: 100%; height: 100%; display: block; cursor: grab; }
#graphSvg:active { cursor: grabbing; }
.cold-banner { position: absolute; inset: 0; display: none; place-items: center; padding: 24px; text-align: center; }
.cold-box { max-width: 440px; padding: 22px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
.legend { position: absolute; left: 12px; bottom: 12px; background: color-mix(in srgb, var(--surface) 92%, transparent); backdrop-filter: blur(6px); border: 1px solid var(--border); border-radius: 7px; padding: 7px 11px; font-size: 11px; display: flex; flex-wrap: wrap; gap: 7px 13px; max-width: calc(100% - 24px); }
.legend-item { display: inline-flex; align-items: center; gap: 5px; color: var(--muted); }
.line-swatch { width: 18px; height: 0; border-top: 2px solid currentColor; display: inline-block; }
.line-swatch.dashed { border-top-style: dashed; }
.line-swatch.dotted { border-top-style: dotted; }
.pane { display: none; height: 100%; overflow-y: auto; padding: 18px 22px 44px; background: var(--bg); }
.pane.visible { display: block; }
.meter { height: 10px; border-radius: 999px; background: var(--surface-alt); overflow: hidden; border: 1px solid var(--border); margin: 8px 0 14px; }
.meter > div { height: 100%; background: var(--cortex); }
.section-card { border: 1px solid var(--border); border-radius: 8px; background: var(--surface); padding: 13px 15px; margin-bottom: 14px; }
.section-card h3 { margin: 0 0 8px; font-size: 13.5px; display: flex; justify-content: space-between; align-items: center; }
.row-item { display: grid; grid-template-columns: 104px 1fr; gap: 8px 12px; padding: 8px 0; border-top: 1px solid var(--border); font-size: 12.5px; }
.row-item:first-of-type { border-top: none; }
.why-note { margin: 4px 0 4px 116px; padding: 6px 10px; border-left: 2px solid var(--accent); background: var(--bg); color: var(--muted); font-size: 12px; border-radius: 0 4px 4px 0; }
table.matrix { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.matrix th, table.matrix td { text-align: left; padding: 7px 9px; border-bottom: 1px solid var(--border); vertical-align: top; }
table.matrix th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); background: var(--surface); position: sticky; top: 0; }`;

const DOSSIER_CSS = `
aside.dossier { border-left: 1px solid var(--border); background: var(--surface); overflow-y: auto; padding: 15px; display: flex; flex-direction: column; gap: 11px; }
.badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font: 600 10.5px/1.4 var(--mono); text-transform: uppercase; border: 1px solid transparent; }
.badge.st-active { background: color-mix(in srgb, var(--feature) 18%, transparent); color: var(--feature); border-color: color-mix(in srgb, var(--feature) 42%, transparent); }
.badge.st-retired { background: var(--surface-alt); color: var(--muted); border-color: var(--border); }
.badge.st-alert { background: color-mix(in srgb, var(--alert) 18%, transparent); color: var(--alert); border-color: color-mix(in srgb, var(--alert) 45%, transparent); }
.badge.st-cortex { background: color-mix(in srgb, var(--cortex) 20%, transparent); color: var(--cortex); border-color: color-mix(in srgb, var(--cortex) 45%, transparent); }
.card { background: var(--bg); border: 1px solid var(--border); border-radius: 7px; padding: 10px 12px; }
.card h4 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.claim-headline { font-size: 13px; line-height: 1.55; margin: 0; }
.prose-body { font-size: 12.5px; line-height: 1.55; }
.prose-body p, .prose-body ul, .prose-body ol { margin: 0 0 8px; }
.prose-body pre { overflow-x: auto; background: var(--surface-alt); padding: 8px; border-radius: 5px; font-family: var(--mono); font-size: 11.5px; }
.mono { font-family: var(--mono); font-size: 11.5px; }
.edge-item { padding: 7px 0; border-top: 1px solid var(--border); font-size: 12px; }
.edge-item:first-child { border-top: none; padding-top: 0; }
.chip { display: inline-block; font: 11px/1.3 var(--mono); padding: 2px 6px; border-radius: 4px; background: var(--surface-alt); border: 1px solid var(--border); cursor: pointer; margin: 2px 3px 2px 0; color: var(--fg); }
.chip:hover { border-color: var(--accent); }
.alert-banner { padding: 8px 10px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--alert) 55%, var(--border)); background: color-mix(in srgb, var(--alert) 11%, var(--bg)); font-size: 12px; }
.tooltip { position: absolute; pointer-events: none; opacity: 0; background: var(--surface); color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 6px 9px; font-size: 11.5px; max-width: 310px; box-shadow: 0 4px 14px color-mix(in srgb, var(--fg) 22%, transparent); z-index: 20; transition: opacity 0.1s; }`;

const BODY_SHELL_HTML = `
  <div class="toolbar">
    <div class="group" id="tabButtons">
      <span class="group-label">Perspective</span>
      <button type="button" data-tab="connectome" class="active">Connectome</button>
      <button type="button" data-tab="cortex">Prompt Cortex</button>
      <button type="button" data-tab="lineage">Lineage &amp; Curation</button>
      <button type="button" data-tab="map">Codebase Map</button>
    </div>
    <div class="group" id="layoutButtons">
      <span class="group-label">Layout</span>
      <button type="button" data-layout="force" class="active">Clusters</button>
      <button type="button" data-layout="timeline">Chronology</button>
    </div>
    <div class="group" id="standingButtons">
      <span class="group-label">Standing</span>
      <button type="button" data-standing="all" class="active">All</button>
      <button type="button" data-standing="active">Active</button>
      <button type="button" data-standing="cortex">In Cortex</button>
      <button type="button" data-standing="retired">Retired</button>
      <button type="button" data-standing="isolated">Isolated</button>
      <button type="button" data-standing="alerts">Alerts</button>
    </div>
    <div class="group" id="kindButtons"><span class="group-label">Kind</span></div>
    <div class="group">
      <button type="button" id="latentBtn" class="active">Latent bridges</button>
      <input type="search" id="searchBox" placeholder="Filter claim, id, or path...">
      <button type="button" id="fitBtn">Fit</button>
    </div>
  </div>
  <div class="workspace">
    <div class="stage">
      <svg id="graphSvg" aria-label="Brain connectome"></svg>
      <div class="cold-banner" id="coldBanner"><div class="cold-box"><h2 style="margin:0 0 8px;font-size:16px">Brain is cold (0 neurons)</h2><p style="margin:0;color:var(--muted);font-size:13px">Spawn <code>mnemonic</code> to mint a claim.</p></div></div>
      <div class="tooltip" id="tooltip"></div>
      <div class="legend" id="graphLegend">
        <span class="legend-item"><span class="dot" style="background:var(--constraint)"></span>constraint</span>
        <span class="legend-item"><span class="dot" style="background:var(--gotcha)"></span>gotcha</span>
        <span class="legend-item"><span class="dot" style="background:var(--decision)"></span>decision</span>
        <span class="legend-item"><span class="dot" style="background:var(--feature)"></span>feature</span>
        <span class="legend-item"><span class="dot" style="background:var(--lesson)"></span>lesson</span>
        <span class="legend-item"><span class="line-swatch" style="color:var(--relates)"></span>relates</span>
        <span class="legend-item"><span class="line-swatch" style="color:var(--derived)"></span>derived-from</span>
        <span class="legend-item"><span class="line-swatch dashed" style="color:var(--contradicts)"></span>contradicts</span>
        <span class="legend-item"><span class="line-swatch dashed" style="color:var(--supersedes)"></span>supersedes</span>
        <span class="legend-item"><span class="line-swatch dotted" style="color:var(--latent)"></span>latent file bridge</span>
      </div>
      <div class="pane" id="cortexPane"></div>
      <div class="pane" id="lineagePane"></div>
      <div class="pane" id="mapPane"></div>
    </div>
    <aside class="dossier" id="dossierPane"></aside>
  </div>`;

export const brainPlan = (snap: BrainSnapshot, recipe: BrainRecipe): Outcome<BarePlan> => {
  const focus = resolveFocus(snap.neurons, recipe.focus);
  if (!focus.ok) return fail(diagnostic("canvas/brain-focus", focus.problem));

  const warnings: Array<Diagnostic> = [];
  const neurons: Array<ClientNeuron> = snap.neurons.map((neuron) => {
    const { body: _rawBody, ...rest } = neuron;
    return { ...rest, bodyHtml: renderBodyHtml(neuron, warnings) };
  });

  const title = `${snap.projectName} · Brain`;
  const payload: ClientPayload = {
    projectName: snap.projectName,
    directory: snap.directory,
    totals: snap.totals,
    cortex: snap.cortex,
    edges: snap.edges,
    latentBridges: snap.latentBridges,
    anomalies: snap.anomalies,
    focusId: focus.id,
    neurons,
  };
  const body = [
    '<div class="app">',
    `<header><div class="brand"><h1>${linkRfcsInText(title)}</h1><p>Canonical Spectre Brain inspector over <code>.spectre/brain/</code></p></div><div class="vitals" id="vitalsBar"></div></header>`,
    BODY_SHELL_HTML,
    "</div>",
  ].join("\n");

  return succeed(
    barePlan({
      title,
      body,
      styles: [SHELL_CSS, PANELS_CSS, DOSSIER_CSS],
      head: [`<script src="vendor/d3.min.js"></script>`],
      scripts: [`const SNAP = ${safeJson(payload)};\n${scriptText("brain")}`],
      demands: [{ kind: "d3" }],
      warnings,
    }),
  );
};
