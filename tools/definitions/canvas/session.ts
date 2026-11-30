import { generated } from "./compose";
import type { Composed } from "./content";
import type { D3Resolver } from "./d3";
import type { SessionDagPayload } from "./session-graph";

const safeJson = (value: SessionDagPayload): string =>
  JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");

const STYLES = `
:root {
  color-scheme: light dark;
  --bg: #fbfbf9; --surface: #f3f3ef; --surface-alt: #e8e8e2;
  --fg: #191917; --muted: #5d5d56; --border: #cecec5; --accent: #8a5600;
  --prompt: #059669; --step: #2563eb; --tool: #0891b2; --subagent: #7c3aed;
  --compaction: #d97706; --idle: #78716c; --shell: #586082; --error: #dc2626;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #141413; --surface: #1d1d1b; --surface-alt: #272724;
    --fg: #ecece6; --muted: #9e9e95; --border: #3a3a35; --accent: #f2b45a;
    --prompt: #34d399; --step: #60a5fa; --tool: #22d3ee; --subagent: #c084fc;
    --compaction: #fbbf24; --idle: #9ca3af; --shell: #a5b4fc; --error: #fb7185;
  }
}
* { box-sizing: border-box; }
body { margin: 0; height: 100dvh; display: grid; grid-template-rows: auto minmax(0, 1fr);
  background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, sans-serif; }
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

const CLIENT = String.raw`
(() => {
  const data = JSON.parse(document.getElementById('session-dag-data').textContent);
  const { nodes, edges, lanes, summary } = data;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const laneById = new Map(lanes.map(lane => [lane.id, lane]));
  const laneRows = d3.group(nodes, node => node.laneId, node => node.rank);
  const incoming = d3.group(edges, edge => edge.target);
  const outgoing = d3.group(edges, edge => edge.source);
  const hidden = new Set();
  let showChildren = true;
  let selected;

  const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const num = n => fmt.format(n);
  const cost = n => n == null ? '' : '$' + n.toFixed(n > 0 && n < 0.01 ? 5 : 2);
  const duration = ms => ms == null ? '' : ms < 1000 ? num(ms) + ' ms'
    : ms < 60000 ? num(ms / 1000) + ' s' : num(ms / 60000) + ' min';
  const date = ms => ms == null ? '' : new Date(ms).toLocaleString();
  const join = parts => parts.filter(Boolean).join(' · ');
  const crop = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
  const text = s => s?.trim().split(/\s+/).join(' ');
  const status = n => n.status || n.outcome || (n.kind === 'step' ? (n.error ? 'error'
    : n.completedAt != null || n.finish ? 'completed' : n.retry ? 'retrying' : 'running') : '');

  function title(n) {
    switch (n.kind) {
      case 'prompt': return text(n.text) || n.skills.join(', ') || n.subtype + ' prompt';
      case 'step': return 'Step ' + n.stepIndex + ' · ' + n.agent;
      case 'tool': return n.toolName;
      case 'subagent': return n.childTitle || n.toolName;
      case 'compaction': return n.reason + ' compaction';
      case 'idle': return 'Turn ended';
      case 'shell': return n.command || 'Shell';
    }
  }

  const summaryLine = join([num(summary.steps) + ' steps', 'latest: ' + num(summary.latestNewTokens) + ' new',
    num(summary.latestCachedTokens) + ' cached', num(summary.latestTotalTokens) + ' total', cost(summary.totalCost)]);
  d3.select('#resume').text(summaryLine);
  const inspector = d3.select('#inspector');
  const svg = d3.select('#graph');
  const zoom = d3.zoom().scaleExtent([0.025, 4]).on('zoom', event => scene.attr('transform', event.transform));
  svg.call(zoom).on('dblclick.zoom', null);
  const scene = svg.append('g');
  const backgrounds = scene.append('g');
  const links = scene.append('g');
  const cards = scene.append('g');
  const defs = svg.append('defs');
  for (const [kind, tone] of Object.entries({ flow: 'muted', call: 'tool', return: 'step', spawn: 'subagent' })) {
    defs.append('marker').attr('id', 'arrow-' + kind).attr('viewBox', '0 0 10 10')
      .attr('refX', 9).attr('refY', 5).attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto')
      .append('path').attr('d', 'M0 0 L10 5 L0 10 Z').attr('fill', 'var(--' + tone + ')');
  }

  const width = 206, height = 68, column = 224, row = 113, heading = 39;
  let positions = new Map();
  let edgeEls, nodeEls, bounds;

  function visible(lane) {
    if (!lane.parentId) return true;
    return showChildren && !hidden.has(lane.id) && visible(laneById.get(lane.parentId));
  }

  function layout() {
    positions = new Map();
    let left = 0;
    return lanes.filter(visible).map(lane => {
      const rows = laneRows.get(lane.id) || new Map();
      const cols = Math.max(1, d3.max(rows.values(), group => group.length) || 0);
      const spawn = incoming.get(lane.firstNodeId)?.find(edge => edge.kind === 'spawn');
      const top = Math.max(0, (positions.get(spawn?.source)?.y ?? heading) - heading);
      const box = { ...lane, x: left, y: top, w: cols * column + 28, h: Math.max(rows.size, 1) * row + heading - 16 };
      for (const [rank, group] of rows) {
        group.forEach((node, slot) => positions.set(node.id, {
          x: left + box.w / 2 + (slot - (group.length - 1) / 2) * column,
          y: top + heading + rank * row,
        }));
      }
      left += box.w + 62;
      return box;
    });
  }

  function edgePath(edge) {
    const a = positions.get(edge.source), b = positions.get(edge.target);
    if (edge.kind === 'spawn') {
      const x = a.x + width / 2, y = a.y + height / 2;
      const end = b.x - width / 2, endY = b.y + height / 2, mid = (x + end) / 2;
      return 'M' + x + ',' + y + ' C' + mid + ',' + y + ' ' + mid + ',' + endY + ' ' + end + ',' + endY;
    }
    const y = a.y + height, mid = (y + b.y) / 2;
    return 'M' + a.x + ',' + y + ' C' + a.x + ',' + mid + ' ' + b.x + ',' + mid + ' ' + b.x + ',' + b.y;
  }

  function activate(selection, handler) {
    return selection.attr('tabindex', 0).attr('role', 'button').on('click', handler)
      .on('keydown', function(event, datum) {
        if (event.target !== this || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        handler(event, datum);
      });
  }

  function drawNode(node) {
    const el = d3.select(this);
    el.append('rect').attr('class', 'card').attr('width', width).attr('height', height).attr('rx', 7);
    el.append('rect').attr('class', 'stripe').attr('x', 1).attr('y', 7).attr('width', 3).attr('height', height - 14).attr('rx', 2);
    el.append('rect').attr('class', 'kind-bg').attr('x', 11).attr('y', 7).attr('width', 80).attr('height', 17).attr('rx', 4);
    el.append('text').attr('class', 'node-kind').attr('x', 16).attr('y', 19).text(node.kind);
    el.append('text').attr('class', 'node-title').attr('x', 11).attr('y', 40).text(crop(title(node), 26));
    const tokens = node.tokens == null ? '' : num(node.tokens.total) + ' tokens';
    const metric = join([tokens, status(node) || node.subtype, duration(node.durationMs)]);
    el.append('text').attr('class', 'metric').attr('x', 11).attr('y', 57).text(crop(metric, 34));
    el.append('title').text(join([title(node), metric]));
    const child = laneById.get(node.childSessionId);
    if (child?.parentId !== node.laneId) return;
    const open = visible(child);
    const label = open ? 'Hide lane' : 'Show lane';
    const toggle = el.append('g').attr('class', 'child-toggle').attr('transform', 'translate(130,7)')
      .attr('aria-label', label + ': ' + child.title).attr('aria-expanded', open);
    toggle.append('rect').attr('class', 'toggle-bg').attr('width', 68).attr('height', 17).attr('rx', 4);
    toggle.append('text').attr('class', 'toggle-label').attr('x', 34).attr('y', 12).attr('text-anchor', 'middle').text(label);
    activate(toggle, event => {
      event.stopPropagation();
      if (open) hidden.add(child.id);
      else reveal(child);
      render();
    });
  }

  function render() {
    const boxes = layout();
    bounds = { width: d3.max(boxes, box => box.x + box.w) || width, height: d3.max(boxes, box => box.y + box.h) || height };
    backgrounds.selectAll('*').remove();
    const layers = backgrounds.selectAll('g').data(boxes).join('g').attr('class', 'lane')
      .attr('transform', box => 'translate(' + box.x + ',' + box.y + ')');
    layers.append('rect').attr('width', box => box.w).attr('height', box => box.h).attr('rx', 10);
    layers.append('text').attr('x', 13).attr('y', 24)
      .text(box => crop((box.parentId ? 'Child · ' : 'Root · ') + box.title, Math.floor((box.w - 24) / 7.3)));
    const shownNodes = nodes.filter(node => positions.has(node.id));
    const shownEdges = edges.filter(edge => positions.has(edge.source) && positions.has(edge.target));
    edgeEls = links.selectAll('path').data(shownEdges).join('path')
      .attr('class', edge => 'edge edge-' + edge.kind).attr('d', edgePath)
      .attr('marker-end', edge => 'url(#arrow-' + edge.kind + ')');
    cards.selectAll('*').remove();
    nodeEls = cards.selectAll('g.node').data(shownNodes).join('g').attr('class', 'node')
      .attr('aria-label', node => node.kind + ': ' + crop(title(node), 70))
      .attr('transform', node => {
        const { x, y } = positions.get(node.id);
        return 'translate(' + (x - width / 2) + ',' + y + ')';
      }).each(drawNode);
    activate(nodeEls, (event, node) => { event.stopPropagation(); select(node); });
    if (selected && !positions.has(selected)) selected = undefined;
    d3.select('#empty').property('hidden', shownNodes.length !== 0);
    d3.select('#subagents').attr('aria-pressed', showChildren).property('disabled', lanes.length === 1);
    recolor();
    highlight();
    renderInspector();
  }

  const tokenScale = d3.scaleSequential(d3.interpolateYlGnBu).domain([0, Math.log1p(d3.max(nodes, n => n.tokens?.total) || 1)]);
  const durationScale = d3.scaleSequential(d3.interpolateYlOrRd).domain([0, Math.log1p(d3.max(nodes, n => n.durationMs) || 1)]);
  function recolor() {
    const mode = d3.select('#color-by').property('value');
    nodeEls.style('--tone', n => {
      if (mode === 'tokens') return n.tokens ? tokenScale(Math.log1p(n.tokens.total)) : 'var(--muted)';
      if (mode === 'duration') return n.durationMs != null ? durationScale(Math.log1p(n.durationMs)) : 'var(--muted)';
      if (mode === 'status') {
        const state = status(n);
        if (n.failed || ['error', 'failed'].includes(state)) return 'var(--error)';
        if (['running', 'streaming', 'retrying', 'interrupted'].includes(state)) return 'var(--compaction)';
        return state ? 'var(--prompt)' : 'var(--muted)';
      }
      return 'var(--' + n.kind + ')';
    });
  }

  function highlight() {
    const q = d3.select('#search').property('value').trim().toLowerCase();
    const matching = new Set();
    if (q) nodeEls.each(n => {
      if ([title(n), n.kind, n.messageId, n.laneId, status(n), n.model, n.text, n.reasoning, n.input, n.output, n.summary, n.error]
        .some(value => value?.toLowerCase().includes(q))) matching.add(n.id);
    });
    d3.select('#search-status').text(q ? matching.size + ' visible matches' : '');
    const adjacent = new Set([
      ...(incoming.get(selected) || []).map(edge => edge.source),
      ...(outgoing.get(selected) || []).map(edge => edge.target),
    ]);
    const near = id => id === selected || adjacent.has(id);
    nodeEls.classed('selected', n => n.id === selected).classed('neighbor', n => adjacent.has(n.id))
      .classed('match', n => matching.has(n.id)).classed('fade', n => selected ? !near(n.id) : !!q && !matching.has(n.id));
    const incident = edge => edge.source === selected || edge.target === selected;
    edgeEls.classed('active', edge => !!selected && incident(edge)).classed('fade', edge => !!selected && !incident(edge));
  }

  function fit() {
    const { clientWidth: w, clientHeight: h } = svg.node();
    if (!w || !h) return;
    const k = Math.max(0.025, Math.min(1.25, (w - 36) / bounds.width, (h - 36) / bounds.height));
    svg.call(zoom.transform, d3.zoomIdentity.translate((w - bounds.width * k) / 2, (h - bounds.height * k) / 2).scale(k));
  }

  function center(node) {
    const p = positions.get(node.id);
    if (p) svg.call(zoom.translateTo, p.x, p.y + height / 2);
  }

  function reveal(lane) {
    if (!lane.parentId) return;
    showChildren = true;
    for (let cursor = lane; cursor; cursor = laneById.get(cursor.parentId)) hidden.delete(cursor.id);
  }

  function select(node, move = false) {
    selected = node?.id;
    if (node && !positions.has(node.id)) {
      reveal(laneById.get(node.laneId));
      render();
    } else {
      highlight();
      renderInspector();
    }
    if (node && move) center(node);
  }

  function properties(rows) {
    const dl = inspector.append('dl');
    for (const [key, value] of rows) {
      if (value == null || value === '') continue;
      dl.append('dt').text(key);
      dl.append('dd').text(value);
    }
  }

  function overview() {
    inspector.append('h2').text('Session overview');
    properties([
      ['Root steps', num(summary.steps)], ['All steps', num(summary.totalSteps)], ['Tool calls', num(summary.tools)],
      ['Subagents', num(summary.subagents)], ['Errors', num(summary.errors)], ['Tokens', num(summary.totalTokens)],
      ['Cost', cost(summary.totalCost)], ['Duration', duration(summary.durationMs)],
    ]);
    inspector.append('p').attr('id', 'history-note').text('Counts and costs cover the active context that OpenCode returned for each lane. Earlier compacted history may be absent.');
    inspector.append('h3').text('Loaded lanes');
    inspector.append('div').attr('class', 'links').selectAll('button').data(lanes).join('button')
      .text(lane => join([lane.title, num(lane.steps) + ' steps', num(lane.totalTokens) + ' tokens']))
      .on('click', (_, lane) => {
        const first = byId.get(lane.firstNodeId);
        if (first) select(first, true);
        else { reveal(lane); render(); fit(); }
      });
  }

  function tokenDetails(n) {
    const t = n.tokens;
    if (!t && n.cost == null) return;
    inspector.append('h3').text('Usage');
    if (!t) { properties([['Cost', cost(n.cost)]]); return; }
    const parts = [
      ['New input', t.input, 'prompt'], ['Output', t.output, 'step'],
      ['Reasoning', t.reasoning, 'compaction'], ['Cached read', t.cacheRead, 'subagent'],
      ['Cached write', t.cacheWrite, 'tool'],
    ];
    const bar = inspector.append('div').attr('class', 'bar').attr('aria-hidden', 'true');
    for (const [label, value, tone] of parts) {
      if (value > 0) bar.append('span').style('flex', value).style('background', 'var(--' + tone + ')')
        .attr('title', label + ': ' + num(value));
    }
    const billedInput = t.input + t.cacheRead + t.cacheWrite;
    properties([
      ...parts.map(([label, value]) => [label, num(value)]), ['New', num(t.newTokens)], ['Cached', num(t.cachedTokens)],
      ['Total', num(t.total)], ['Cache hit', billedInput ? num(100 * t.cacheRead / billedInput) + '%' : '—'], ['Cost', cost(n.cost)],
    ]);
  }

  function neighbors(label, adj, side) {
    if (!adj?.length) return;
    inspector.append('h3').text(label);
    inspector.append('div').attr('class', 'links').selectAll('button').data(adj).join('button')
      .text(edge => edge.kind + ' · ' + crop(title(byId.get(edge[side])), 60))
      .on('click', (_, edge) => select(byId.get(edge[side]), true));
  }

  function sections(n) {
    for (const [label, body] of [
      [n.kind === 'prompt' ? 'Prompt' : 'Text', n.text], ['Reasoning', n.reasoning],
      ['Tool Input', n.input], [n.kind === 'shell' ? 'Shell Output' : 'Tool Output', n.output],
      ['Summary', n.summary], ['Error', n.error], ['Retry Error', n.retry?.error],
    ]) {
      if (!body) continue;
      const item = inspector.append('details').property('open', label === 'Prompt' || label === 'Error');
      item.append('summary').text(label);
      item.append('pre').text(body);
    }
  }

  function renderInspector() {
    inspector.selectAll('*').remove();
    const n = byId.get(selected);
    if (!n) { overview(); return; }
    inspector.append('button').text('← Overview').on('click', () => select());
    inspector.append('h3').text('Inspector');
    inspector.append('h2').text(crop(title(n), 100));
    for (const badge of [n.kind, status(n), n.subtype].filter(Boolean)) inspector.append('span').attr('class', 'badge').text(badge);
    properties([
      ['ID', n.messageId], ['Lane', laneById.get(n.laneId).title + ' · ' + n.laneId], ['Call ID', n.callId],
      ['Child session', n.childSessionId], ['Created', date(n.createdAt)], ['Completed', date(n.completedAt)],
      ['Duration', duration(n.durationMs)], ['TTFT', duration(n.ttftMs)], ['Agent', n.agent], ['Model', n.model],
      ['Finish reason', n.finish], ['Retry attempt', n.retry?.attempt], ['Retried at', date(n.retry?.at)],
      ['Tool calls', n.toolCount], ['Files', n.filesCount], ['Skills', n.skills?.join(', ')],
      ['Compaction reason', n.reason], ['Command', n.command], ['Exit', n.exit],
    ]);
    tokenDetails(n);
    neighbors('Upstream', incoming.get(n.id), 'source');
    neighbors('Downstream', outgoing.get(n.id), 'target');
    sections(n);
    inspector.node().scrollTop = 0;
  }

  d3.select('#fit').on('click', fit);
  d3.select('#zoom-in').on('click', () => svg.call(zoom.scaleBy, 1.35));
  d3.select('#zoom-out').on('click', () => svg.call(zoom.scaleBy, 1 / 1.35));
  d3.select('#color-by').on('change', recolor);
  d3.select('#search').on('input', highlight);
  d3.select('#subagents').on('click', () => {
    showChildren = !showChildren;
    if (showChildren) hidden.clear();
    render();
    fit();
  });
  svg.on('click', () => select());
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') select();
    if (event.key.toLowerCase() === 'f' && !event.metaKey && !event.ctrlKey && !event.altKey &&
      !event.target.matches('input, select, textarea, [contenteditable]')) fit();
  });
  render();
  fit();
})();
`;

const partialBanner = (warnings: ReadonlyArray<string>): string => {
  if (warnings.length === 0) return "";
  return `<details id="partial-tree" open><summary>Partial session tree</summary><p>${Bun.escapeHTML(warnings.join("\n"))}</p></details>`;
};

export const composeSession = async (
  payload: SessionDagPayload,
  d3: D3Resolver,
): Promise<Composed> => {
  const bundle = await d3();
  if (!bundle.ok) return bundle;

  const { version, content } = bundle.value;
  const title = `${payload.title} · Session DAG`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="d3-version" content="${Bun.escapeHTML(version)}">
<title>${Bun.escapeHTML(title)}</title>
<script src="vendor/d3.min.js"></script>
<style>${STYLES}</style>
</head>
<body>
<header>
  <div><h1>${Bun.escapeHTML(payload.title)}</h1><small id="session-id">${Bun.escapeHTML(payload.sessionID)}</small><p id="resume"></p>${partialBanner(payload.warnings)}</div>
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
</main>
<script id="session-dag-data" type="application/json">${safeJson(payload)}</script>
<script>${CLIENT}</script>
</body>
</html>`;
  const files = { "index.html": html, "vendor/d3.min.js": content };
  const guarded = generated(html, files);
  if (!guarded.ok) return guarded;

  return {
    ok: true,
    title,
    files,
    warnings: [
      ...payload.warnings,
      `attached the installed d3 ${version} at vendor/d3.min.js`,
      ...guarded.warnings,
    ],
  };
};
