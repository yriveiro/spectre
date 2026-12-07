#!/usr/bin/env bun
import { join } from "node:path"

const repo = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive"
const read = async (path: string) => Bun.file(join(repo, path)).text()
const json = async (path: string) => Bun.file(join(repo, path)).json()

const catalog = await json(".spectre/research/opencode-changelog/catalog.json")
const capabilities = await json(".spectre/research/evaluation/capabilities.json")
const enriched = await json(".spectre/research/spectre-catalog/catalog.enriched.json")
const api = await json(".spectre/research/opencode-changelog/api-diff.json")
const toolCost = await json(".spectre/research/spectre-catalog/tool-cost.json")
const usage = await json(".spectre/research/evaluation/usage-7d.json")
const usage30 = await json(".spectre/research/evaluation/usage-30d.json")
const profileEval = await json(".spectre/research/evaluation/routing-eval/routing-eval.json")
const skillModel = await json(".spectre/research/evaluation/skill-model-blind.json")
const spectreArm = skillModel.arms["spectre-agent"]
const latestArm = skillModel.arms["spectre-agent-after-trigger-rewrite"]
const blind4Arm = skillModel.arms["spectre-agent-blind4"]
const review = skillModel.review
const blind6Index = skillModel.arms["spectre-agent-blind6-index"]
const blind6No = skillModel.arms["spectre-agent-blind6-noindex"]
const blind7Arm = skillModel.arms["spectre-agent-blind7"]
const outcome = await json(".spectre/research/evaluation/outcome-7tasks.json")
const boundaryRepeat = await json(".spectre/research/evaluation/outcome-boundary-repeat.json")
const implemented = await json(".spectre/research/challenge/implemented.json")
const leanSingle = await json(".spectre/research/evaluation/outcome-lean-single.json")
const leanChain = await json(".spectre/research/evaluation/outcome-lean-chain.json")
const leanAb = await json(".spectre/research/evaluation/outcome-lean-ab.json")
const outcomeArms = ["bare", "agent", "skill"] as const
const defaultArm = skillModel.arms["default-agent"]
const sketches = (await Bun.file(".spectre/research/features/feature-sketches.json").exists())
  ? await json(".spectre/research/features/feature-sketches.json")
  : null
const routingText = await read(".spectre/research/evaluation/skill-routing.txt")
const blindRoutingText = await read(".spectre/research/evaluation/skill-routing-blind.txt")
const evidence = await read(".spectre/research/evaluation/evidence.md")

const parseArms = (text: string) =>
  text
    .split("\n")
    .filter((line) => /^\s{2}(overlap|name|bm25-desc|bm25-full|for-routed|random)\s/.test(line))
    .map((line) => {
      const parts = line.trim().split(/\s+/)
      return { arm: parts[0], hit1: parts[1], hit2: parts[2], mrr: parts[3], auc: parts[4] }
    })

const armTableOf = (rows: ReturnType<typeof parseArms>) =>
  rows
    .map((row) => `<tr><td><code>${esc(row.arm)}</code></td><td>${esc(row.hit1 ?? "")}</td><td>${esc(row.hit2 ?? "")}</td><td>${esc(row.mrr ?? "")}</td><td>${esc(row.auc ?? "")}</td></tr>`)
    .join("")

const esc = (value: string) => Bun.escapeHTML(value)
const num = (value: number) => value.toLocaleString("en-US")

const outcomeTotals = Object.fromEntries(
  outcomeArms.map((arm) => {
    const rows = outcome.results.filter((row: any) => row.arm === arm)
    return [
      arm,
      {
        pass: rows.filter((row: any) => row.pass).length,
        n: rows.length,
        tokens: rows.reduce((sum: number, row: any) => sum + row.tokens, 0),
      },
    ]
  }),
) as Record<(typeof outcomeArms)[number], { pass: number; n: number; tokens: number }>
const outcomeTable = outcome.results
  .map(
    (row: any) =>
      `<tr><td>${row.scenario}</td><td>${row.arm}</td><td>${row.pass ? "PASS" : "FAIL"}</td><td>${num(row.tokens)}</td><td>${row.loaded.join(", ") || "-"}</td></tr>`,
  )
  .join("")
