#!/usr/bin/env bun
import { $ } from "bun"
import { readdir } from "node:fs/promises"
import { join, relative } from "node:path"

const repo = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive"
const out = join(repo, ".spectre/research/spectre-catalog")
const estimate = (bytes: number) => Math.ceil(bytes / 4)

type Entry = {
  kind: "skill" | "tool" | "command" | "agent" | "tui"
  id: string
  name: string
  description: string
  catalog?: Record<string, string>
  autoinvoke?: boolean
  namespace?: string
  codemode?: boolean
  permission?: string
  mode?: string
  model?: string
  files: string[]
  bytes: number
  lines: number
  estimatedTokens: number
  source: string
  api?: { imports: string[]; ctx: string[] }
}

const escape = (c: string) => {
  if (c === "n") return "\n"
  if (c === "t") return "\t"
  if (c === "r") return "\r"
  return c
}

const readString = (text: string, start: number): { value: string; end: number } | undefined => {
  const quote = text[start]
  if (quote !== '"' && quote !== "'" && quote !== "`") return undefined
  let value = ""
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i]
    if (c === "\\") {
      value += escape(text[i + 1] ?? "")
      i++
      continue
    }
    if (c === quote) return { value, end: i + 1 }
    value += c
  }
  return undefined
}

const constValue = (text: string, ident: string): string | undefined => {
  const re = new RegExp(`(?:const|let|var)\\s+${ident}\\s*(?::[^=]+)?=\\s*`, "g")
  const match = re.exec(text)
  if (!match) return undefined
  let i = match.index + match[0].length
  while (i < text.length && /\s/.test(text[i])) i++
  const str = readString(text, i)
  if (str) return str.value
  if (text[i] === "`") return readString(text, i)?.value
  return undefined
}

const stringAfter = (text: string, key: string, from = 0, root = text): string | undefined => {
  const re = new RegExp(`${key}\\s*:\\s*`, "g")
  re.lastIndex = from
  const match = re.exec(text)
  if (!match) return undefined
  let i = match.index + match[0].length
  while (i < text.length && /\s/.test(text[i])) i++
  if (text[i] === "(") {
    // A call such as Skill.ID.make("x") or Schema.optional(...): take the first
    // string inside the call.
    const open = i
    let depth = 0
    for (; i < text.length; i++) {
      if (text[i] === "(") depth++
      if (text[i] === ")") depth--
      if (depth === 0) break
    }
    const inner = text.slice(open, i + 1)
    const m = inner.match(/"((?:\\.|[^"\\])*)"/)
    return m ? JSON.parse(`"${m[1]}"`) : undefined
  }
  if (text[i] === "{") {
    return text.slice(i, balanced(text, i)).trim()
  }
  const str = readString(text, i)
  if (str) return str.value
  const ident = text.slice(i).match(/^[A-Za-z_$][\w$]*/)
  if (!ident) return undefined
  return constValue(root, ident[0])
}

const balanced = (text: string, start: number): number => {
  const open = text[start]
  const close = open === "{" ? "}" : open === "[" ? "]" : ")"
  let depth = 0
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'" || c === "`") {
      const s = readString(text, i)
      if (s) {
        i = s.end - 1
        continue
      }
    }
    if (c === open) depth++
    if (c === close) depth--
    if (depth === 0) return i + 1
  }
  return text.length
}

const enclosingObject = (text: string, index: number): string | undefined => {
  const start = text.lastIndexOf("{", index)
  if (start < 0) return undefined
  return text.slice(start, balanced(text, start))
}

const boolAfter = (text: string, key: string): boolean | undefined => {
  const m = new RegExp(`${key}\\s*:\\s*(true|false)`).exec(text)
  return m ? m[1] === "true" : undefined
}

const filesUnder = async (dir: string) =>
  (await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: dir }))).sort()

const fileStats = async (path: string) => {
  const text = await Bun.file(path).text()
  return { bytes: new TextEncoder().encode(text).length, lines: text.split(/\r?\n/).length }
}

const pluginDomains = new Set([
  "app", "location", "options", "agent", "aisdk", "command", "credential", "event", "experimental",
  "integration", "mcp", "model", "generate", "permission", "plugin", "provider", "reference", "rpc",
  "session", "shell", "skill", "storage", "tool", "vcs", "websearch", "worktree",
])

