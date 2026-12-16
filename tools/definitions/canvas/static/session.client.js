(() => {
  const data = JSON.parse(document.getElementById("session-dag-data").textContent);
  const { nodes, edges, lanes, summary } = data;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const laneById = new Map(lanes.map((lane) => [lane.id, lane]));
  const laneRows = d3.group(
    nodes,
    (node) => node.laneId,
    (node) => node.rank,
  );
  const incoming = d3.group(edges, (edge) => edge.target);
  const outgoing = d3.group(edges, (edge) => edge.source);
  const hidden = new Set();
  let showChildren = true;
  let selected;

  const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const num = (n) => fmt.format(n);
  const cost = (n) => (n == null ? "" : "$" + n.toFixed(n > 0 && n < 0.01 ? 5 : 2));
  const duration = (ms) =>
    ms == null
      ? ""
      : ms < 1000
        ? num(ms) + " ms"
        : ms < 60000
          ? num(ms / 1000) + " s"
          : num(ms / 60000) + " min";
  const date = (ms) => (ms == null ? "" : new Date(ms).toLocaleString());
  const join = (parts) => parts.filter(Boolean).join(" · ");
  const crop = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const text = (s) => s?.trim().split(/\s+/).join(" ");
  const status = (n) =>
    n.status ||
    n.outcome ||
    (n.kind === "step"
      ? n.error
        ? "error"
        : n.completedAt != null || n.finish
          ? "completed"
          : n.retry
            ? "retrying"
            : "running"
      : "");

  function title(n) {
    switch (n.kind) {
      case "prompt":
        return text(n.text) || n.skills.join(", ") || n.subtype + " prompt";
      case "step":
        return "Step " + n.stepIndex + " · " + n.agent;
      case "tool":
        return n.toolName;
      case "subagent":
        return n.childTitle || n.toolName;
      case "compaction":
        return n.reason + " compaction";
      case "idle":
        return "Turn ended";
      case "shell":
        return n.command || "Shell";
    }
  }

  const summaryLine = join([
    num(summary.steps) + " steps",
    "latest: " + num(summary.latestNewTokens) + " new",
    num(summary.latestCachedTokens) + " cached",
    num(summary.latestTotalTokens) + " total",
    cost(summary.totalCost),
  ]);
  d3.select("#resume").text(summaryLine);
  const inspector = d3.select("#inspector");
  const svg = d3.select("#graph");
  const zoom = d3
    .zoom()
    .scaleExtent([0.025, 4])
    .on("zoom", (event) => scene.attr("transform", event.transform));
  svg.call(zoom).on("dblclick.zoom", null);
  const scene = svg.append("g");
  const backgrounds = scene.append("g");
  const links = scene.append("g");
  const cards = scene.append("g");
  const defs = svg.append("defs");
  for (const [kind, tone] of Object.entries({
    flow: "muted",
    call: "tool",
    return: "step",
    spawn: "subagent",
  })) {
    defs
      .append("marker")
      .attr("id", "arrow-" + kind)
      .attr("viewBox", "0 0 10 10")
      .attr("refX", 9)
      .attr("refY", 5)
      .attr("markerWidth", 6)
      .attr("markerHeight", 6)
      .attr("orient", "auto")
      .append("path")
      .attr("d", "M0 0 L10 5 L0 10 Z")
      .attr("fill", "var(--" + tone + ")");
  }

  const width = 206,
    height = 68,
    column = 224,
    row = 113,
    heading = 39;
  let positions = new Map();
  let edgeEls, nodeEls, bounds;

  function visible(lane) {
    if (!lane.parentId) return true;
    return showChildren && !hidden.has(lane.id) && visible(laneById.get(lane.parentId));
  }

  function layout() {
    positions = new Map();
    let left = 0;
    return lanes.filter(visible).map((lane) => {
      const rows = laneRows.get(lane.id) || new Map();
      const cols = Math.max(1, d3.max(rows.values(), (group) => group.length) || 0);
      const spawn = incoming.get(lane.firstNodeId)?.find((edge) => edge.kind === "spawn");
      const top = Math.max(0, (positions.get(spawn?.source)?.y ?? heading) - heading);
      const box = {
        ...lane,
        x: left,
        y: top,
        w: cols * column + 28,
        h: Math.max(rows.size, 1) * row + heading - 16,
      };
      for (const [rank, group] of rows) {
        group.forEach((node, slot) => {
          positions.set(node.id, {
            x: left + box.w / 2 + (slot - (group.length - 1) / 2) * column,
            y: top + heading + rank * row,
          });
        });
      }
      left += box.w + 62;
      return box;
    });
  }

  function edgePath(edge) {
    const a = positions.get(edge.source),
      b = positions.get(edge.target);
    if (edge.kind === "spawn") {
      const x = a.x + width / 2,
        y = a.y + height / 2;
      const end = b.x - width / 2,
        endY = b.y + height / 2,
        mid = (x + end) / 2;
      return (
        "M" + x + "," + y + " C" + mid + "," + y + " " + mid + "," + endY + " " + end + "," + endY
      );
    }
    const y = a.y + height,
      mid = (y + b.y) / 2;
    return (
      "M" + a.x + "," + y + " C" + a.x + "," + mid + " " + b.x + "," + mid + " " + b.x + "," + b.y
    );
  }

  function activate(selection, handler) {
    return selection
      .attr("tabindex", 0)
      .attr("role", "button")
      .on("click", handler)
      .on("keydown", function (event, datum) {
        if (event.target !== this || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        handler(event, datum);
      });
  }

  function drawNode(node) {
    const el = d3.select(this);
    el.append("rect")
      .attr("class", "card")
      .attr("width", width)
      .attr("height", height)
      .attr("rx", 7);
    el.append("rect")
      .attr("class", "stripe")
      .attr("x", 1)
      .attr("y", 7)
      .attr("width", 3)
      .attr("height", height - 14)
      .attr("rx", 2);
    el.append("rect")
      .attr("class", "kind-bg")
      .attr("x", 11)
      .attr("y", 7)
      .attr("width", 80)
      .attr("height", 17)
      .attr("rx", 4);
    el.append("text").attr("class", "node-kind").attr("x", 16).attr("y", 19).text(node.kind);
    el.append("text")
      .attr("class", "node-title")
      .attr("x", 11)
      .attr("y", 40)
      .text(crop(title(node), 26));
    const tokens = node.tokens == null ? "" : num(node.tokens.total) + " tokens";
    const metric = join([tokens, status(node) || node.subtype, duration(node.durationMs)]);
    el.append("text").attr("class", "metric").attr("x", 11).attr("y", 57).text(crop(metric, 34));
    el.append("title").text(join([title(node), metric]));
    const child = laneById.get(node.childSessionId);
    if (child?.parentId !== node.laneId) return;
    const open = visible(child);
    const label = open ? "Hide lane" : "Show lane";
    const toggle = el
      .append("g")
      .attr("class", "child-toggle")
      .attr("transform", "translate(130,7)")
      .attr("aria-label", label + ": " + child.title)
      .attr("aria-expanded", open);
    toggle
      .append("rect")
      .attr("class", "toggle-bg")
      .attr("width", 68)
      .attr("height", 17)
      .attr("rx", 4);
    toggle
      .append("text")
      .attr("class", "toggle-label")
      .attr("x", 34)
      .attr("y", 12)
      .attr("text-anchor", "middle")
      .text(label);
    activate(toggle, (event) => {
      event.stopPropagation();
      if (open) hidden.add(child.id);
      else reveal(child);
      render();
    });
  }

  function render() {
    const boxes = layout();
    bounds = {
      width: d3.max(boxes, (box) => box.x + box.w) || width,
      height: d3.max(boxes, (box) => box.y + box.h) || height,
    };
    backgrounds.selectAll("*").remove();
    const layers = backgrounds
      .selectAll("g")
      .data(boxes)
      .join("g")
      .attr("class", "lane")
      .attr("transform", (box) => "translate(" + box.x + "," + box.y + ")");
    layers
      .append("rect")
      .attr("width", (box) => box.w)
      .attr("height", (box) => box.h)
      .attr("rx", 10);
    layers
      .append("text")
      .attr("x", 13)
      .attr("y", 24)
      .text((box) =>
        crop((box.parentId ? "Child · " : "Root · ") + box.title, Math.floor((box.w - 24) / 7.3)),
      );
    const shownNodes = nodes.filter((node) => positions.has(node.id));
    const shownEdges = edges.filter(
      (edge) => positions.has(edge.source) && positions.has(edge.target),
    );
    edgeEls = links
      .selectAll("path")
      .data(shownEdges)
      .join("path")
      .attr("class", (edge) => "edge edge-" + edge.kind)
      .attr("d", edgePath)
      .attr("marker-end", (edge) => "url(#arrow-" + edge.kind + ")");
    cards.selectAll("*").remove();
    nodeEls = cards
      .selectAll("g.node")
      .data(shownNodes)
      .join("g")
      .attr("class", "node")
      .attr("aria-label", (node) => node.kind + ": " + crop(title(node), 70))
      .attr("transform", (node) => {
        const { x, y } = positions.get(node.id);
        return "translate(" + (x - width / 2) + "," + y + ")";
      })
      .each(drawNode);
    activate(nodeEls, (event, node) => {
      event.stopPropagation();
      select(node);
    });
    if (selected && !positions.has(selected)) selected = undefined;
    d3.select("#empty").property("hidden", shownNodes.length !== 0);
    d3.select("#subagents")
      .attr("aria-pressed", showChildren)
      .property("disabled", lanes.length === 1);
    recolor();
    highlight();
    renderInspector();
  }

  const tokenScale = d3
    .scaleSequential(d3.interpolateYlGnBu)
    .domain([0, Math.log1p(d3.max(nodes, (n) => n.tokens?.total) || 1)]);
  const durationScale = d3
    .scaleSequential(d3.interpolateYlOrRd)
    .domain([0, Math.log1p(d3.max(nodes, (n) => n.durationMs) || 1)]);
  function recolor() {
    const mode = d3.select("#color-by").property("value");
    nodeEls.style("--tone", (n) => {
      if (mode === "tokens")
        return n.tokens ? tokenScale(Math.log1p(n.tokens.total)) : "var(--muted)";
      if (mode === "duration")
        return n.durationMs != null ? durationScale(Math.log1p(n.durationMs)) : "var(--muted)";
      if (mode === "status") {
        const state = status(n);
        if (n.failed || ["error", "failed"].includes(state)) return "var(--error)";
        if (["running", "streaming", "retrying", "interrupted"].includes(state))
          return "var(--compaction)";
        return state ? "var(--prompt)" : "var(--muted)";
      }
      return "var(--" + n.kind + ")";
    });
  }

  function highlight() {
    const q = d3.select("#search").property("value").trim().toLowerCase();
    const matching = new Set();
    if (q)
      nodeEls.each((n) => {
        if (
          [
            title(n),
            n.kind,
            n.messageId,
            n.laneId,
            status(n),
            n.model,
            n.text,
            n.reasoning,
            n.input,
            n.output,
            n.summary,
            n.error,
          ].some((value) => value?.toLowerCase().includes(q))
        )
          matching.add(n.id);
      });
    d3.select("#search-status").text(q ? matching.size + " visible matches" : "");
    const adjacent = new Set([
      ...(incoming.get(selected) || []).map((edge) => edge.source),
      ...(outgoing.get(selected) || []).map((edge) => edge.target),
    ]);
    const near = (id) => id === selected || adjacent.has(id);
    nodeEls
      .classed("selected", (n) => n.id === selected)
      .classed("neighbor", (n) => adjacent.has(n.id))
      .classed("match", (n) => matching.has(n.id))
      .classed("fade", (n) => (selected ? !near(n.id) : !!q && !matching.has(n.id)));
    const incident = (edge) => edge.source === selected || edge.target === selected;
    edgeEls
      .classed("active", (edge) => !!selected && incident(edge))
      .classed("fade", (edge) => !!selected && !incident(edge));
  }

  function fit() {
    const { clientWidth: w, clientHeight: h } = svg.node();
    if (!w || !h) return;
    const k = Math.max(0.025, Math.min(1.25, (w - 36) / bounds.width, (h - 36) / bounds.height));
    svg.call(
      zoom.transform,
      d3.zoomIdentity.translate((w - bounds.width * k) / 2, (h - bounds.height * k) / 2).scale(k),
    );
  }

  function center(node) {
    const p = positions.get(node.id);
    if (p) svg.call(zoom.translateTo, p.x, p.y + height / 2);
  }

  function reveal(lane) {
    if (!lane.parentId) return;
    showChildren = true;
    for (let cursor = lane; cursor; cursor = laneById.get(cursor.parentId))
      hidden.delete(cursor.id);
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
    const dl = inspector.append("dl");
    for (const [key, value] of rows) {
      if (value == null || value === "") continue;
      dl.append("dt").text(key);
      dl.append("dd").text(value);
    }
  }

  function overview() {
    inspector.append("h2").text("Session overview");
    properties([
      ["Root steps", num(summary.steps)],
      ["All steps", num(summary.totalSteps)],
      ["Tool calls", num(summary.tools)],
      ["Subagents", num(summary.subagents)],
      ["Errors", num(summary.errors)],
      ["Tokens", num(summary.totalTokens)],
      ["Cost", cost(summary.totalCost)],
      ["Duration", duration(summary.durationMs)],
    ]);
    inspector
      .append("p")
      .attr("id", "history-note")
      .text(
        "Counts and costs cover the active context that OpenCode returned for each lane. Earlier compacted history may be absent.",
      );
    inspector.append("h3").text("Loaded lanes");
    inspector
      .append("div")
      .attr("class", "links")
      .selectAll("button")
      .data(lanes)
      .join("button")
      .text((lane) =>
        join([lane.title, num(lane.steps) + " steps", num(lane.totalTokens) + " tokens"]),
      )
      .on("click", (_, lane) => {
        const first = byId.get(lane.firstNodeId);
        if (first) select(first, true);
        else {
          reveal(lane);
          render();
          fit();
        }
      });
  }

  function tokenDetails(n) {
    const t = n.tokens;
    if (!t && n.cost == null) return;
    inspector.append("h3").text("Usage");
    if (!t) {
      properties([["Cost", cost(n.cost)]]);
      return;
    }
    const parts = [
      ["New input", t.input, "prompt"],
      ["Output", t.output, "step"],
      ["Reasoning", t.reasoning, "compaction"],
      ["Cached read", t.cacheRead, "subagent"],
      ["Cached write", t.cacheWrite, "tool"],
    ];
    const bar = inspector.append("div").attr("class", "bar").attr("aria-hidden", "true");
    for (const [label, value, tone] of parts) {
      if (value > 0)
        bar
          .append("span")
          .style("flex", value)
          .style("background", "var(--" + tone + ")")
          .attr("title", label + ": " + num(value));
    }
    const billedInput = t.input + t.cacheRead + t.cacheWrite;
    properties([
      ...parts.map(([label, value]) => [label, num(value)]),
      ["New", num(t.newTokens)],
      ["Cached", num(t.cachedTokens)],
      ["Total", num(t.total)],
      ["Cache hit", billedInput ? num((100 * t.cacheRead) / billedInput) + "%" : "—"],
      ["Cost", cost(n.cost)],
    ]);
  }

  function neighbors(label, adj, side) {
    if (!adj?.length) return;
    inspector.append("h3").text(label);
    inspector
      .append("div")
      .attr("class", "links")
      .selectAll("button")
      .data(adj)
      .join("button")
      .text((edge) => edge.kind + " · " + crop(title(byId.get(edge[side])), 60))
      .on("click", (_, edge) => select(byId.get(edge[side]), true));
  }

  function sections(n) {
    for (const [label, body] of [
      [n.kind === "prompt" ? "Prompt" : "Text", n.text],
      ["Reasoning", n.reasoning],
      ["Tool Input", n.input],
      [n.kind === "shell" ? "Shell Output" : "Tool Output", n.output],
      ["Summary", n.summary],
      ["Error", n.error],
      ["Retry Error", n.retry?.error],
    ]) {
      if (!body) continue;
      const item = inspector
        .append("details")
        .property("open", label === "Prompt" || label === "Error");
      item.append("summary").text(label);
      item.append("pre").text(body);
    }
  }

  function renderInspector() {
    inspector.selectAll("*").remove();
    const n = byId.get(selected);
    if (!n) {
      overview();
      return;
    }
    inspector
      .append("button")
      .text("← Overview")
      .on("click", () => select());
    inspector.append("h3").text("Inspector");
    inspector.append("h2").text(crop(title(n), 100));
    for (const badge of [n.kind, status(n), n.subtype].filter(Boolean))
      inspector.append("span").attr("class", "badge").text(badge);
    properties([
      ["ID", n.messageId],
      ["Lane", laneById.get(n.laneId).title + " · " + n.laneId],
      ["Call ID", n.callId],
      ["Child session", n.childSessionId],
      ["Created", date(n.createdAt)],
      ["Completed", date(n.completedAt)],
      ["Duration", duration(n.durationMs)],
      ["TTFT", duration(n.ttftMs)],
      ["Agent", n.agent],
      ["Model", n.model],
      ["Finish reason", n.finish],
      ["Retry attempt", n.retry?.attempt],
      ["Retried at", date(n.retry?.at)],
      ["Tool calls", n.toolCount],
      ["Files", n.filesCount],
      ["Skills", n.skills?.join(", ")],
      ["Compaction reason", n.reason],
      ["Command", n.command],
      ["Exit", n.exit],
    ]);
    tokenDetails(n);
    neighbors("Upstream", incoming.get(n.id), "source");
    neighbors("Downstream", outgoing.get(n.id), "target");
    sections(n);
    inspector.node().scrollTop = 0;
  }

  d3.select("#fit").on("click", fit);
  d3.select("#zoom-in").on("click", () => svg.call(zoom.scaleBy, 1.35));
  d3.select("#zoom-out").on("click", () => svg.call(zoom.scaleBy, 1 / 1.35));
  d3.select("#color-by").on("change", recolor);
  d3.select("#search").on("input", highlight);
  d3.select("#subagents").on("click", () => {
    showChildren = !showChildren;
    if (showChildren) hidden.clear();
    render();
    fit();
  });
  svg.on("click", () => select());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") select();
    if (
      event.key.toLowerCase() === "f" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.target.matches("input, select, textarea, [contenteditable]")
    )
      fit();
  });
  render();
  fit();
})();
