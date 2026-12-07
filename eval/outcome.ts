#!/usr/bin/env bun
// Run the same task under several arms: bare host, Spectre agent, lean agent,
// and Spectre with the named skill loaded. A declarative check decides pass or
// fail; tokens and changed files are recorded. This asks whether the skill body
// or the catalog improves the work, not whether a name was picked.
//
//   bun eval/outcome.ts [scenario-id ...]
//
// Scenarios live in `eval/outcome/scenarios/<id>/`:
//   scenario.json  { skill, command, mustChange?, mustNotChange?, mustNotContain?,
//                    turns?, skillTurn?, hidden? }
//   task.md        the prompt when no turns are named
//   ...            the workspace itself
//
// Explicit turns come from `eval/outcome/turns/<id>/`. Hidden checks come from
// `eval/outcome/hidden/<name>/` and are copied in after the session.

import type { ModelRef } from "@opencode/client";
import { type Booted, boot } from "./boot";
import { select } from "./models";
import type { Opencode } from "./opencode";

const ROOT = new URL("./outcome/", import.meta.url).pathname;
const SCENARIOS = `${ROOT}scenarios/`;
const PLUGIN = (() => {
  const raw = Bun.env.SPECTRE_EVAL_PLUGIN ?? new URL("../", import.meta.url).pathname;
  return raw.endsWith("/") ? raw : `${raw}/`;
})();
const MODEL = Bun.env.SPECTRE_OUTCOME_MODEL ?? "opencode-go/deepseek-v4.1-flash";
const VARIANT = Bun.env.SPECTRE_OUTCOME_VARIANT ?? "high";
const PORT = Number(Bun.env.SPECTRE_OUTCOME_PORT ?? 4510);
const ONLY = Bun.argv.slice(2);

type Arm = "bare" | "agent" | "lean" | "skill";
type SkillCall = { id: string; status: string; error?: string };
type Rule = { path: string; text: string };
type Spec = {
  skill: string;
  command: string[];
  mustChange: string[];
  mustNotChange: string[];
  mustNotContain: Rule[];
  hidden?: string;
};
type Result = {
  scenario: string;
  arm: Arm;
  pass: boolean;
  reason: string;
  tokens: number;
  skills: string[];
  loaded: string[];
  tools: string[];
  skillCalls: SkillCall[];
  changed: string[];
  ms: number;
};

const hash = async (path: string): Promise<string> => String(Bun.hash(await Bun.file(path).text()));

const tree = async (directory: string): Promise<Map<string, string>> => {
  const files = new Map<string, string>();
  for await (const relative of new Bun.Glob("**/*").scan(directory)) {
    if (relative.startsWith(".opencode-config/") || relative.startsWith("node_modules/")) continue;
    const path = `${directory}/${relative}`;
    const stat = await Bun.file(path).stat();
    if (!stat.isFile()) continue;
    files.set(relative, await hash(path));
  }
  return files;
};

const copy = async (from: string, to: string): Promise<void> => {
  await Bun.$`rm -rf ${to}`.quiet();
  await Bun.$`mkdir -p ${to}`.quiet();
  await Bun.$`cp -R ${from}/. ${to}/`.quiet();
};

/** Scenario tests ship as `.txt` so the repo suite does not run them. */
const materialize = async (directory: string): Promise<void> => {
  for await (const file of new Bun.Glob("*.test.ts.txt").scan(directory))
    await Bun.$`mv ${directory}/${file} ${directory}/${file.replace(/\.txt$/, "")}`.quiet();
};

const agentOf = (arm: Arm): string | undefined =>
  arm === "bare" ? undefined : arm === "lean" ? "spectre-lean" : "spectre";

const instruction = (arm: Arm, skill: string): string =>
  arm === "skill"
    ? `Before you start, call the skill tool with id \`${skill}\` and follow its instructions. This step is required.`
    : "Work directly on the task. Do not load any skill.";