const apiOf = async (files: string[]) => {
  const imports = new Set<string>()
  const ctx = new Set<string>()
  for (const file of files) {
    const text = await Bun.file(join(repo, file)).text().catch(() => "")
    for (const match of text.matchAll(/from\s+"(@opencode\/[^"]+|effect|solid-js|@opentui\/[^"]+)"/g)) imports.add(match[1])
    for (const match of text.matchAll(/\bctx\.([a-zA-Z]+)/g)) {
      if (pluginDomains.has(match[1])) ctx.add(match[1])
    }
  }
  return { imports: [...imports].sort(), ctx: [...ctx].sort() }
}

const skills: Entry[] = []
for await (const entry of new Bun.Glob("*/index.ts").scan({ cwd: join(repo, "skills/definitions") })) {
  const folder = entry.split("/")[0]
  const path = join(repo, "skills/definitions", entry)
  const text = await Bun.file(path).text()
  const bodyPath = join(repo, "skills/definitions", folder, "SKILL.md")
  const body = await fileStats(bodyPath).catch(() => ({ bytes: 0, lines: 0 }))
  const files = (await filesUnder(join(repo, "skills/definitions", folder))).map((f) => `skills/definitions/${folder}/${f}`)
  const catalogText = stringAfter(text, "catalog")
  const catalog: Record<string, string> = {}
  if (catalogText?.startsWith("{")) {
    for (const key of ["tier", "group", "category", "summary", "trigger"]) {
      const value = stringAfter(catalogText, key)
      if (value !== undefined) catalog[key] = value
    }
  }
  skills.push({
    kind: "skill",
    id: text.match(/id:\s*Skill\.ID\.make\("([^"]+)"\)/)?.[1] ?? folder,
    name: text.match(/name:\s*Skill\.Name\.make\("([^"]+)"\)/)?.[1] ?? folder,
    description: stringAfter(text, "description") ?? "",
    catalog,
    autoinvoke: boolAfter(text, "autoinvoke"),
    files,
    bytes: body.bytes,
    lines: body.lines,
    estimatedTokens: estimate(body.bytes),
    source: relative(repo, path),
  })
}

const tools: Entry[] = []
for (const dirEntry of await readdir(join(repo, "tools/definitions"), { withFileTypes: true })) {
  if (!dirEntry.isDirectory()) continue
  const folder = dirEntry.name
  const files = (await filesUnder(join(repo, "tools/definitions", folder))).map((f) => `tools/definitions/${folder}/${f}`)
  const found = new Map<string, { description?: string; namespace?: string; codemode?: boolean; permission?: string; bytes: number; lines: number; source: string }>()
  for (const file of files.filter((f) => f.endsWith(".ts"))) {
    const path = join(repo, file)
    const text = await Bun.file(path).text()
    const stats = await fileStats(path)
    for (const match of text.matchAll(/\bname:\s*"([^"]+)"/g)) {
      const name = match[1]
      if (found.has(name)) continue
      const objectText = enclosingObject(text, match.index)
      if (!objectText || !/\bexecute\s*:/.test(objectText)) continue
      const optionsText = stringAfter(objectText, "options", 0, text)
      const description = stringAfter(objectText, "description", 0, text)
      if (!description && !optionsText) continue
      found.set(name, {
        description,
        namespace: optionsText?.startsWith("{") ? stringAfter(optionsText, "namespace", 0, text) : undefined,
        codemode: optionsText?.startsWith("{") ? boolAfter(optionsText, "codemode") : undefined,
        permission: optionsText?.startsWith("{") ? stringAfter(optionsText, "permission", 0, text) : undefined,
        bytes: stats.bytes,
        lines: stats.lines,
        source: file,
      })
    }
  }
  if (found.size === 0) {
    const first = files.find((f) => f.endsWith(".ts")) ?? files[0]
    const stats = first ? await fileStats(join(repo, first)) : { bytes: 0, lines: 0 }
    tools.push({ kind: "tool", id: folder, name: folder, description: "", namespace: "spectre", files, ...stats, estimatedTokens: estimate(stats.bytes), source: first ?? `tools/definitions/${folder}` })
  }
  for (const [name, info] of found) {
    const bytes = info.description ? new TextEncoder().encode(info.description).length : info.bytes
    tools.push({
      kind: "tool",
      id: name,
      name,
      description: info.description ?? "",
      namespace: info.namespace,
      codemode: info.codemode,
      permission: info.permission,
      files,
      bytes: info.bytes,
      lines: info.lines,
      estimatedTokens: estimate(bytes),
      source: info.source,
    })
  }
}

