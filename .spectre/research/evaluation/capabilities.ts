#!/usr/bin/env bun
import { join } from "node:path"

const repo = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive"
const catalog = await Bun.file(join(repo, ".spectre/research/spectre-catalog/catalog.enriched.json")).json()

type Feature = {
  kind: string
  id: string
  description: string
  modelTokens: number
  sourceTokens: number
  triggerTokens: number
  api?: { imports: string[]; ctx: string[] }
  files: string[]
  catalog?: Record<string, string>
}
const features: Feature[] = [...catalog.skills, ...catalog.tools, ...catalog.commands, ...catalog.agents, ...catalog.tui]

type Capability = { id: string; label: string; overlaps?: boolean; match: (f: Feature) => boolean }
const capabilities: Capability[] = [
  { id: "mode", label: "Spectre mode disposition and communication", match: (f) => f.id === "spectre-mode" || f.id === "communication" },
  { id: "routing", label: "Model routing, profiles, effort resolution", match: (f) => f.id === "routing" || f.id === "model-router" || f.id === "spectre" || (f.kind === "tui" && f.id === "routing") },
  { id: "skills-system", label: "Skill catalog, search, preload, registration", match: (f) => f.id === "skills" || f.id === "playbook" },
  { id: "agent-system", label: "Agent definitions, permissions, subagent boundaries", match: (f) => f.kind === "agent" && f.id !== "mnemonic" && f.id !== "nocturna" },
  { id: "tool-system", label: "Tool registry, namespace, Code Mode exposure", overlaps: true, match: (f) => f.kind === "tool" },
  { id: "search", label: "Code search, ripwire gate, lookup", match: (f) => f.id === "search" || f.id === "ripwire" || f.id === "look-first" },
  { id: "worktrees", label: "Worktree isolation, session move, cleanup", match: (f) => f.id === "worktrees" || f.id === "wt" || f.id === "worktree-cleanup" || f.id === "playbook-worktree-init" },
  { id: "goal-autonomy", label: "Goal contract, drive loop, autonomous runs", match: (f) => f.id === "goal" || f.id === "drive" || /^playbook-(autonomous-run|autopilot-full|autopilot-stack|babysit)$/.test(f.id) },
  { id: "brain-memory", label: "Project memory, neurons, recall", match: (f) => f.id === "brain" || f.id === "mnemonic" || f.id === "playbook-brain" },
  { id: "nocturna-audit", label: "Session audit, telemetry, digests", match: (f) => f.id === "nocturna" },
  { id: "papercuts-friction", label: "Cross-project friction log", match: (f) => f.id === "papercuts" },
  { id: "history", label: "Git blame, pickaxe, commit rationale", match: (f) => f.id === "history" || f.id === "why" },
  { id: "canvas-artifacts", label: "HTML artifacts, diagrams, PR walkthroughs", match: (f) => f.id === "canvas" || f.id === "diagram" || f.id === "pr-canvas" || (f.kind === "tui" && f.id === "artifacts") },
  { id: "pr-stack", label: "PR composition, stacks, landing order", match: (f) => f.id === "pr" || f.id === "stack" || /^playbook-(opening-a-pr|shipping|autopilot-stack)$/.test(f.id) },
  { id: "prose-comments", label: "ASD-STE100 prose, comments, suppressions", match: (f) => f.id === "prose" || f.id === "comments" || f.id === "grammar" || f.id === "code-hygiene" || f.id === "sicko" },
  { id: "dashboard", label: "Metrics visibility: TUI panels, artifact, RPC", match: (f) => (f.kind === "tui" && (f.id === "tools" || f.id === "savings" || f.id === "subagents")) || f.id === "session-dag" },
  { id: "principles", label: "Push principle leaves and checks", match: (f) => f.kind === "skill" && f.catalog?.tier === "push" && f.catalog?.group === "leaf" },
  { id: "playbooks", label: "Ordered procedure skills", match: (f) => f.kind === "skill" && f.catalog?.tier === "pull" && f.catalog?.category === "playbook" || f.id === "babysit" },
  { id: "design", label: "Architecture, arena, adversarial review, planning", match: (f) => f.kind === "skill" && f.catalog?.category === "design" },
  { id: "verification", label: "TDD, blast radius, app verification", match: (f) => f.kind === "skill" && f.catalog?.category === "verification" },
  { id: "domain-stack", label: "Effect, Elysia, SolidJS, TypeScript, OpenCode platform", match: (f) => (f.kind === "skill" && f.catalog?.category === "stack") || f.id === "effect-align" || f.id === "solidjs" },
  { id: "writing", label: "Walkthroughs, rationale, docs, teaching, plain restatement", match: (f) => f.kind === "skill" && f.catalog?.category === "writing" },
  { id: "visual", label: "HTML pages and charts as skills", match: (f) => f.kind === "skill" && f.catalog?.category === "visual" },
  { id: "evals", label: "Skill and routing evaluation harnesses", match: (f) => f.id === "playbook-eval" },
]

