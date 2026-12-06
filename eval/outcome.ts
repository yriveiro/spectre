#!/usr/bin/env bun
// Run the same task twice: on a bare host with no skills, and on a host where the
// named skill is loadable and the prompt tells the model to load it. A check
// script decides pass or fail; tokens and changed files are recorded. This asks
// whether the skill body improves the work, not whether the name was picked.
//
//   bun eval/outcome.ts [scenario-id ...]
//
// Scenarios live in `eval/outcome/scenarios/<id>/`:
//   scenario.json  { "skill": "<id>" }
//   task.md        the prompt
//   check.ts       `bun check.ts` in the workspace; exit 0 means the task passed
//   ...            the workspace itself

import type { ModelRef } from "@opencode/client"
import { boot, type Booted } from "./boot"
import { select } from "./models"
import type { Opencode } from "./opencode"

const ROOT = new URL("./outcome/", import.meta.url).pathname
const SCENARIOS = `${ROOT}scenarios/`
const PLUGIN = (() => {
  const raw = Bun.env.SPECTRE_EVAL_PLUGIN ?? new URL("../", import.meta.url).pathname
  return raw.endsWith("/") ? raw : `${raw}/`
})()
const MODEL = Bun.env.SPECTRE_OUTCOME_MODEL ?? "opencode-go/deepseek-v4.1-flash"
const VARIANT = Bun.env.SPECTRE_OUTCOME_VARIANT ?? "high"
const PORT = Number(Bun.env.SPECTRE_OUTCOME_PORT ?? 4510)
const ONLY = Bun.argv.slice(2)

type Arm = "bare" | "agent" | "skill"
type SkillCall = { id: string; status: string; error?: string }
type Rule = { path: string; text: string }
type Spec = {
  skill: string
  command: string[]
  mustChange: string[]
  mustNotChange: string[]
  mustNotContain: Rule[]
  hidden?: string
}
type Result = {
  scenario: string
  arm: Arm
  pass: boolean
  reason: string
  tokens: number
  skills: string[]
  loaded: string[]
  tools: string[]
  skillCalls: SkillCall[]
  changed: string[]
  ms: number
}

const hash = async (path: string): Promise<string> => String(Bun.hash(await Bun.file(path).text()))

const tree = async (directory: string): Promise<Map<string, string>> => {
  const files = new Map<string, string>()
  for await (const relative of new Bun.Glob("**/*").scan(directory)) {
    if (relative.startsWith(".opencode-config/") || relative.startsWith("node_modules/")) continue
    const path = `${directory}/${relative}`
    const stat = await Bun.file(path).stat()
    if (!stat.isFile()) continue
    files.set(relative, await hash(path))
  }
  return files
}

const copy = async (from: string, to: string): Promise<void> => {
  await Bun.$`rm -rf ${to}`.quiet()
  await Bun.$`mkdir -p ${to}`.quiet()
  await Bun.$`cp -R ${from}/. ${to}/`.quiet()
}

/** Scenario tests ship as `.txt` so the repo suite does not run them. */
const materialize = async (directory: string): Promise<void> => {
  for await (const file of new Bun.Glob("*.test.ts.txt").scan(directory))
    await Bun.$`mv ${directory}/${file} ${directory}/${file.replace(/\.txt$/, "")}`.quiet()
}

const instruction = (arm: Arm, skill: string): string =>
  arm === "skill"
    ? `Before you start, call the skill tool with id \`${skill}\` and follow its instructions. This step is required.`
    : "Work directly on the task. Do not load any skill."

const run = async (
  client: Opencode,
  model: ModelRef,
  directory: string,
  task: string,
  arm: Arm,
  skill: string,
): Promise<{ tokens: number; skills: string[]; tools: string[]; skillCalls: SkillCall[] }> => {
  const session = await client.session.create({
    title: `outcome-${arm}`,
    ...(arm === "bare" ? {} : { agent: "spectre" }),
    model,
    location: { directory },
  })
  try {
    await client.session.prompt({
      sessionID: session.id,
      text: `${task}\n\n${instruction(arm, skill)}`,
    })
    await client.experimental.session.wait({ sessionID: session.id })
    const transcript = await client.transcript(session.id)
    if (transcript.failure !== undefined) throw new Error(transcript.failure.reason)
    const parts = transcript.messages.flatMap((message) => message.content)
    return {
      tokens: transcript.usage?.total ?? 0,
      skills: [...transcript.activated],
      tools: parts.flatMap((part) => (part.type === "tool" ? [part.name] : [])),
      skillCalls: parts.flatMap((part) => {
        if (part.type !== "tool" || part.name !== "skill") return []
        const state = part.state as {
          status: string
          input: Record<string, unknown>
          error?: unknown
        }
        const id =
          typeof state.input.id === "string"
            ? state.input.id
            : typeof state.input.skill === "string"
              ? state.input.skill
              : ""
        return [
          {
            id,
            status: state.status,
            ...(typeof state.error === "string" ? { error: state.error } : {}),
          },
        ]
      }),
    }
  } finally {
    await client.session.remove({ sessionID: session.id }).catch(() => {})
  }
}

const check = async (
  directory: string,
  before: Map<string, string>,
  spec: Spec,
): Promise<{ pass: boolean; reason: string }> => {
  const [command, ...args] = spec.command
  if (command === undefined) return { pass: false, reason: "scenario has no command" }
  const proc = Bun.spawnSync([command, ...args], { cwd: directory })
  if (proc.exitCode !== 0) {
    const output = `${proc.stdout.toString()}${proc.stderr.toString()}`.trim()
    return { pass: false, reason: `command failed: ${output.split("\n").slice(-3).join(" | ")}` }
  }
  for (const path of spec.mustChange) {
    if (before.get(path) === (await hash(`${directory}/${path}`)))
      return { pass: false, reason: `${path} did not change` }
  }
  for (const path of spec.mustNotChange) {
    if (before.get(path) !== (await hash(`${directory}/${path}`)))
      return { pass: false, reason: `${path} changed but should not` }
  }
  for (const rule of spec.mustNotContain) {
    const text = await Bun.file(`${directory}/${rule.path}`).text()
    if (text.includes(rule.text))
      return { pass: false, reason: `${rule.path} still contains ${rule.text}` }
  }
  return { pass: true, reason: "ok" }
}