const commands: Entry[] = []
for await (const entry of new Bun.Glob("*/index.ts").scan({ cwd: join(repo, "commands/definitions") })) {
  const folder = entry.split("/")[0]
  const path = join(repo, "commands/definitions", entry)
  const text = await Bun.file(path).text()
  const promptPath = join(repo, "commands/definitions", folder, "prompt.md")
  const prompt = await fileStats(promptPath).catch(() => ({ bytes: 0, lines: 0 }))
  const files = (await filesUnder(join(repo, "commands/definitions", folder))).map((f) => `commands/definitions/${folder}/${f}`)
  const name = stringAfter(text, "name") ?? folder
  commands.push({
    kind: "command",
    id: name,
    name,
    description: stringAfter(text, "description") ?? "",
    files,
    bytes: prompt.bytes,
    lines: prompt.lines,
    estimatedTokens: estimate(prompt.bytes),
    source: relative(repo, path),
  })
}

const agents: Entry[] = []
for await (const entry of new Bun.Glob("*.ts").scan({ cwd: join(repo, "agents/definitions") })) {
  if (entry === "definition.ts") continue
  const id = entry.replace(/\.ts$/, "")
  const path = join(repo, "agents/definitions", entry)
  const text = await Bun.file(path).text()
  const system = stringAfter(text, "system") ?? ""
  const bytes = new TextEncoder().encode(system).length
  agents.push({
    kind: "agent",
    id: text.match(/id:\s*Agent\.ID\.make\("([^"]+)"\)/)?.[1] ?? id,
    name: text.match(/id:\s*Agent\.ID\.make\("([^"]+)"\)/)?.[1] ?? id,
    description: stringAfter(text, "description") ?? "",
    mode: stringAfter(text, "mode"),
    model: stringAfter(text, "model"),
    files: [`agents/definitions/${entry}`],
    bytes,
    lines: system.split(/\r?\n/).length,
    estimatedTokens: estimate(bytes),
    source: relative(repo, path),
  })
}

