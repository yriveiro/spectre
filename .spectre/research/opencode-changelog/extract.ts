#!/usr/bin/env bun
import { $ } from "bun"
import { join } from "node:path"

const here = import.meta.dir
const out = join(here, "versions")
const repo = process.env.OPENCODE_REPO ?? "/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev"
const changelogPath = process.env.CHANGELOG_PATH ?? join(here, "CHANGELOG.md")

type Item = { title: string; text: string; prs: string[]; kind: string }
type Sub = { name: string; items: Item[] }
type Category = { name: string; subs: Sub[] }
type Release = {
  version: string
  date: string
  source: "changelog" | "commits" | "baseline"
  categories: Category[]
}

const prPattern = /\[#(\d+)\]\(https:\/\/github\.com\/anomalyco\/opencode\/pull\/\d+\)/g

function prs(text: string) {
  return [...text.matchAll(prPattern)].map((m) => m[1])
}

function stripRefs(text: string) {
  return text.replace(/\s*\(\[#\d+\]\([^)]+\)(?:,\s*\[#\d+\]\([^)]+\))*\)/g, "").trim()
}

function fields(line: string) {
  const body = line.replace(/^-\s+/, "")
  const bold = body.match(/^\*\*(.+?)\*\*[:：]?\s*(.*)$/)
  if (bold) return { title: bold[1].trim(), text: bold[2].trim() }
  return { title: "", text: body.trim() }
}

function parseChangelog(text: string): Release[] {
  const lines = text.split(/\r?\n/)
  const releases: Release[] = []
  let release: Release | undefined
  let category: Category | undefined
  let sub: Sub | undefined
  let item: Item | undefined

  const closeItem = () => {
    if (!item || !sub) return
    item.text = item.text.replace(/\s+/g, " ").trim()
    item.prs = [...new Set(prs(item.text))]
    item.text = stripRefs(item.text)
    sub.items.push(item)
    item = undefined
  }

  for (const line of lines) {
    const version = line.match(/^## (v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s+—\s+(\d{4}-\d{2}-\d{2})/)
    if (version) {
      closeItem()
      release = { version: version[1], date: version[2], source: "changelog", categories: [] }
      releases.push(release)
      category = undefined
      sub = undefined
      continue
    }
    if (!release) continue

    const cat = line.match(/^### (.+)$/)
    if (cat) {
      closeItem()
      category = { name: cat[1].trim(), subs: [] }
      release.categories.push(category)
      sub = undefined
      continue
    }
    const subhead = line.match(/^#### (.+)$/)
    if (subhead) {
      closeItem()
      if (!category) category = { name: "Uncategorized", subs: [] }
      if (category.name === "Breaking changes") {
        sub = { name: "", items: [] }
        category.subs.push(sub)
        item = { title: subhead[1].trim(), text: "", prs: [], kind: "breaking" }
      } else {
        sub = { name: subhead[1].trim(), items: [] }
        category.subs.push(sub)
      }
      continue
    }
    if (/^-\s+/.test(line)) {
      closeItem()
      if (!category) category = { name: "Uncategorized", subs: [] }
      if (!sub) {
        sub = { name: category.name === "Breaking changes" || category.name === "Upgrade notes" ? "" : "Notes", items: [] }
        category.subs.push(sub)
      }
      const f = fields(line)
      const kind =
        category.name === "Highlights"
          ? "highlight"
          : category.name === "Breaking changes"
            ? "breaking"
            : category.name === "Upgrade notes"
              ? "upgrade"
              : sub.name === "Improvements"
                ? "updated"
                : sub.name === "Bug fixes"
                  ? "fix"
                  : "note"
      item = { title: f.title, text: f.text, prs: [], kind }
      continue
    }
    if (item && line.trim() && !line.startsWith("[See all highlights")) {
      item.text += ` ${line.trim()}`
    }
  }
  closeItem()
  return releases
}

async function gitList() {
  const tags = (await $`git -C ${repo} tag -l 'v2.*' --sort=v:refname`.text()).trim().split("\n").filter(Boolean)
  const dates = new Map<string, string>()
  for (const tag of tags) {
    dates.set(tag, (await $`git -C ${repo} log -1 --format=%ad --date=short ${tag}`.text()).trim())
  }
  return { tags, dates }
}

type Commit = { hash: string; date: string; subject: string; body: string }

async function commits(prev: string, tag: string): Promise<Commit[]> {
  const raw = await $`git -C ${repo} log --no-merges --format=%H%x1f%ad%x1f%s%x1f%b%x1e ${prev}..${tag}`.text()
  return raw
    .split("\x1e")
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [hash, date, subject, ...rest] = chunk.split("\x1f")
      return { hash, date: date?.slice(0, 10) ?? "", subject: subject ?? "", body: rest.join("\x1f") }
    })
}

const conventional = /^(feat|fix|perf|refactor|revert)(\(([^)]*)\))?(!)?:\s*(.+)$/
const kindFor = (type: string, bang: boolean) => {
  if (bang) return "breaking"
  if (type === "feat") return "new"
  if (type === "fix") return "fix"
  if (type === "perf") return "perf"
  if (type === "revert") return "removed"
  return "refactor"
}

function commitRelease(version: string, date: string, prev: string, list: Commit[]): Release {
  const categories = new Map<string, Category>()
  for (const commit of list) {
    const m = commit.subject.match(conventional)
    if (!m) continue
    const type = m[1]
    if (!["feat", "fix", "perf", "refactor", "revert"].includes(type)) continue
    const scope = m[3] || "core"
    const rawTitle = m[5].trim()
    const title = rawTitle.replace(/\s*\(#\d+\)/g, "").trim()
    const catName = type
    let category = categories.get(catName)
    if (!category) {
      category = { name: catName, subs: [] }
      categories.set(catName, category)
    }
    let sub = category.subs.find((s) => s.name === scope)
    if (!sub) {
      sub = { name: scope, items: [] }
      category.subs.push(sub)
    }
    sub.items.push({
      title: `${commit.hash.slice(0, 10)} ${scope}`,
      text: `${m[4] ? "BREAKING: " : ""}${title}`,
      prs: [...new Set([...rawTitle.matchAll(/\(#(\d+)\)/g)].map((x) => x[1]))],
      kind: kindFor(type, Boolean(m[4])),
    })
  }
  return { version, date, source: prev === "v2.0.0" ? "commits" : "commits", categories: [...categories.values()] }
}

function render(release: Release) {
  const lines = [
    `# ${release.version} — ${release.date}`,
    "",
    `source: ${release.source}`,
    "",
  ]
  for (const category of release.categories) {
    lines.push(`## ${category.name}`, "")
    for (const sub of category.subs) {
      if (sub.name) lines.push(`### ${sub.name}`, "")
      for (const item of sub.items) {
        const prefix = item.title ? `**${item.title}**: ` : ""
        const refs = item.prs.length ? ` (${item.prs.map((p) => `#${p}`).join(", ")})` : ""
        lines.push(`- [${item.kind || "note"}] ${prefix}${item.text}${refs}`)
      }
      lines.push("")
    }
  }
  return lines.join("\n")
}

await $`mkdir -p ${out}`
const changelog = await Bun.file(changelogPath)
  .text()
  .catch(async () => $`git -C ${repo} show v2.4.5:CHANGELOG.md`.text())
const reviewed = parseChangelog(changelog)
const { tags, dates } = await gitList()
const reviewedVersions = new Set(reviewed.map((r) => r.version))
const all: Release[] = []

for (const release of reviewed) all.push(release)

let prev = tags[0]
for (let i = 0; i < tags.length; i++) {
  const tag = tags[i]
  if (reviewedVersions.has(tag)) {
    prev = tag
    continue
  }
  if (tag === "v2.0.0") {
    all.push({ version: tag, date: dates.get(tag) ?? "", source: "baseline", categories: [] })
    prev = tag
    continue
  }
  const list = await commits(prev, tag)
  all.push(commitRelease(tag, dates.get(tag) ?? "", prev, list))
  prev = tag
}

all.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }))
const index: Array<{ version: string; date: string; source: string; path: string; items: number }> = []
for (const release of all) {
  const path = join(out, `${release.version}.md`)
  await Bun.write(path, render(release))
  const items = release.categories.reduce((n, c) => n + c.subs.reduce((m, s) => m + s.items.length, 0), 0)
  index.push({ version: release.version, date: release.date, source: release.source, path: `versions/${release.version}.md`, items })
}
await Bun.write(join(here, "index.json"), JSON.stringify(index, null, 2))
console.log(`wrote ${index.length} versions, ${index.reduce((n, x) => n + x.items, 0)} items`)
