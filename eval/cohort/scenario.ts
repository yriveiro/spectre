import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const OUTCOME_ROOT = Bun.fileURLToPath(new URL("../outcome/", import.meta.url));
const SCENARIOS_ROOT = `${OUTCOME_ROOT}scenarios/`;
const TURNS_ROOT = `${OUTCOME_ROOT}turns/`;
const HIDDEN_ROOT = `${OUTCOME_ROOT}hidden/`;

export interface OutcomeRule {
  readonly path: string;
  readonly text: string;
}

export interface OutcomeSpec {
  readonly skill: string;
  readonly command: ReadonlyArray<string>;
  readonly mustChange: ReadonlyArray<string>;
  readonly mustNotChange: ReadonlyArray<string>;
  readonly mustNotContain: ReadonlyArray<OutcomeRule>;
  readonly hidden?: string;
}

export interface OutcomeScenario {
  readonly id: string;
  readonly spec: OutcomeSpec;
  readonly turns: ReadonlyArray<string>;
  readonly directory: string;
}

const stringList = (name: string, config: Record<string, unknown>, key: string): string[] => {
  const value = config[key] ?? [];
  if (!Array.isArray(value) || value.some((one) => typeof one !== "string")) {
    throw new Error(`${name}: ${key} must be a string array`);
  }
  return value;
};

const ruleList = (name: string, config: Record<string, unknown>, key: string): OutcomeRule[] => {
  const value = config[key] ?? [];
  if (
    !Array.isArray(value) ||
    value.some(
      (one) =>
        typeof one !== "object" ||
        one === null ||
        typeof (one as OutcomeRule).path !== "string" ||
        typeof (one as OutcomeRule).text !== "string",
    )
  ) {
    throw new Error(`${name}: ${key} must be an array of { path, text }`);
  }
  return value as OutcomeRule[];
};

const parseSpec = (name: string, config: Record<string, unknown>): OutcomeSpec => {
  if (typeof config.skill !== "string") throw new Error(`${name}: scenario.json has no skill`);
  if (!Array.isArray(config.command) || config.command.some((one) => typeof one !== "string")) {
    throw new Error(`${name}: scenario.json has no command array`);
  }
  return {
    skill: config.skill,
    command: config.command as string[],
    mustChange: stringList(name, config, "mustChange"),
    mustNotChange: stringList(name, config, "mustNotChange"),
    mustNotContain: ruleList(name, config, "mustNotContain"),
    ...(typeof config.hidden === "string" ? { hidden: config.hidden } : {}),
  };
};

const parseTurns = (
  name: string,
  config: Record<string, unknown>,
): { readonly files: ReadonlyArray<string>; readonly root: string } => {
  const explicit = Array.isArray(config.turns);
  const files = explicit ? stringList(name, config, "turns") : ["task.md"];
  return { files, root: explicit ? `${TURNS_ROOT}${name}` : `${SCENARIOS_ROOT}${name}` };
};

export const loadOutcomeScenarios = async (
  only: ReadonlyArray<string> = [],
): Promise<ReadonlyArray<OutcomeScenario>> => {
  const found: Array<OutcomeScenario> = [];
  for await (const entry of new Bun.Glob("*/scenario.json").scan(SCENARIOS_ROOT)) {
    const id = entry.replace("/scenario.json", "");
    if (only.length > 0 && !only.includes(id)) continue;
    const config = (await Bun.file(`${SCENARIOS_ROOT}${entry}`).json()) as Record<string, unknown>;
    const turns = parseTurns(id, config);
    found.push({
      id,
      spec: parseSpec(id, config),
      turns: await Promise.all(turns.files.map((file) => Bun.file(`${turns.root}/${file}`).text())),
      directory: `${SCENARIOS_ROOT}${id}`,
    });
  }
  return found.toSorted((left, right) => left.id.localeCompare(right.id));
};

export const prepareOutcomeWorkspace = async (
  scenario: OutcomeScenario,
  directory: string,
): Promise<void> => {
  await Bun.$`rm -rf ${directory}`.quiet();
  await mkdir(directory, { recursive: true });
  await Bun.$`cp -R ${scenario.directory}/. ${directory}/`.quiet();
};

export const materializeOutcomeTests = async (directory: string): Promise<void> => {
  for await (const file of new Bun.Glob("**/*.test.ts.txt").scan(directory)) {
    const source = join(directory, file);
    const target = join(directory, file.replace(/\.txt$/, ""));
    await Bun.$`mv ${source} ${target}`.quiet();
  }
};

export const applyHiddenTests = async (
  scenario: OutcomeScenario,
  directory: string,
): Promise<void> => {
  if (scenario.spec.hidden === undefined) return;
  await Bun.$`cp -R ${HIDDEN_ROOT}${scenario.spec.hidden}/. ${directory}/`.quiet();
  await materializeOutcomeTests(directory);
};

const digestOf = async (path: string): Promise<string> =>
  String(Bun.hash(await Bun.file(path).text()));

export const treeDigest = async (directory: string): Promise<Map<string, string>> => {
  const files = new Map<string, string>();
  for await (const relative of new Bun.Glob("**/*").scan(directory)) {
    if (relative.startsWith(".opencode-config/") || relative.startsWith("node_modules/")) continue;
    const path = join(directory, relative);
    const stat = await Bun.file(path).stat();
    if (!stat.isFile()) continue;
    files.set(relative, await digestOf(path));
  }
  return files;
};

export const checkOutcome = async (
  scenario: OutcomeScenario,
  directory: string,
  before: ReadonlyMap<string, string>,
): Promise<{ readonly pass: boolean; readonly reason: string }> => {
  const [command, ...args] = scenario.spec.command;
  if (command === undefined) return { pass: false, reason: "scenario has no command" };
  const proc = Bun.spawnSync([command, ...args], { cwd: directory });
  if (proc.exitCode !== 0) {
    const output = `${proc.stdout.toString()}${proc.stderr.toString()}`.trim();
    return { pass: false, reason: `command failed: ${output.split("\n").slice(-3).join(" | ")}` };
  }
  for (const path of scenario.spec.mustChange) {
    if (before.get(path) === (await digestOf(join(directory, path)))) {
      return { pass: false, reason: `${path} did not change` };
    }
  }
  for (const path of scenario.spec.mustNotChange) {
    if (before.get(path) !== (await digestOf(join(directory, path)))) {
      return { pass: false, reason: `${path} changed but should not` };
    }
  }
  for (const rule of scenario.spec.mustNotContain) {
    const text = await Bun.file(join(directory, rule.path)).text();
    if (text.includes(rule.text)) {
      return { pass: false, reason: `${rule.path} still contains ${rule.text}` };
    }
  }
  return { pass: true, reason: "ok" };
};
