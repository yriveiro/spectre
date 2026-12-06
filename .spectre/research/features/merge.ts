#!/usr/bin/env bun
import { $ } from "bun"
import { join } from "node:path"

const repo = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive"
const swarm = "/Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/features"
const catalog = await Bun.file(join(repo, ".spectre/research/spectre-catalog/catalog.enriched.json")).json()
const expected = [
  ...catalog.skills.map((x: any) => `skill:${x.id}`),
  ...catalog.tools.map((x: any) => `tool:${x.id}`),
  ...catalog.commands.map((x: any) => `command:${x.id}`),
  ...catalog.agents.map((x: any) => `agent:${x.id}`),
  ...catalog.tui.map((x: any) => `tui:${x.id}`),
]
const expectedSet = new Set(expected)
const fits = new Set(["keep", "redesign", "merge", "delete", "measure-first"])

const features: any[] = []
const seen = new Map<string, number>()
const gaps: string[] = []

for (const n of [1, 2, 3, 4, 5]) {
  const path = join(swarm, `worker-${n}/features.json`)
  if (!(await Bun.file(path).exists())) {
    gaps.push(`worker ${n}: features.json missing`)
    continue
  }
  let bundle: any
  try {
    bundle = await Bun.file(path).json()
  } catch (error) {
    gaps.push(`worker ${n}: features.json does not parse: ${String(error)}`)
    continue
  }
  for (const feature of bundle.features ?? []) {
    if (!expectedSet.has(feature.id)) {
      gaps.push(`worker ${n}: unknown id ${feature.id}`)
      continue
    }
    if (seen.has(feature.id)) {
      gaps.push(`duplicate id ${feature.id} in worker ${n}`)
      continue
    }
    const bad = !Array.isArray(feature.usage) || feature.usage.length < 2 || !feature.data || !feature.seam || !feature.rationale || !feature.evidence || !fits.has(feature.fit)
    if (bad) gaps.push(`worker ${n}: incomplete ${feature.id}`)
    seen.set(feature.id, n)
    features.push({ ...feature, worker: n })
  }
}

const missing = expected.filter((id) => !seen.has(id))
for (const id of missing) gaps.push(`missing ${id}`)

features.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
const byFit = Object.fromEntries([...fits].map((fit) => [fit, features.filter((feature) => feature.fit === fit).length]))
const byKind = Object.fromEntries(
  [...new Set(features.map((feature) => feature.kind))].map((kind) => [kind, features.filter((feature) => feature.kind === kind).length]),
)

const output = {
  generatedFrom: swarm,
  expected: expected.length,
  written: features.length,
  byKind,
  byFit,
  gaps,
  features,
}
await $`mkdir -p ${join(repo, ".spectre/research/features")}`
await Bun.write(join(repo, ".spectre/research/features/feature-sketches.json"), JSON.stringify(output, null, 2))

const lines = [
  "# Per-feature architecture sketches",
  "",
  `Expected ${expected.length} features. Written ${features.length}. Gaps ${gaps.length}.`,
  "",
  "| Fit | Count |",
  "| --- | ---: |",
  ...Object.entries(byFit).map(([fit, count]) => `| ${fit} | ${count} |`),
  "",
  "| Kind | Count |",
  "| --- | ---: |",
  ...Object.entries(byKind).map(([kind, count]) => `| ${kind} | ${count} |`),
  "",
  ...features.flatMap((feature) => [
    `## ${feature.id}`,
    "",
    `- Fit: ${feature.fit}`,
    `- Usage: ${feature.usage.join(" / ")}`,
    `- Data: ${feature.data}`,
    `- Seam: ${feature.seam}`,
    `- Modules: ${feature.modules.join(", ")}`,
    `- Rationale: ${feature.rationale}`,
    `- Evidence: ${feature.evidence}`,
    "",
  ]),
  "## Gaps",
  "",
  ...(gaps.length ? gaps.map((gap) => `- ${gap}`) : ["- None."]),
  "",
]
await Bun.write(join(repo, ".spectre/research/features/feature-sketches.md"), lines.join("\n"))
console.log(JSON.stringify({ expected: expected.length, written: features.length, byKind, byFit, gaps: gaps.slice(0, 20), gapCount: gaps.length }, null, 2))