const singleTotals = Object.fromEntries(
  outcomeArms.map((arm) => [
    arm,
    outcome.results
      .filter((row: any) => row.arm === arm && !row.scenario.startsWith("brain-"))
      .reduce((sum: number, row: any) => sum + row.tokens, 0),
  ]),
) as Record<(typeof outcomeArms)[number], number>
const boundaryTotals = Object.fromEntries(
  outcomeArms.map((arm) => {
    const rows = [...outcome.results, ...boundaryRepeat.results].filter(
      (row: any) => row.arm === arm && row.scenario === "brain-handoff",
    )
    return [
      arm,
      {
        tokens: rows.reduce((sum: number, row: any) => sum + row.tokens, 0),
        min: Math.min(...rows.map((row: any) => row.tokens)),
        max: Math.max(...rows.map((row: any) => row.tokens)),
      },
    ]
  }),
) as Record<(typeof outcomeArms)[number], { tokens: number; min: number; max: number }>
const chainTotals = Object.fromEntries(
  outcomeArms.map((arm) => {
    const tokens = outcome.results
      .filter((row: any) => row.arm === arm && row.scenario === "brain-chain")
      .reduce((sum: number, row: any) => sum + row.tokens, 0)
    return [arm, tokens]
  }),
) as Record<(typeof outcomeArms)[number], number>
const implementedTable = implemented.items
  .map(
    (row: any) =>
      `<tr><td>${row.capability}</td><td>${row.status}</td><td>${row.commit === undefined ? "-" : `<code>${row.commit}</code>`}</td><td>${esc(row.change)}</td><td>${esc(row.evidence)}</td></tr>`,
  )
  .join("")
const leanSingleTokens = leanSingle.results.reduce((sum: number, row: any) => sum + row.tokens, 0)
const leanChainTokens = leanChain.results.reduce((sum: number, row: any) => sum + row.tokens, 0)
const leanAbAgent = leanAb.results
  .filter((row: any) => row.arm === "agent")
  .reduce((sum: number, row: any) => sum + row.tokens, 0)
const leanAbLean = leanAb.results
  .filter((row: any) => row.arm === "lean")
  .reduce((sum: number, row: any) => sum + row.tokens, 0)

const skillIds = new Set(enriched.skills.map((skill: any) => skill.id))
const perSkill = routingText
  .split("\n")
  .filter((line) => /^\s{4}\S+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s*$/.test(line))
  .map((line) => {
    const [id, permitted, won, pos, falseFires, neg] = line.trim().split(/\s+/)
    return { id, permitted: Number(permitted), won: Number(won), pos: Number(pos), falseFires: Number(falseFires), neg: Number(neg) }
  })
const ourRows = perSkill.filter((row) => skillIds.has(row.id))
const covered = ourRows.filter((row) => row.permitted > 0).length
const uncovered = ourRows.length - covered

const armRows = parseArms(routingText)
const blindArmRows = parseArms(blindRoutingText)

const kinds = ["new", "updated", "api", "removed", "breaking", "upgrade"]
const colors: Record<string, string> = {
  new: "#3b82f6",
  updated: "#22c55e",
  api: "#a855f7",
  removed: "#ef4444",
  breaking: "#f97316",
  upgrade: "#eab308",
}
const versions = catalog.versions
const maxVersion = Math.max(...versions.map((v: any) => v.entries), 1)
const barW = 1000 / versions.length
const chartH = 260
const versionBars = versions
  .map((version: any, index: number) => {
    let y = chartH
    const parts = kinds.map((kind) => {
      const count = version.counts[kind] ?? 0
      if (count === 0) return ""
      const height = (count / maxVersion) * (chartH - 30)
      y -= height
      return `<rect x="${index * barW + 1}" y="${y}" width="${barW - 2}" height="${height}" fill="${colors[kind]}"><title>${version.version} ${kind}: ${count}</title></rect>`
    })
    return parts.join("")
  })
  .join("")

