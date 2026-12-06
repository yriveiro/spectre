#!/usr/bin/env bun
import { Tool } from "@opencode/codemode"
import type { Tool as PluginTool } from "@opencode/plugin/effect"
import { AbsolutePath } from "@opencode/schema/schema"
import { Schema } from "effect"
import { brain } from "../../../tools/definitions/brain"
import { canvases } from "../../../tools/definitions/canvas"
import { comments } from "../../../tools/definitions/comments"
import { goal } from "../../../tools/definitions/goal"
import { historyTool } from "../../../tools/definitions/history"
import { nocturnaTool } from "../../../tools/definitions/nocturna"
import { papercuts } from "../../../tools/definitions/papercuts"
import { pr } from "../../../tools/definitions/pr"
import { prose } from "../../../tools/definitions/prose"
import { routing } from "../../../tools/definitions/routing"
import { ripwire, search } from "../../../tools/definitions/search"
import { skillsTool } from "../../../tools/definitions/skills"
import { solidjs } from "../../../tools/definitions/solidjs"
import { stack } from "../../../tools/definitions/stack"
import { worktrees } from "../../../tools/definitions/worktrees"
import { NAMESPACE_DESCRIPTION } from "../../../tools"

const directory = AbsolutePath.make(process.cwd())
const ctx = { location: { directory, project: { id: "proj_test", directory, canonical: directory } } } as never

type Registered = {
  readonly name: string
  readonly description: string
  readonly input?: unknown
  readonly output?: unknown
  readonly options?: PluginTool.Options
}

const tools: Registered[] = [
  brain(ctx),
  canvases(ctx),
  comments(directory),
  goal(ctx),
  historyTool(directory),
  nocturnaTool(ctx),
  papercuts(ctx),
  pr(ctx),
  prose(directory),
  ripwire(ctx),
  search(ctx),
  routing(ctx),
  skillsTool(),
  solidjs(directory),
  stack(directory),
  worktrees(ctx),
]

const tokens = (text: string) => Math.ceil(new TextEncoder().encode(text).length / 4)

const schemaText = (schema: unknown) => {
  if (schema === undefined) return ""
  try {
    const document = Schema.toJsonSchemaDocument(schema as never).schema
    return JSON.stringify(document)
  } catch {
    return ""
  }
}

const rows = tools.map((tool) => {
  const input = schemaText(tool.input)
  const output = schemaText(tool.output)
  return {
    name: tool.name,
    namespace: tool.options?.namespace,
    codemode: tool.options?.codemode,
    permission: tool.options?.permission,
    description: tool.description,
    descriptionTokens: tokens(tool.description),
    inputSchemaTokens: tokens(input),
    outputSchemaTokens: tokens(output),
    totalTokens: tokens(tool.description) + tokens(input) + tokens(output),
  }
})

const measured = rows.reduce((n, row) => n + row.totalTokens, 0)
const output = {
  method: "UTF-8 bytes / 4 on description plus JSON Schema from Schema.toJsonSchemaDocument",
  namespaceDescription: NAMESPACE_DESCRIPTION,
  namespaceDescriptionTokens: tokens(NAMESPACE_DESCRIPTION),
  tools: rows,
  totalTokens: measured,
  note: "The host shows descriptions and input schemas to the model. Output schemas are counted separately and may not be sent.",
}

await Bun.write(new URL("./tool-cost.json", import.meta.url), JSON.stringify(output, null, 2))
console.log(JSON.stringify({ totalTokens: measured, namespaceDescriptionTokens: output.namespaceDescriptionTokens, rows: rows.map((r) => ({ name: r.name, tokens: r.totalTokens })) }, null, 2))