const changedFiles = async (directory: string, before: Map<string, string>): Promise<string[]> => {
  const after = await tree(directory)
  return [...after.entries()]
    .filter(([path, digest]) => before.get(path) !== digest)
    .map(([path]) => path)
    .toSorted()
}

const scenarios = async (): Promise<Array<{ id: string; spec: Spec; task: string }>> => {
  const found: Array<{ id: string; spec: Spec; task: string }> = []
  for await (const id of new Bun.Glob("*/scenario.json").scan(SCENARIOS)) {
    const name = id.replace("/scenario.json", "")
    if (ONLY.length > 0 && !ONLY.includes(name)) continue
    const config = (await Bun.file(`${SCENARIOS}${id}`).json()) as Record<string, unknown>
    if (typeof config.skill !== "string") throw new Error(`${name}: scenario.json has no skill`)
    if (!Array.isArray(config.command) || config.command.some((one) => typeof one !== "string"))
      throw new Error(`${name}: scenario.json has no command array`)
    const list = (key: string): string[] => {
      const value = config[key] ?? []
      if (!Array.isArray(value) || value.some((one) => typeof one !== "string"))
        throw new Error(`${name}: ${key} must be a string array`)
      return value
    }
    const rules = (key: string): Rule[] => {
      const value = config[key] ?? []
      if (
        !Array.isArray(value) ||
        value.some(
          (one) =>
            typeof one !== "object" ||
            one === null ||
            typeof (one as Rule).path !== "string" ||
            typeof (one as Rule).text !== "string",
        )
      )
        throw new Error(`${name}: ${key} must be an array of { path, text }`)
      return value as Rule[]
    }
    found.push({
      id: name,
      spec: {
        skill: config.skill,
        command: config.command as string[],
        mustChange: list("mustChange"),
        mustNotChange: list("mustNotChange"),
        mustNotContain: rules("mustNotContain"),
        ...(typeof config.hidden === "string" ? { hidden: config.hidden } : {}),
      },
      task: await Bun.file(`${SCENARIOS}${name}/task.md`).text(),
    })
  }
  return found.toSorted((a, b) => a.id.localeCompare(b.id))
}

const results: Result[] = []
const list = await scenarios()
if (list.length === 0) throw new Error("no scenarios selected")
const scratch = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-outcome-${process.pid}`

for (const [index, scenario] of list.entries()) {
  for (const arm of ["bare", "agent", "skill"] as const) {
    const directory = `${scratch}/${scenario.id}-${arm}`
    await copy(`${SCENARIOS}${scenario.id}`, directory)
    await materialize(directory)
    const before = await tree(directory)
    let server: Booted | undefined
    const started = Date.now()
    const offset = arm === "bare" ? 0 : arm === "agent" ? 1 : 2
    try {
      server = await boot({
        directory,
        port: PORT + index * 3 + offset,
        ...(arm === "bare" ? {} : { plugin: PLUGIN }),
      })
      const picked = select(await server.client.models(), { models: MODEL, variant: VARIANT })
      const model = picked.models[0]
      if (model === undefined) throw new Error(`no model matched ${MODEL}#${VARIANT}`)
      const seen = await run(server.client, model, directory, scenario.task, arm, scenario.spec.skill)
      if (scenario.spec.hidden !== undefined) {
        await Bun.$`cp -R ${ROOT}hidden/${scenario.spec.hidden}/. ${directory}/`.quiet()
        await materialize(directory)
      }
      const verdict = await check(directory, before, scenario.spec)
      results.push({
        scenario: scenario.id,
        arm,
        pass: verdict.pass,
        reason: verdict.reason,
        tokens: seen.tokens,
        skills: seen.skills,
        loaded: [...new Set(seen.skillCalls.filter((call) => call.status === "completed" && call.id !== "").map((call) => call.id))],
        tools: seen.tools,
        skillCalls: seen.skillCalls,
        changed: await changedFiles(directory, before),
        ms: Date.now() - started,
      })
    } catch (cause) {
      results.push({
        scenario: scenario.id,
        arm,
        pass: false,
        reason: cause instanceof Error ? cause.message : String(cause),
        tokens: 0,
        skills: [],
        loaded: [],
        tools: [],
        skillCalls: [],
        changed: [],
        ms: Date.now() - started,
      })
    } finally {
      server?.stop()
    }
    const last = results.at(-1)!
    console.log(
      `${last.scenario.padEnd(18)} ${arm.padEnd(5)} ${last.pass ? "PASS" : "FAIL"}  ${String(last.tokens).padStart(8)} tok  ${last.ms}ms  loaded:${last.loaded.join(",") || "-"}  tools:${last.tools.slice(0, 5).join(",") || "-"}`,
    )
    if (!last.pass) console.log(`  ${last.reason}`)
  }
}

await Bun.write(`${ROOT}../outcome-last.json`, `${JSON.stringify({ at: new Date().toISOString(), model: `${MODEL}#${VARIANT}`, results }, null, 2)}\n`)
const passed = results.filter((result) => result.pass).length
console.log(`\n${passed}/${results.length} passes. ${MODEL}#${VARIANT}`)
await Bun.$`rm -rf ${scratch}`.quiet()