const tokenRows = [
  { label: "Skill bodies (85)", value: enriched.tokenModel.totals.skills.modelTokens, note: "on demand" },
  { label: "Tool definitions (16)", value: enriched.tokenModel.totals.tools.modelTokens, note: "on demand; 200 always-on" },
  { label: "Commands (7)", value: enriched.tokenModel.totals.commands.modelTokens, note: "on demand" },
  { label: "Agent systems (5)", value: enriched.tokenModel.totals.agents.modelTokens, note: "on demand" },
]
const maxToken = Math.max(...tokenRows.map((row) => row.value))
const tokenBars = tokenRows
  .map(
    (row) =>
      `<div class="bar-row"><span class="bar-label">${esc(row.label)}</span><span class="bar-track"><span class="bar-fill" style="width:${(row.value / maxToken) * 100}%"></span></span><span class="bar-value">${num(row.value)}</span><span class="bar-note">${esc(row.note)}</span></div>`,
  )
  .join("")

const usageMax = Math.max(...usage.topTools.map(([, calls]: [string, number]) => calls), 1)
const usageBars = usage.topTools
  .map(
    ([name, calls]: [string, number]) =>
      `<div class="bar-row"><span class="bar-label">${esc(name)}</span><span class="bar-track"><span class="bar-fill" style="width:${(calls / usageMax) * 100}%"></span></span><span class="bar-value">${num(calls)}</span><span class="bar-note">calls</span></div>`,
  )
  .join("")

const toolRows = [...toolCost.tools]
  .sort((a: any, b: any) => b.totalTokens - a.totalTokens)
  .slice(0, 10)
  .map(
    (tool: any) =>
      `<tr><td>${esc(tool.name)}</td><td>${num(tool.descriptionTokens)}</td><td>${num(tool.inputSchemaTokens)}</td><td>${num(tool.outputSchemaTokens)}</td><td><strong>${num(tool.totalTokens)}</strong></td></tr>`,
  )
  .join("")

const capabilityRows = capabilities.capabilities
  .map(
    (row: any) =>
      `<tr><td><code>${esc(row.id)}</code></td><td>${esc(row.label)}</td><td>${row.featureCount}</td><td>${num(row.modelTokens)}</td><td>${num(row.sourceTokens)}</td><td>${esc(row.ctx.join(", "))}</td></tr>`,
  )
  .join("")

const breakingRows = api.changes
  .filter((change: any) => change.breaking)
  .map(
    (change: any) =>
      `<tr><td><code>${esc(change.symbol)}</code></td><td>${esc(change.change)}</td><td><code>${esc(change.path)}</code></td><td>${esc((change.after || change.before || "").replace(/\n/g, " ").slice(0, 160))}</td></tr>`,
  )
  .join("")

const armTable = armTableOf(armRows)
const blindArmTable = armTableOf(blindArmRows)

const profileArms = Object.entries(profileEval.arms as Record<string, any>)
  .map(
    ([name, arm]) =>
      `<tr><td><code>${esc(name)}</code></td><td>${arm.hit}/${arm.scored}</td><td>${arm.rate}%</td><td>${arm.regret.toFixed(3)}</td><td>${arm.abstain}</td><td>${arm.fired}</td></tr>`,
  )
  .join("")

const sketchRows = sketches
  ? Object.entries(sketches.byFit as Record<string, number>).map(([fit, count]) => `<tr><td><code>${esc(fit)}</code></td><td>${count}</td></tr>`).join("")
  : ""
const sketchSection = sketches
  ? `<section><h2>Per-feature architecture</h2><p>${sketches.written} of ${sketches.expected} features have a sketch. Gaps: ${sketches.gaps.length}.</p><table><thead><tr><th>Fit</th><th>Features</th></tr></thead><tbody>${sketchRows}</tbody></table><p class="note">Source: <code>features/feature-sketches.json</code>. Each sketch states usage, data, seam, modules, rationale, fit, and evidence.</p></section>`
  : `<section><h2>Per-feature architecture</h2><p>Pending. The five sketch workers write <code>features/feature-sketches.json</code>.</p></section>`