const assigned = new Map<string, string[]>()
for (const capability of capabilities) assigned.set(capability.id, [])
const unmatched: Feature[] = []
for (const feature of features) {
  const hits = capabilities.filter((capability) => capability.match(feature))
  if (hits.length === 0) {
    unmatched.push(feature)
    continue
  }
  for (const hit of hits) assigned.get(hit.id)!.push(`${feature.kind}:${feature.id}`)
}

const byKey = new Map(features.map((feature) => [`${feature.kind}:${feature.id}`, feature]))
const result = capabilities.map((capability) => {
  const keys = assigned.get(capability.id)!
  const own = keys.map((key) => byKey.get(key)!).filter(Boolean)
  const ctx = [...new Set(own.flatMap((feature) => feature.api?.ctx ?? []))].sort()
  const imports = [...new Set(own.flatMap((feature) => feature.api?.imports ?? []))].sort()
  const sharedFeatures = keys.filter((key) =>
    capabilities.some((other) => other.id !== capability.id && assigned.get(other.id)!.includes(key)),
  )
  return {
    id: capability.id,
    label: capability.label,
    overlaps: (capability.overlaps ?? false) || sharedFeatures.length > 0,
    sharedFeatures,
    featureCount: keys.length,
    modelTokens: own.reduce((n, feature) => n + feature.modelTokens, 0),
    sourceTokens: own.reduce((n, feature) => n + feature.sourceTokens, 0),
    triggerTokens: own.reduce((n, feature) => n + feature.triggerTokens, 0),
    features: keys,
    ctx,
    imports,
  }
})

const sumUnique = (rows: typeof result) => {
  const keys = new Set(rows.flatMap((row) => row.features))
  const own = [...keys].map((key) => byKey.get(key)!).filter(Boolean)
  return {
    features: keys.size,
    modelTokens: own.reduce((n, feature) => n + feature.modelTokens, 0),
    sourceTokens: own.reduce((n, feature) => n + feature.sourceTokens, 0),
    triggerTokens: own.reduce((n, feature) => n + feature.triggerTokens, 0),
  }
}

const output = {
  generatedFrom: repo,
  catalogCommit: catalog.commit,
  totalFeatures: features.length,
  assigned: features.length - unmatched.length,
  unmatched: unmatched.map((feature) => `${feature.kind}:${feature.id}`),
  note: "tool-system and skills-system overlap other capabilities on purpose: they name the cross-cutting surface, not a second copy of the work. Model tokens are paid only when a feature is loaded; the push trigger block is always present but is 1,272 tokens, not the sum of per-leaf lines.",
  totals: sumUnique(result.filter((row) => row.id !== "tool-system")),
  capabilities: result,
}
await Bun.write(join(repo, ".spectre/research/evaluation/capabilities.json"), JSON.stringify(output, null, 2))

const lines = [
  "# Spectre capability map",
  "",
  `Catalog commit: ${catalog.commit}. Features: ${features.length}. Assigned: ${output.assigned}. Unmatched: ${output.unmatched.length}.`,
  "",
  "`tool-system` and `skills-system` overlap other rows on purpose: they name the cross-cutting surface, not a second copy of the work.",
  "",
  "| Capability | Features | Model tokens (loaded) | Trigger tokens | Source tokens | ctx domains |",
  "| --- | ---: | ---: | ---: | ---: | --- |",
  ...result.map((row) => `| ${row.id}${row.overlaps ? " (overlap)" : ""} | ${row.featureCount} | ${row.modelTokens} | ${row.triggerTokens} | ${row.sourceTokens} | ${row.ctx.join(", ")} |`),
  "",
  `Unique total, excluding the overlapping tool-system row: ${output.totals.features} features, ${output.totals.modelTokens} model tokens when every feature is loaded, ${output.totals.triggerTokens} push trigger tokens.`,
  "",
  "## Unmatched",
  "",
  ...(output.unmatched.length ? output.unmatched.map((id) => `- ${id}`) : ["- None."]),
  "",
  "## Feature lists",
  "",
  ...result.flatMap((row) => [`### ${row.id}`, "", ...row.features.map((id) => `- ${id}`), ""]),
]
await Bun.write(join(repo, ".spectre/research/evaluation/capabilities.md"), lines.join("\n"))
console.log(JSON.stringify({ features: features.length, assigned: output.assigned, unmatched: output.unmatched, totals: output.totals, capabilities: result.map((row) => ({ id: row.id, features: row.featureCount, model: row.modelTokens, source: row.sourceTokens })) }, null, 2))