const tui: Entry[] = []
for (const entry of await readdir(join(repo, "tui"), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const files = (await filesUnder(join(repo, "tui", entry.name))).map((f) => `tui/${entry.name}/${f}`)
  const bytes = (await Promise.all(files.map(async (f) => (await Bun.file(join(repo, f)).text()).length))).reduce((a, b) => a + b, 0)
  tui.push({ kind: "tui", id: entry.name, name: entry.name, description: "", files, bytes, lines: 0, estimatedTokens: estimate(bytes), source: `tui/${entry.name}` })
}

const hooks: Array<{ domain: string; count: number; sites: string[] }> = []
const hookFiles = ["index.ts", "agents/index.ts", "skills/index.ts", "tools/index.ts", "commands/index.ts", "tui/index.tsx"]
const domainMap = new Map<string, string[]>()
for (const file of hookFiles) {
  const path = join(repo, file)
  const text = await Bun.file(path).text().catch(() => "")
  for (const line of text.split(/\r?\n/)) {
    for (const match of line.matchAll(/ctx\.([a-zA-Z]+)/g)) {
      const list = domainMap.get(match[1]) ?? []
      list.push(`${file}:${line.trim()}`)
      domainMap.set(match[1], list)
    }
  }
}
for (const [domain, sites] of [...domainMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  hooks.push({ domain, count: sites.length, sites: sites.slice(0, 5) })
}

for (const entry of [...skills, ...tools, ...commands, ...agents, ...tui]) {
  entry.api = await apiOf(entry.files)
}

const catalog = {
  generatedFrom: repo,
  commit: (await $`git -C ${repo} rev-parse HEAD`.text()).trim(),
  opencode: (await Bun.file(join(repo, "package.json")).json()).engines.opencode,
  counts: { skills: skills.length, tools: tools.length, commands: commands.length, agents: agents.length, tui: tui.length },
  tokenEstimates: {
    method: "UTF-8 bytes / 4",
    skills: skills.reduce((n, x) => n + x.estimatedTokens, 0),
    tools: tools.reduce((n, x) => n + x.estimatedTokens, 0),
    commands: commands.reduce((n, x) => n + x.estimatedTokens, 0),
    agents: agents.reduce((n, x) => n + x.estimatedTokens, 0),
    tui: tui.reduce((n, x) => n + x.estimatedTokens, 0),
  },
  skills: skills.sort((a, b) => (a.catalog?.tier ?? "").localeCompare(b.catalog?.tier ?? "") || a.id.localeCompare(b.id)),
  tools,
  commands,
  agents,
  tui,
  hooks,
}

await $`mkdir -p ${out}`
await Bun.write(join(out, "catalog.json"), JSON.stringify(catalog, null, 2))

const lines = [
  "# Spectre feature inventory",
  "",
  `Commit: ${catalog.commit}`,
  `OpenCode floor: ${catalog.opencode}`,
  "",
  "| Kind | Count | Estimated tokens | Method |",
  "| --- | ---: | ---: | --- |",
  ...Object.entries(catalog.counts).map(([kind, count]) => `| ${kind} | ${count} | ${catalog.tokenEstimates[kind as keyof typeof catalog.tokenEstimates] ?? ""} | UTF-8 bytes / 4 |`),
  "",
  "## Skills",
  "",
  "| ID | Tier | Category | Est. tokens | Description |",
  "| --- | --- | --- | ---: | --- |",
  ...catalog.skills.map((s) => `| ${s.id} | ${s.catalog?.tier ?? ""} | ${s.catalog?.group ?? s.catalog?.category ?? ""} | ${s.estimatedTokens} | ${s.description.replace(/\|/g, "\\|").slice(0, 180)} |`),
  "",
  "## Tools",
  "",
  "| ID | Namespace | Code Mode | Est. tokens | Description |",
  "| --- | --- | --- | ---: | --- |",
  ...tools.map((t) => `| ${t.id} | ${t.namespace ?? ""} | ${t.codemode ?? false} | ${t.estimatedTokens} | ${t.description.replace(/\|/g, "\\|").slice(0, 180)} |`),
  "",
  "## Commands",
  "",
  "| ID | Est. tokens | Description |",
  "| --- | ---: | --- |",
  ...commands.map((c) => `| ${c.id} | ${c.estimatedTokens} | ${c.description.replace(/\|/g, "\\|")} |`),
  "",
  "## Agents",
  "",
  "| ID | Mode | Est. tokens | Description |",
  "| --- | --- | ---: | --- |",
  ...agents.map((a) => `| ${a.id} | ${a.mode ?? ""} | ${a.estimatedTokens} | ${a.description.replace(/\|/g, "\\|")} |`),
  "",
  "## TUI features",
  "",
  "| ID | Files | Est. tokens |",
  "| --- | ---: | ---: |",
  ...tui.map((t) => `| ${t.id} | ${t.files.length} | ${t.estimatedTokens} |`),
  "",
  "## Hook domains",
  "",
  "| Domain | References | First sites |",
  "| --- | ---: | --- |",
  ...hooks.map((h) => `| ${h.domain} | ${h.count} | ${h.sites[0] ?? ""} |`),
  "",
  "## API dependencies by feature",
  "",
  "| Feature | ctx domains | OpenCode imports |",
  "| --- | --- | --- |",
  ...[...skills, ...tools, ...commands, ...agents, ...tui]
    .filter((entry) => (entry.api?.ctx.length ?? 0) > 0 || (entry.api?.imports.length ?? 0) > 0)
    .map((entry) => `| ${entry.kind}:${entry.id} | ${entry.api?.ctx.join(", ") ?? ""} | ${entry.api?.imports.join(", ") ?? ""} |`),
  "",
]
await Bun.write(join(out, "inventory.md"), lines.join("\n"))
console.log(JSON.stringify({ counts: catalog.counts, tokens: catalog.tokenEstimates }, null, 2))