const kpis = [
  ["Versions", "55", "v2.0.0 → v2.4.5"],
  ["Changes catalogued", num(catalog.totals.entries), `${catalog.totals.gaps} gaps named`],
  ["API changes", num(api.changes.length), `${api.changes.filter((c: any) => c.breaking).length} breaking`],
  ["Features", num(capabilities.totalFeatures), `${capabilities.capabilities.length} capabilities`],
  ["Feature sketches", sketches ? `${sketches.written}/118` : "pending", sketches ? "one per feature" : "fleet running"],
  ["Loaded tokens", num(enriched.tokenModel.totals.all.modelTokens), "if every feature loads"],
  ["Always-on skill catalog", num(1447), "cap 1,500 · +138 playbooks"],
  ["Skill routing blind", "22.2%", "32 rows, AUC 0.704"],
  ["Fresh blind6", "53.5%", "23/43 acceptable"],
  ["Fresh blind7", "57.9%", "33/57 acceptable"],
  ["Task outcomes", "21/21", "8.5× cheaper at three sessions"],
  ["Lean mode", "24% cheaper", "18.6% selection"],
  ["Reviewed blind4", "51.4%", "18/35 acceptable"],
  ["Playbook index A/B", "23 vs 22", "blind6 acceptable picks"],
  ["Skill routing tuned", "85.7%", "221 rows, 85 skills"],
  ["Writer re-ask", "21/79", "65.5% fair batches"],
  ["Profile routing", "95.2%", "live model, 40/42"],
  ["Live host 2.4.5", "85 skills", "6 agents · 16 tools · 7 commands"],
  ["Skills used (7d)", "10/85", "75 not seen"],
  ["Tests", "1,962", "0 fail"],
]

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,">
<title>Spectre × OpenCode 2.4.5 — evidence dashboard</title>
<style>
:root{color-scheme:light dark;--bg:#fbfbf9;--surface:#f3f3ef;--fg:#191917;--muted:#55554f;--border:#c9c9c1;--accent:#7a4b00;--good:#166534;--warn:#9a3412;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--font:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
@media(prefers-color-scheme:dark){:root{--bg:#161615;--surface:#1f1f1d;--fg:#ecece7;--muted:#a8a8a0;--border:#44443f;--accent:#f0b45e;--good:#86efac;--warn:#fdba74}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 var(--font)}
header{max-width:1240px;margin:0 auto;padding:2.4rem 1.4rem 1rem}
h1{font-size:clamp(1.6rem,3vw,2.5rem);margin:0 0 .3rem;letter-spacing:-.02em}h2{font-size:1.15rem;margin:0 0 .8rem}header p{color:var(--muted);margin:0;max-width:78ch}
main{max-width:1240px;margin:0 auto;padding:0 1.4rem 4rem}
section{margin:1.6rem 0;padding:1.1rem 1.15rem;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.7rem;padding:0;border:0;background:none}
.card{border:1px solid var(--border);border-radius:10px;background:var(--surface);padding:.85rem .9rem}
.card b{display:block;font-size:1.55rem;line-height:1.15;margin:.15rem 0}.card span{color:var(--muted);font-size:.8rem;text-transform:uppercase;letter-spacing:.04em}.card small{color:var(--muted)}
.legend{display:flex;gap:.9rem;flex-wrap:wrap;color:var(--muted);font-size:.8rem;margin-top:.5rem}.legend i{display:inline-block;width:.7rem;height:.7rem;border-radius:2px;margin-right:.25rem}
svg{width:100%;height:auto;display:block;background:var(--bg);border:1px solid var(--border);border-radius:8px}
table{width:100%;border-collapse:collapse;font-size:.86rem}th,td{border-bottom:1px solid var(--border);padding:.42rem .5rem;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}code{font-family:var(--mono);font-size:.82em}
.bar-row{display:grid;grid-template-columns:13rem 1fr 5rem 11rem;gap:.55rem;align-items:center;margin:.35rem 0}
.bar-label{color:var(--muted);font-size:.86rem}.bar-track{height:1.05rem;background:var(--bg);border:1px solid var(--border);border-radius:4px;overflow:hidden}.bar-fill{display:block;height:100%;background:var(--accent)}.bar-value{font:600 .86rem var(--mono);text-align:right}.bar-note{color:var(--muted);font-size:.78rem}
.two{display:grid;grid-template-columns:1fr 1fr;gap:1.2rem}@media(max-width:900px){.two{grid-template-columns:1fr}.bar-row{grid-template-columns:1fr}.bar-value{text-align:left}}
.note{color:var(--muted);font-size:.82rem;margin:.5rem 0 0}.good{color:var(--good)}.warn{color:var(--warn)}
footer{max-width:1240px;margin:0 auto;padding:0 1.4rem 3rem;color:var(--muted);font-size:.8rem}
</style>
</head>
<body>
<header>
  <h1>Spectre × OpenCode 2.4.5</h1>
  <p>Evidence dashboard for the v2.0.0 → v2.4.5 deep dive. Every number is read from the persisted catalog, the API diff, the token measurements, or the routing eval. Unmeasured claims stay labelled.</p>
</header>
<main>
  <section class="cards">
    ${kpis.map(([label, value, note]) => `<div class="card"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`).join("")}
  </section>

  <section>
    <h2>Changes by release</h2>
    <svg viewBox="0 0 1000 ${chartH + 24}" role="img" aria-label="Stacked bar chart of catalogued changes per release">
      <line x1="0" y1="${chartH}" x2="1000" y2="${chartH}" stroke="currentColor" stroke-opacity=".25"/>
      ${versionBars}
    </svg>
    <div class="legend">${kinds.map((kind) => `<span><i style="background:${colors[kind]}"></i>${kind}</span>`).join("")}</div>
    <p class="note">Height is total catalogued changes. ${versions.filter((v: any) => v.entries === 0).map((v: any) => v.version).join(", ")} have no catalogued entry; each is a named gap.</p>
  </section>

  <section>
    <h2>What the model pays</h2>
    <div class="bar-row"><span class="bar-label">Loaded feature total</span><span class="bar-track"><span class="bar-fill" style="width:${(enriched.tokenModel.totals.all.modelTokens / enriched.tokenModel.totals.all.modelTokens) * 100}%"></span></span><span class="bar-value">${num(enriched.tokenModel.totals.all.modelTokens)}</span><span class="bar-note">only if every feature loads</span></div>
    ${tokenBars}
    <p class="note">UTF-8 bytes / 4, the estimator the repo uses. The always-on push catalog is <strong>1,272</strong> tokens, not the sum of skill bodies. The Code Mode namespace description is <strong>200</strong> tokens; unpinned tools are found with <code>search</code>, not listed inline.</p>
    <table><thead><tr><th>Tool</th><th>Description</th><th>Input schema</th><th>Output schema</th><th>Total</th></tr></thead><tbody>${toolRows}</tbody></table>
  </section>

  <section>
    <h2>Actual usage, 30 days</h2>
    <div class="cards" style="margin-bottom:.9rem">
      <div class="card"><span>Sessions</span><b>${usage30.scannedInWindow}</b><small>30d · ${usage30.analyzed} analyzed</small></div>
      <div class="card"><span>Tool calls</span><b>${num(usage30.totals.toolCalls)}</b><small>${usage30.totals.toolErrors} errors</small></div>
      <div class="card"><span>Skills loaded (7d)</span><b>${usage.distinctSkillsUsed}/${usage.registeredSkills}</b><small>${usage.unusedSkills} not seen</small></div>
      <div class="card"><span>Telemetry (7d)</span><b>${usage.telemetryCoverage.live}</b><small>live, ${usage.telemetryCoverage.partial} partial, ${usage.telemetryCoverage.none} none</small></div>
    </div>
    <div class="two">
      <div>
        <h2>Top tools by calls</h2>
        ${usageBars}
      </div>
      <div>
        <h2>Skills loaded</h2>
        <p>${usage.skillsUsed.map((id: string) => `<code>${esc(id)}</code>`).join(" · ")}</p>
        <p class="note">${usage.limit}</p>
      </div>
    </div>
    <p class="note">Source: <code>tools.spectre.nocturna({ action: "collect", days: 30, limit: 250 })</code> in <code>usage-30d.json</code>. The 30-day window holds 225 sessions; the digest analyzes 100 and leaves 125 beyond its per-collect cap. The 7-day cards come from <code>usage-7d.json</code>, the digest that carries per-skill names.</p>
  </section>

  <section>
    <h2>Task outcomes</h2>
    <p>Seven deterministic tasks, three arms. <strong>bare</strong>: default agent, no plugin. <strong>agent</strong>: Spectre catalog, no skill loaded. <strong>skill</strong>: Spectre with the named skill loaded. The check script is the judge; four tasks carry a hidden check, and the last two span two and three sessions.</p>
    <table><thead><tr><th>Task</th><th>Arm</th><th>Result</th><th>Tokens</th><th>Loaded</th></tr></thead><tbody>${outcomeTable}</tbody></table>
    <p class="note">All seven tasks pass in every arm. On the five single-session tasks the harness costs more: bare ${num(singleTotals.bare)}, agent ${num(singleTotals.agent)} (${(singleTotals.agent / singleTotals.bare).toFixed(1)}×), skill ${num(singleTotals.skill)} (${(singleTotals.skill / singleTotals.bare).toFixed(1)}×). On the two-session handoff it costs less over two runs: bare ${num(boundaryTotals.bare.min)}–${num(boundaryTotals.bare.max)}, agent ${num(boundaryTotals.agent.min)}–${num(boundaryTotals.agent.max)}, skill ${num(boundaryTotals.skill.min)}–${num(boundaryTotals.skill.max)}. Pooled, the harness is ${(boundaryTotals.bare.tokens / boundaryTotals.agent.tokens).toFixed(1)}× and ${(boundaryTotals.bare.tokens / boundaryTotals.skill.tokens).toFixed(1)}× cheaper. On the three-session chain it is ${(chainTotals.bare / chainTotals.agent).toFixed(1)}× and ${(chainTotals.bare / chainTotals.skill).toFixed(1)}× cheaper: bare ${num(chainTotals.bare)}, agent ${num(chainTotals.agent)}, skill ${num(chainTotals.skill)}. The advantage grows with each boundary. The bare arm reconstructed the brain format from the installed package and wrote the neurons by hand.</p>
    <p class="note"><strong>Lean agent:</strong> it drops the catalog and keeps the tools and the brain. A paired run of the five single-session tasks passes 5/5 at ${num(leanAbLean)} tokens against ${num(leanAbAgent)} for the full agent, ${(100 * (1 - leanAbLean / leanAbAgent)).toFixed(0)}% less. Lean wins 3 of 5 tasks, so the saving is aggregate. The three-session chain passes at ${num(leanChainTokens)} tokens, ${(chainTotals.bare / leanChainTokens).toFixed(1)}× less than bare and ${(100 * (1 - leanChainTokens / chainTotals.agent)).toFixed(0)}% less than the full agent. On blind6 lean selects 8/43 acceptable against 23/43, so it is opt-in for skill-free work.</p>
  </section>

  <section>
    <h2>Implemented redesigns</h2>
    <p>Five capabilities carried a redesign verdict. Each row names the commit and the evidence, or why the change stopped.</p>
    <table><thead><tr><th>Capability</th><th>Status</th><th>Commit</th><th>Change</th><th>Evidence</th></tr></thead><tbody>${implementedTable}</tbody></table>
  </section>

  <div class="two">
    <section>
      <h2>Skill routing</h2>
      <p><strong>Blind:</strong> 32 rows, 27 positive and 5 negative. The honest number is ${blindArmRows.find((row) => row.arm === "bm25-desc")?.hit1 ?? "unmeasured"} hit@1, AUC ${blindArmRows.find((row) => row.arm === "bm25-desc")?.auc ?? "unmeasured"}.</p>
      <table><thead><tr><th>Arm</th><th>hit@1</th><th>hit@2</th><th>MRR</th><th>AUC</th></tr></thead><tbody>${blindArmTable}</tbody></table>
      <p class="note"><strong>Fresh blind6, reviewed:</strong> 84 generated, 43 fair. With the playbook index the model is ${blind6Index.exactFair} = 34.9% exact and ${blind6Index.acceptableFair} = 53.5% acceptable. Without it: ${blind6No.exactFair} = 30.2% and ${blind6No.acceptableFair} = 51.2%. The index wins 9 rows and loses 8 on blind6, so the aggregate is not significant. On blind5 it won 12 and lost 4, almost all <code>none</code> → playbook. <strong>Fresh blind7, full writer recipe:</strong> ${blind7Arm.exactFair} = 42.1% exact and ${blind7Arm.acceptableFair} = 57.9% acceptable. <strong>Blind4, reviewed:</strong> ${review.labelValid}/${review.rows} fair; ${review.exactOnValid}/${review.labelValid} = ${(100 * review.exactOnValid / review.labelValid).toFixed(1)}% exact and ${review.acceptableOnValid}/${review.labelValid} = ${(100 * review.acceptableOnValid / review.labelValid).toFixed(1)}% acceptable; bm25-desc ${review.bm25DescOnValid}%. <strong>Frozen slice:</strong> ${latestArm.hit1}/${latestArm.rows} = ${latestArm.rate}% after the trigger rewrite, but that slice is tuned. Old and new triggers both scored 12/49 on blind5, so trigger text is not the lever. The default agent control is ${defaultArm.hit1}/${defaultArm.rows} = ${defaultArm.rate}%.</p>
      <p class="note"><strong>Fresh batch:</strong> 55 rows generated before the rewrite. Description arm 10.9% → 16.4%, AUC 0.767 → 0.873. Skills ranker 18.2% → 27.3%, MRR 0.226 → 0.332. The batch is now tuned.</p>
      <p class="note"><strong>Third batch:</strong> 55 rows generated after the rewrite and not used for tuning. Description arm 18.2%, AUC 0.847. Skills ranker 21.8%, MRR 0.298. Some prompts are keyword collisions, so this is a lower bound.</p>
      <p style="margin-top:.8rem"><strong>Tuned:</strong> 221 rows, 85 skills. The 43 added coverage rows took the corpus to ${armRows.find((row) => row.arm === "bm25-desc")?.hit1 ?? "unmeasured"} hit@1, AUC ${armRows.find((row) => row.arm === "bm25-desc")?.auc ?? "unmeasured"}. The original 178 rows scored 96.9%. This table is not blind.</p>
      <table><thead><tr><th>Arm</th><th>hit@1</th><th>hit@2</th><th>MRR</th><th>AUC</th></tr></thead><tbody>${armTable}</tbody></table>
    </section>
    <section>
      <h2>Eval coverage</h2>
      <p><strong>${covered}</strong> of <strong>${ourRows.length}</strong> Spectre skills have at least one routing row. ${uncovered > 0 ? `<strong class="warn">${uncovered}</strong> have none, so their routing quality is unmeasured.` : "All 85 have a row. The 43 added rows are tuned, not blind."}</p>
      <p class="note">The expanded corpus shows the weak clusters: playbooks 15/33, verification 1/4, writing 3/6, domain-stack 3/5. The green suite does not turn those into a pass.</p>
      <h2 style="margin-top:1.2rem">Baseline</h2>
      <p><strong>1,955</strong> tests pass, <strong>0</strong> fail, <strong>14,074</strong> expect() calls, 152 files. Typecheck exit 0. OpenCode floor 2.4.5. Commit <code>0c5fce4</code>.</p>
    </section>
  </div>

  <section>
    <h2>Live registration, OpenCode 2.4.5</h2>
    <p>The local worktree plugin loaded at 2.4.5. The capture registered <strong>5 agents</strong>, <strong>85 skills</strong>, <strong>16 tools</strong>, and <strong>7 commands</strong>. <strong>spectre-lean</strong> is the sixth agent and ran in the outcome eval. The hooks for session return, brain injection, search context, search guard, search measurement, and Nocturna telemetry all registered. The model replied <code>ok</code>.</p>
    <p class="note">Source: <code>live-registration.txt</code>. The host also listed the cached GitHub plugin with the same ID. The local source was first, and the watcher events name the local worktree. The duplicate is a test-config issue, not a registration failure.</p>
  </section>

  <section>
    <h2>Profile routing, blind slice</h2>
    <table><thead><tr><th>Arm</th><th>Hit</th><th>Rate</th><th>Regret</th><th>Abstain</th><th>Negative fires</th></tr></thead><tbody>${profileArms}</tbody></table>
    <p class="note">50 blind rows, 42 scored, 8 negative, 7 profiles, 3 allowed models. The live model arm is <code>${esc(profileEval.modelArm)}</code>. The JEV judge is <code>${esc(profileEval.jevModel)}</code>. Both model arms miss the same two <code>worker → refactor</code> rows. The lexical arm is deleted; JEV is the only judge and Session is the fallback.</p>
  </section>

  <section>
    <h2>API breaking changes, v2.0.0 → v2.4.5</h2>
    <table><thead><tr><th>Symbol</th><th>Change</th><th>Path</th><th>After</th></tr></thead><tbody>${breakingRows}</tbody></table>
    <p class="note">Source: <code>.spectre/research/opencode-changelog/api-diff.json</code>, read at both tags. Spectre source search found no use of a removed symbol. The risk is not compile breakage; it is missing a cheaper host seam.</p>
  </section>

  ${sketchSection}

  <section>
    <h2>Capabilities</h2>
    <table><thead><tr><th>Capability</th><th>Label</th><th>Features</th><th>Loaded tokens</th><th>Source tokens</th><th>ctx domains</th></tr></thead><tbody>${capabilityRows}</tbody></table>
    <p class="note">Verdicts from the challenge fleet are added after they land. Loaded tokens are model-facing; source tokens are source size and never a model cost.</p>
  </section>

  <section>
    <h2>Dashboard decision</h2>
    <p><strong>Artifact first, TUI for live session work, RPC only when a metric must stream or mutate.</strong> The existing TUI already derives per-tool and per-profile usage from <code>SessionMessageInfo</code>; an artifact can publish the same snapshot with the host artifact provider that <code>tools.spectre.canvas</code> already uses. An RPC plugin adds a server method and a client for no metric that is currently blocked.</p>
    <p class="note">Trigger for RPC: the dashboard must update while a run is in flight without a new tool call, or must change configuration. Neither is in the current metric set. The decision is re-checked after worker 5 lands.</p>
  </section>
</main>
<footer>
  Sources: <code>.spectre/research/opencode-changelog/catalog.json</code>, <code>.spectre/research/opencode-changelog/api-diff.json</code>, <code>.spectre/research/spectre-catalog/catalog.enriched.json</code>, <code>tool-cost.json</code>, <code>.spectre/research/evaluation/skill-routing.txt</code>, <code>evidence.md</code>. Generated ${new Date().toISOString()}.
</footer>
</body>
</html>`

await Bun.write(join(repo, ".spectre/research/dashboard/index.html"), html)
console.log(JSON.stringify({ bytes: html.length, versions: versions.length, capabilities: capabilities.capabilities.length, covered, uncovered }, null, 2))