const runTurn = async (
  client: Opencode,
  model: ModelRef,
  directory: string,
  text: string,
  body: string,
  arm: Arm,
  index: number,
): Promise<{ tokens: number; skills: string[]; tools: string[]; skillCalls: SkillCall[] }> => {
  const session = await client.session.create({
    title: `outcome-${arm}-${index + 1}`,
    ...(() => {
      const agent = agentOf(arm);
      return agent === undefined ? {} : { agent };
    })(),
    model,
    location: { directory },
  });
  try {
    await client.session.prompt({ sessionID: session.id, text: `${text}\n\n${body}` });
    await client.experimental.session.wait({ sessionID: session.id });
    const transcript = await client.transcript(session.id);
    if (transcript.failure !== undefined) throw new Error(transcript.failure.reason);
    const parts = transcript.messages.flatMap((message) => message.content);
    return {
      tokens: transcript.usage?.total ?? 0,
      skills: [...transcript.activated],
      tools: parts.flatMap((part) => (part.type === "tool" ? [part.name] : [])),
      skillCalls: parts.flatMap((part) => {
        if (part.type !== "tool" || part.name !== "skill") return [];
        const state = part.state as {
          status: string;
          input: Record<string, unknown>;
          error?: unknown;
        };
        const id =
          typeof state.input.id === "string"
            ? state.input.id
            : typeof state.input.skill === "string"
              ? state.input.skill
              : "";
        return [
          {
            id,
            status: state.status,
            ...(typeof state.error === "string" ? { error: state.error } : {}),
          },
        ];
      }),
    };
  } finally {
    await client.session.remove({ sessionID: session.id }).catch(() => {});
  }
};

const run = async (
  client: Opencode,
  model: ModelRef,
  directory: string,
  turns: ReadonlyArray<string>,
  arm: Arm,
  skill: string,
  skillTurn: number,
): Promise<{ tokens: number; skills: string[]; tools: string[]; skillCalls: SkillCall[] }> => {
  const tokens: number[] = [];
  const skills: string[] = [];
  const tools: string[] = [];
  const skillCalls: SkillCall[] = [];
  for (const [index, text] of turns.entries()) {
    const load = arm === "skill" && index + 1 === skillTurn;
    const body = load ? instruction("skill", skill) : instruction("agent", skill);
    const seen = await runTurn(client, model, directory, text, body, arm, index);
    tokens.push(seen.tokens);
    skills.push(...seen.skills);
    tools.push(...seen.tools);
    skillCalls.push(...seen.skillCalls);
  }
  return {
    tokens: tokens.reduce((sum, value) => sum + value, 0),
    skills,
    tools,
    skillCalls,
  };
};

const check = async (
  directory: string,
  before: Map<string, string>,
  spec: Spec,
): Promise<{ pass: boolean; reason: string }> => {
  const [command, ...args] = spec.command;
  if (command === undefined) return { pass: false, reason: "scenario has no command" };
  const proc = Bun.spawnSync([command, ...args], { cwd: directory });
  if (proc.exitCode !== 0) {
    const output = `${proc.stdout.toString()}${proc.stderr.toString()}`.trim();
    return { pass: false, reason: `command failed: ${output.split("\n").slice(-3).join(" | ")}` };
  }
  for (const path of spec.mustChange) {
    if (before.get(path) === (await hash(`${directory}/${path}`)))
      return { pass: false, reason: `${path} did not change` };
  }
  for (const path of spec.mustNotChange) {
    if (before.get(path) !== (await hash(`${directory}/${path}`)))
      return { pass: false, reason: `${path} changed but should not` };
  }
  for (const rule of spec.mustNotContain) {
    const text = await Bun.file(`${directory}/${rule.path}`).text();
    if (text.includes(rule.text))
      return { pass: false, reason: `${rule.path} still contains ${rule.text}` };
  }
  return { pass: true, reason: "ok" };
};

const changedFiles = async (directory: string, before: Map<string, string>): Promise<string[]> => {
  const after = await tree(directory);
  return [...after.entries()]
    .filter(([path, digest]) => before.get(path) !== digest)
    .map(([path]) => path)
    .toSorted();
};

const strings = (name: string, config: Record<string, unknown>, key: string): string[] => {
  const value = config[key] ?? [];
  if (!Array.isArray(value) || value.some((one) => typeof one !== "string"))
    throw new Error(`${name}: ${key} must be a string array`);
  return value;
};

const rules = (name: string, config: Record<string, unknown>, key: string): Rule[] => {
  const value = config[key] ?? [];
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
    throw new Error(`${name}: ${key} must be an array of { path, text }`);
  return value as Rule[];
};

const parseSpec = (name: string, config: Record<string, unknown>): Spec => {
  if (typeof config.skill !== "string") throw new Error(`${name}: scenario.json has no skill`);
  if (!Array.isArray(config.command) || config.command.some((one) => typeof one !== "string"))
    throw new Error(`${name}: scenario.json has no command array`);
  return {
    skill: config.skill,
    command: config.command as string[],
    mustChange: strings(name, config, "mustChange"),
    mustNotChange: strings(name, config, "mustNotChange"),
    mustNotContain: rules(name, config, "mustNotContain"),
    ...(typeof config.hidden === "string" ? { hidden: config.hidden } : {}),
  };
};

