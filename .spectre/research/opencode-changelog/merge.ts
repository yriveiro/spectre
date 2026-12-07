#!/usr/bin/env bun
import { $ } from "bun"
import { join } from "node:path"

const here = import.meta.dir
const swarm = "/Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/changelog"
const index = await Bun.file(join(here, "index.json")).json() as Array<{ version: string; date: string; source: string; path: string; items: number }>
const taxonomy = await Bun.file(join(swarm, "taxonomy.json")).json() as { capabilities: Array<[string, string]> }
const impactIds = new Set(taxonomy.capabilities.map(([id]) => id))
const areas = new Set(["core", "tui", "sdk", "extensions", "desktop", "cli", "codemode", "plugins", "config", "providers", "mcp", "session", "tools", "permissions", "ui", "worktrees", "other"])

type Change = {
  id: string
  version: string
  date: string
  kind: string
  area: string
  rawArea?: string
  title: string
  detail: string
  prs: string[]
  impact: string[]
  why: string
}

type Gap = { version: string; date?: string; source?: string; issue: string }

const changes: Change[] = []
const gaps: Gap[] = []
const workerStats: Array<{ worker: number; versions: number; entries: number; gaps: number }> = []
const seen = new Set<string>()

for (const worker of [1, 2, 3, 4, 5]) {
  const path = join(swarm, `worker-${worker}/changes.json`)
  if (!(await Bun.file(path).exists())) continue
  let bundle: { worker: number; versions: string[]; changes: Change[]; gaps: Gap[] }
  try {
    bundle = await Bun.file(path).json()
  } catch (error) {
    gaps.push({ version: `worker-${worker}`, issue: `changes.json does not parse: ${String(error)}` })
    continue
  }
  workerStats.push({ worker, versions: bundle.versions?.length ?? 0, entries: bundle.changes?.length ?? 0, gaps: bundle.gaps?.length ?? 0 })
  for (const raw of bundle.changes ?? []) {
    const area = areas.has(raw.area) ? raw.area : "other"
    const impact = [...new Set((raw.impact ?? []).filter((id) => impactIds.has(id)))]
    const entry: Change = {
      id: raw.id,
      version: raw.version,
      date: raw.date,
      kind: raw.kind,
      area,
      ...(area !== raw.area ? { rawArea: raw.area } : {}),
      title: raw.title,
      detail: raw.detail,
      prs: [...new Set(raw.prs ?? [])],
      impact,
      why: raw.why ?? "",
    }
    const key = `${entry.version}\u0000${entry.title.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    changes.push(entry)
  }
  for (const raw of bundle.gaps ?? []) {
    if (typeof raw === "string") {
      gaps.push({ version: `worker-${worker}`, issue: raw })
      continue
    }
    gaps.push({
      version: raw.version ?? `worker-${worker}`,
      ...(raw.date ? { date: raw.date } : {}),
      ...(raw.source ? { source: raw.source } : {}),
      issue: raw.issue ?? raw.gap ?? raw.note ?? "unspecified",
    })
  }
}

changes.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }) || a.id.localeCompare(b.id))
gaps.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }))

const versions = index.map((row) => {
  const own = changes.filter((change) => change.version === row.version)
  const counts = Object.fromEntries(
    ["new", "updated", "api", "removed", "breaking", "upgrade", "fix"].map((kind) => [kind, own.filter((change) => change.kind === kind).length]),
  )
  return { ...row, entries: own.length, counts }
})

const kindCounts = Object.fromEntries(
  ["new", "updated", "api", "removed", "breaking", "upgrade", "fix"].map((kind) => [kind, changes.filter((change) => change.kind === kind).length]),
)
const areaCounts = Object.fromEntries([...areas].map((area) => [area, changes.filter((change) => change.area === area).length]))
const impactCounts = Object.fromEntries([...impactIds].map((id) => [id, changes.filter((change) => change.impact.includes(id)).length]).sort((a, b) => b[1] - a[1]))

const catalog = {
  generatedFrom: here,
  range: { from: index[0]?.version, to: index[index.length - 1]?.version },
  coverage: { versions: index.length, versionsWithEntries: versions.filter((v) => v.entries > 0).length },
  totals: { entries: changes.length, gaps: gaps.length, prs: new Set(changes.flatMap((c) => c.prs)).size },
  kindCounts,
  areaCounts,
  impactCounts,
  workerStats,
  versions,
  gaps,
  changes,
}
await Bun.write(join(here, "catalog.json"), JSON.stringify(catalog, null, 2))

const lines = [
  "# OpenCode changelog catalog",
  "",
  `Range: ${catalog.range.from} to ${catalog.range.to}`,
  `Versions with entries: ${catalog.coverage.versionsWithEntries}/${catalog.coverage.versions}`,
  `Entries: ${catalog.totals.entries}. Gaps: ${catalog.totals.gaps}. Distinct PRs: ${catalog.totals.prs}.`,
  "",
  "Built from the reviewed changelog where it exists and from git tags where it does not. The extractor and per-version source files are in this directory. A version marked `commits` has no reviewed release note; its entries come from conventional commit subjects and are less precise.",
  "",
  "## Counts by kind",
  "",
  "| Kind | Count |",
  "| --- | ---: |",
  ...Object.entries(kindCounts).map(([kind, count]) => `| ${kind} | ${count} |`),
  "",
  "## Coverage by version",
  "",
  "| Version | Date | Source | Entries | new | updated | api | removed | breaking |",
  "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ...versions.map((v) => `| ${v.version} | ${v.date} | ${v.source} | ${v.entries} | ${v.counts.new} | ${v.counts.updated} | ${v.counts.api} | ${v.counts.removed} | ${v.counts.breaking} |`),
  "",
  "## API and breaking changes",
  "",
  ...changes
    .filter((change) => change.kind === "api" || change.kind === "breaking" || change.kind === "removed")
    .map((change) => `- **${change.version} / ${change.kind} / ${change.area}** ${change.title}. ${change.detail}${change.why ? ` Impact: ${change.why}` : ""}`),
  "",
  "## Gaps",
  "",
  ...(gaps.length ? gaps.map((gap) => `- ${gap.version}${gap.source ? ` (${gap.source})` : ""}: ${gap.issue}`) : ["- None recorded."]),
  "",
  "## Workers",
  "",
  "| Worker | Versions | Entries | Gaps |",
  "| ---: | ---: | ---: | ---: |",
  ...workerStats.map((w) => `| ${w.worker} | ${w.versions} | ${w.entries} | ${w.gaps} |`),
  "",
]
await Bun.write(join(here, "catalog.md"), lines.join("\n"))
console.log(JSON.stringify({ versions: index.length, entries: changes.length, gaps: gaps.length, kindCounts, topImpact: Object.entries(impactCounts).slice(0, 10) }, null, 2))
