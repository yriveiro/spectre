#!/usr/bin/env bun
import { Effect } from "effect"
import { rows } from "../../../eval/fixture"
import { load } from "../../../skills/definitions"
import { rankSkills } from "../../../tools/definitions/skills/rank"

const skills = await Effect.runPromise(load())
const catalog = await Bun.file(".spectre/research/spectre-catalog/catalog.json").json()
const playbooks = new Set(
  catalog.skills
    .filter((skill: { catalog?: { category?: string } }) => skill.catalog?.category === "playbook")
    .map((skill: { id: string }) => skill.id),
)

const labelsOf = (label: string) => label.split(",").map((one) => one.trim()).filter(Boolean)
let won = 0
let lost = 0
const lines: string[] = []

for (const row of rows) {
  const labels = labelsOf(row.label)
  const targets = labels.filter((label) => playbooks.has(label))
  if (targets.length === 0) continue
  const hits = rankSkills(skills, { query: row.prompt, limit: 4 }).hits
  const top = hits[0]?.skill.id
  const hit = top !== undefined && targets.includes(top)
  if (hit) {
    won++
    continue
  }
  lost++
  lines.push(`MISS ${targets.join(",")} -> ${hits.map((one) => `${one.skill.id}(${one.score.toFixed(1)})`).join(" > ")}\n  ${row.prompt}`)
}

console.log(JSON.stringify({ playbookRows: won + lost, won, lost }, null, 2))
console.log(lines.join("\n"))