const parseTurns = (
  name: string,
  config: Record<string, unknown>,
): { files: string[]; skillTurn: number; root: string } => {
  const explicit = Array.isArray(config.turns);
  const files = explicit ? strings(name, config, "turns") : ["task.md"];
  const skillTurn =
    typeof config.skillTurn === "number" &&
    Number.isInteger(config.skillTurn) &&
    config.skillTurn >= 1
      ? config.skillTurn
      : 1;
  if (skillTurn > files.length)
    throw new Error(`${name}: skillTurn ${skillTurn} is past the last turn`);
  return { files, skillTurn, root: explicit ? `${ROOT}turns/${name}` : `${SCENARIOS}${name}` };
};

const scenarios = async (): Promise<
  Array<{ id: string; spec: Spec; turns: string[]; skillTurn: number }>
> => {
  const found: Array<{ id: string; spec: Spec; turns: string[]; skillTurn: number }> = [];
  for await (const id of new Bun.Glob("*/scenario.json").scan(SCENARIOS)) {
    const name = id.replace("/scenario.json", "");
    if (ONLY.length > 0 && !ONLY.includes(name)) continue;
    const config = (await Bun.file(`${SCENARIOS}${id}`).json()) as Record<string, unknown>;
    const parse = parseTurns(name, config);
    found.push({
      id: name,
      spec: parseSpec(name, config),
      turns: await Promise.all(parse.files.map((file) => Bun.file(`${parse.root}/${file}`).text())),
      skillTurn: parse.skillTurn,
    });
  }
  return found.toSorted((a, b) => a.id.localeCompare(b.id));
};

const results: Result[] = [];
const list = await scenarios();
if (list.length === 0) throw new Error("no scenarios selected");
const scratch = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-outcome-${process.pid}`;

for (const [index, scenario] of list.entries()) {
  for (const arm of (Bun.env.SPECTRE_OUTCOME_ARMS ?? "bare,agent,lean,skill").split(",") as Arm[]) {
    const directory = `${scratch}/${scenario.id}-${arm}`;
    await copy(`${SCENARIOS}${scenario.id}`, directory);
    await materialize(directory);
    const before = await tree(directory);
    let server: Booted | undefined;
    const started = Date.now();
    const offset = arm === "bare" ? 0 : arm === "agent" ? 1 : arm === "lean" ? 2 : 3;
    try {
      server = await boot({
        directory,
        port: PORT + index * 4 + offset,
        ...(arm === "bare" ? {} : { plugin: PLUGIN }),
      });
      const picked = select(await server.client.models(), { models: MODEL, variant: VARIANT });
      const model = picked.models[0];
      if (model === undefined) throw new Error(`no model matched ${MODEL}#${VARIANT}`);
      const seen = await run(
        server.client,
        model,
        directory,
        scenario.turns,
        arm,
        scenario.spec.skill,
        scenario.skillTurn,
      );
      if (scenario.spec.hidden !== undefined) {
        await Bun.$`cp -R ${ROOT}hidden/${scenario.spec.hidden}/. ${directory}/`.quiet();
        await materialize(directory);
      }
      const verdict = await check(directory, before, scenario.spec);
      results.push({
        scenario: scenario.id,
        arm,
        pass: verdict.pass,
        reason: verdict.reason,
        tokens: seen.tokens,
        skills: seen.skills,
        loaded: [
          ...new Set(
            seen.skillCalls
              .filter((call) => call.status === "completed" && call.id !== "")
              .map((call) => call.id),
          ),
        ],
        tools: seen.tools,
        skillCalls: seen.skillCalls,
        changed: await changedFiles(directory, before),
        ms: Date.now() - started,
      });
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
      });
    } finally {
      server?.stop();
    }
    const last = results.at(-1)!;
    console.log(
      `${last.scenario.padEnd(18)} ${arm.padEnd(5)} ${last.pass ? "PASS" : "FAIL"}  ${String(last.tokens).padStart(8)} tok  ${last.ms}ms  loaded:${last.loaded.join(",") || "-"}  tools:${last.tools.slice(0, 5).join(",") || "-"}`,
    );
    if (!last.pass) console.log(`  ${last.reason}`);
  }
}

await Bun.write(
  `${ROOT}../outcome-last.json`,
  `${JSON.stringify({ at: new Date().toISOString(), model: `${MODEL}#${VARIANT}`, results }, null, 2)}\n`,
);
const passed = results.filter((result) => result.pass).length;
console.log(`\n${passed}/${results.length} passes. ${MODEL}#${VARIANT}`);
if (Bun.env.SPECTRE_OUTCOME_KEEP === "1") {
  const keep = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-outcome-keep`;
  await Bun.$`rm -rf ${keep}`.quiet();
  await Bun.$`cp -R ${scratch} ${keep}`.quiet();
  console.log(`kept ${keep}`);
} else {
  await Bun.$`rm -rf ${scratch}`.quiet();
}
