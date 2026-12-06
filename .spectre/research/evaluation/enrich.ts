#!/usr/bin/env bun
import { join } from "node:path"

const repo = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive"
const catalog = await Bun.file(join(repo, ".spectre/research/spectre-catalog/catalog.json")).json()
const toolCost = await Bun.file(join(repo, ".spectre/research/spectre-catalog/tool-cost.json")).json()
const tokens = (text: string) => Math.ceil(new TextEncoder().encode(text).length / 4)
const costByName = new Map(toolCost.tools.map((tool: { name: string }) => [tool.name, tool]))

const enrich = (entry: any) => {
  const base = {
    ...entry,
    modelTokens: entry.estimatedTokens,
    sourceTokens: entry.kind === "tui" ? entry.estimatedTokens : 0,
    triggerTokens: 0,
    descriptionTokens: 0,
    inputSchemaTokens: 0,
    outputSchemaTokens: 0,
  }
  if (entry.kind === "tui") return { ...base, modelTokens: 0 }
  if (entry.kind === "tool") {
    const cost: any = costByName.get(entry.id)
    if (cost) {
      return {
        ...base,
        modelTokens: cost.totalTokens,
        descriptionTokens: cost.descriptionTokens,
        inputSchemaTokens: cost.inputSchemaTokens,
        outputSchemaTokens: cost.outputSchemaTokens,
      }
    }
  }
  if (entry.kind === "skill" && entry.catalog?.tier === "push" && entry.catalog?.trigger) {
    return { ...base, triggerTokens: tokens(`- \`${entry.id}\`: ${entry.catalog.trigger}`) }
  }
  return base
}

const skills = catalog.skills.map(enrich)
const tools = catalog.tools.map(enrich)
const commands = catalog.commands.map(enrich)
const agents = catalog.agents.map(enrich)
const tui = catalog.tui.map(enrich)
const all = [...skills, ...tools, ...commands, ...agents, ...tui]

const sums = (rows: any[]) => ({
  modelTokens: rows.reduce((n, row) => n + row.modelTokens, 0),
  sourceTokens: rows.reduce((n, row) => n + row.sourceTokens, 0),
  triggerTokens: rows.reduce((n, row) => n + row.triggerTokens, 0),
})

const enriched = {
  ...catalog,
  skills,
  tools,
  commands,
  agents,
  tui,
  tokenModel: {
    note: "modelTokens is what a model pays when the feature is loaded. Skills: body. Tools: description plus input/output JSON Schema. Commands: prompt. Agents: system. TUI: 0 because source is not sent to a model. triggerTokens is the push-catalog slice always present in the Spectre agent prompt. sourceTokens is source size / 4, never a model cost.",
    totals: { all: sums(all), skills: sums(skills), tools: sums(tools), commands: sums(commands), agents: sums(agents), tui: sums(tui) },
  },
}
await Bun.write(join(repo, ".spectre/research/spectre-catalog/catalog.enriched.json"), JSON.stringify(enriched, null, 2))
console.log(JSON.stringify(enriched.tokenModel.totals, null, 2))
