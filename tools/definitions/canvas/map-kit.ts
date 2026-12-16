import { TOKEN_CSS } from "./design";

export const MAP_KIT_PATH = "vendor/spectre-map.css";

const MAP_RULES = `.spectre-map {
  --map-block-pad-top: 16px;
  --map-block-pad-inline: 20px;
  --map-block-content-top: 58px;
  --map-block-pad-bottom: 24px;
  --map-block-gap: 40px;
  --map-sub-pad-top: 10px;
  --map-sub-pad-inline: 14px;
  --map-sub-content-top: 42px;
  --map-sub-pad-bottom: 22px;
  --map-node-pad-block: 10px;
  --map-node-pad-inline: 12px;
  --map-chip-pad-block: 3px;
  --map-chip-pad-inline: 9px;
  --map-wire-clearance: 20px;
  --map-channel: 60px;
  position: relative;
  border-radius: 16px;
  border: 1px solid var(--border);
  background-color: var(--bg);
  background-image: linear-gradient(color-mix(in srgb, var(--border) 22%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--border) 22%, transparent) 1px, transparent 1px);
  background-size: 28px 28px;
  overflow: hidden;
}
.tone-ui { --tone: var(--relates); }
.tone-agent { --tone: var(--feature); }
.tone-policy { --tone: var(--constraint); }
.tone-tool { --tone: var(--cortex); }
.tone-trace { --tone: var(--lesson); }
.tone-external { --tone: var(--shell); }
.tone-muted { --tone: var(--muted); }
.map-phases { display: grid; grid-template-columns: 1fr 1.1fr 1.2fr; gap: 18px; margin: 0 0 calc(var(--space) * 2); }
.map-phase { display: flex; align-items: center; gap: 10px; }
.map-phase::before, .map-phase::after { content: ""; flex: 1; height: 1px; background: color-mix(in srgb, var(--tone) 45%, var(--border)); }
.map-phase span { border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); border-radius: 999px; padding: 3px 12px; background: var(--bg); color: var(--tone); font: 600 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; white-space: nowrap; }
.map-block { position: absolute; z-index: 1; border-radius: 16px; border: 1.5px solid color-mix(in srgb, var(--tone) 30%, var(--border)); background: color-mix(in srgb, var(--tone) 4%, var(--surface)); }
.map-block.is-dashed { border-style: dashed; border-color: color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 3%, var(--surface)); }
.map-block-label { position: absolute; top: var(--map-block-pad-top); left: var(--map-block-pad-inline); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.07em; text-transform: uppercase; color: var(--tone); }
.map-subblock { position: absolute; z-index: 2; border-radius: 12px; border: 1px dashed color-mix(in srgb, var(--tone) 40%, var(--border)); background: color-mix(in srgb, var(--tone) 2%, transparent); }
.map-subblock-label { position: absolute; top: var(--map-sub-pad-top); left: var(--map-sub-pad-inline); font: 600 0.7rem/1.2 var(--mono); letter-spacing: 0.04em; color: color-mix(in srgb, var(--tone) 70%, var(--fg)); z-index: 1; }
.map-node { position: absolute; z-index: 4; display: flex; align-items: center; gap: 10px; padding: var(--map-node-pad-block) var(--map-node-pad-inline); border-radius: 11px; border: 1.5px solid color-mix(in srgb, var(--tone) 48%, var(--border)); background: color-mix(in srgb, var(--tone) 7%, var(--surface)); }
.map-node-icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; flex: none; color: var(--tone); }
.map-node-icon svg { width: 18px; height: 18px; display: block; }
.map-node-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.map-node-text strong { font: 650 0.9rem/1.25 var(--font); color: var(--fg); overflow-wrap: anywhere; }
.map-node-text small { font: 400 0.72rem/1.3 var(--font); color: var(--muted); overflow-wrap: anywhere; }
.map-wires { position: absolute; inset: 0; z-index: 3; width: 100%; height: 100%; pointer-events: none; }
.map-wire { fill: none; stroke: var(--tone); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.map-wire.is-muted { stroke: color-mix(in srgb, var(--muted) 55%, var(--border)); }
.map-wire.is-dashed { stroke-dasharray: 5 4; }
.map-edge { position: absolute; z-index: 5; transform: translate(-50%, -50%); padding: var(--map-chip-pad-block) var(--map-chip-pad-inline); border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 35%, var(--border)); background: var(--bg); color: var(--tone); font: 600 0.625rem/1.25 var(--mono); white-space: nowrap; }
.map-legend { margin-top: calc(var(--space) * 2); border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: calc(var(--space) * 2) calc(var(--space) * 2.5); }
.map-legend h2 { margin: 0 0 var(--space); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.map-legend-items { display: flex; flex-wrap: wrap; gap: calc(var(--space) * 1.5) calc(var(--space) * 3); list-style: none; margin: 0; padding: 0; }
.map-legend-items li { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font: 500 var(--text-sm)/1.3 var(--font); }
.map-legend-swatch { width: 14px; height: 10px; border-radius: 3px; border: 1.5px solid color-mix(in srgb, var(--tone) 55%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); }`;

export const MAP_KIT_CSS = `${TOKEN_CSS}\n${MAP_RULES}\n`;
