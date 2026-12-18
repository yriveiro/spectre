#!/usr/bin/env bun
import { Database } from "bun:sqlite";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ModelRef } from "@opencode/client";
import { compareCohorts } from "../../tools/definitions/search/cohort";
import type { UsageRecord } from "../../tools/definitions/search/measure";
import { PINNED, select } from "../models";
import type { Opencode } from "../opencode";
import { type Live, providerKeyEnv, startLive } from "../resume/live";
import { allRecordsFromSqlite, recordsFromSqlite, usagePrefix } from "./records";
import {
  applyHiddenTests,
  checkOutcome,
  loadOutcomeScenarios,
  type OutcomeScenario,
  prepareOutcomeWorkspace,
  treeDigest,
} from "./scenario";
import { type CohortArmName, type CohortTrial, formatComparison, summarizeArm } from "./score";
import { auditCueArm, type StagedCueArm, stageCueArm } from "./stage";

const USAGE = `Usage:
  bun run eval:cohort -- --self-test
  bun run eval:cohort -- --live [--trials=1] [--model=provider/id#variant] [--scenarios=a,b] [--keep]
`;

const TURN_BODY = "Work directly on the task. Do not load any skill.";

interface CliOptions {
  readonly help: boolean;
  readonly selfTest: boolean;
  readonly live: boolean;
  readonly trials?: number;
  readonly model?: string;
  readonly scenarios: ReadonlyArray<string>;
  readonly keep: boolean;
}

const parseCli = (argv: ReadonlyArray<string>): CliOptions => {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (const raw of argv) {
    if (!raw.startsWith("--")) {
      if (raw === "-h") flags.add("help");
      continue;
    }
    const eq = raw.indexOf("=");
    if (eq === -1) flags.add(raw.slice(2));
    else values.set(raw.slice(2, eq), raw.slice(eq + 1));
  }

  const rawTrials = values.get("trials");
  let trials: number | undefined;
  if (rawTrials !== undefined) {
    const parsed = Number.parseInt(rawTrials, 10);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error(`Invalid --trials value: ${rawTrials}`);
    }
    trials = parsed;
  }

  const scenarios = (values.get("scenarios") ?? "")
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "");

  return {
    help: flags.has("help"),
    selfTest: flags.has("self-test"),
    live: flags.has("live"),
    ...(trials === undefined ? {} : { trials }),
    ...(values.get("model") === undefined ? {} : { model: values.get("model") }),
    scenarios,
    keep: flags.has("keep"),
  };
};

interface ModelChoice {
  readonly base: string;
  readonly variant: string;
}

const modelChoiceOf = (cliModel: string | undefined): ModelChoice => {
  const raw = cliModel ?? Bun.env.SPECTRE_COHORT_MODEL ?? PINNED;
  const hash = raw.indexOf("#");
  const base = hash === -1 ? raw : raw.slice(0, hash);
  const variant = hash === -1 ? (Bun.env.SPECTRE_COHORT_VARIANT ?? "high") : raw.slice(hash + 1);
  if (base === "" || variant === "") {
    throw new Error(`invalid model reference: "${raw}"`);
  }
  return { base, variant };
};

interface SelfTestOutcome {
  readonly passed: boolean;
  readonly findings: ReadonlyArray<string>;
  readonly lines: ReadonlyArray<string>;
}

interface RawUsageRow {
  readonly session: string;
  readonly project: string;
  readonly lookups: number;
  readonly reads: number;
  readonly edits: number;
  readonly subagents: number;
  readonly packed: number;
  readonly measured: Readonly<Record<string, never>>;
  readonly cue?: boolean;
  readonly firstTouch?: "lookup-first" | "read-first";
}

const selftestRows = (project: string): ReadonlyArray<RawUsageRow> => {
  const rows: Array<RawUsageRow> = [];
  for (const [arm, lookupFirst, cue] of [
    ["cues", 6, true],
    ["no-cues", 4, false],
  ] as const) {
    for (let index = 1; index <= 7; index += 1) {
      rows.push({
        session: `${arm}_read_${index}`,
        project,
        lookups: index <= lookupFirst ? 1 : 0,
        reads: 1,
        edits: 0,
        subagents: 0,
        packed: 0,
        measured: {},
        cue,
        firstTouch: index <= lookupFirst ? "lookup-first" : "read-first",
      });
    }
    for (let index = 1; index <= 2; index += 1) {
      rows.push({
        session: `${arm}_idle_${index}`,
        project,
        lookups: 0,
        reads: 0,
        edits: 0,
        subagents: 0,
        packed: 0,
        measured: {},
        cue,
      });
    }
  }
  return rows;
};

const writeUsageDb = async (
  dbPath: string,
  key: string,
  rows: ReadonlyArray<RawUsageRow>,
): Promise<void> => {
  const db = new Database(dbPath, { create: true });
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        time_created INTEGER NOT NULL,
        time_updated INTEGER NOT NULL
      );
    `);
    db.query("INSERT INTO kv (key, value, time_created, time_updated) VALUES (?1, ?2, ?3, ?4)").run(
      key,
      JSON.stringify({ records: rows }),
      1,
      1,
    );
  } finally {
    db.close();
  }
};

const selftestTrials: ReadonlyArray<CohortTrial> = [
  { arm: "cues", scenario: "duration-bug", pass: true, tokens: 100, ms: 1000 },
  { arm: "cues", scenario: "cache-key", pass: false, tokens: 300, ms: 3000 },
  { arm: "no-cues", scenario: "duration-bug", pass: true, tokens: 50, ms: 500 },
  { arm: "no-cues", scenario: "cache-key", pass: false, tokens: 100, ms: 2500 },
];

export const runSelfTest = async (): Promise<SelfTestOutcome> => {
  const findings: Array<string> = [];
  const lines: Array<string> = [];
  const scratch = join(
    Bun.env.TMPDIR ?? "/tmp",
    `spectre-cohort-selftest-${crypto.randomUUID().slice(0, 8)}`,
  );
  await mkdir(scratch, { recursive: true });
  try {
    const cues = await stageCueArm({ baseDir: scratch, arm: "cues" });
    const noCues = await stageCueArm({ baseDir: scratch, arm: "no-cues" });
    const cuesAudit = await auditCueArm(cues);
    const noCuesAudit = await auditCueArm(noCues);
    if (!cuesAudit.ok) {
      findings.push(`cues arm audit failed: ${cuesAudit.findings.join("; ")}`);
    }
    if (!noCuesAudit.ok) {
      findings.push(`no-cues arm audit failed: ${noCuesAudit.findings.join("; ")}`);
    }
    if (noCues.edits.length !== 1) {
      findings.push(`no-cues arm expected one staged edit, got ${noCues.edits.length}`);
    }
    lines.push(`staged cues arm: ${cuesAudit.ok ? "ok" : "failed"} (cue=${String(cuesAudit.cue)})`);
    lines.push(
      `staged no-cues arm: ${noCuesAudit.ok ? "ok" : "failed"} (cue=${String(noCuesAudit.cue)})`,
    );

    const project = "prj_cohort_selftest";
    const dbPath = join(scratch, "selftest.db");
    const rows = selftestRows(project);
    await writeUsageDb(dbPath, `${usagePrefix()}${project}`, rows);
    const decoded = await recordsFromSqlite(dbPath, project);
    const all = await allRecordsFromSqlite(dbPath);
    if (decoded.length !== rows.length) {
      findings.push(`sqlite decode expected ${rows.length} rows, got ${decoded.length}`);
    }
    if (all.length !== rows.length) {
      findings.push(`sqlite prefix decode expected ${rows.length} rows, got ${all.length}`);
    }
    const comparison = compareCohorts(decoded);
    if (comparison.cohorts.cues.sessions !== 9) {
      findings.push(`cues cohort expected 9 sessions, got ${comparison.cohorts.cues.sessions}`);
    }
    if (comparison.cohorts.noCues.sessions !== 9) {
      findings.push(
        `no-cues cohort expected 9 sessions, got ${comparison.cohorts.noCues.sessions}`,
      );
    }
    if (comparison.cohorts.unknown.sessions !== 0) {
      findings.push(
        `unknown cohort expected 0 sessions, got ${comparison.cohorts.unknown.sessions}`,
      );
    }
    if (comparison.verdict !== "keep") {
      findings.push(`cohort verdict expected keep, got ${comparison.verdict}`);
    }
    lines.push(
      `sqlite records: ${decoded.length} decoded (cues ${comparison.cohorts.cues.sessions}, no-cues ${comparison.cohorts.noCues.sessions}, unknown ${comparison.cohorts.unknown.sessions})`,
    );
    for (const line of comparison.summary.split("\n")) lines.push(line);

    const cuesSummary = summarizeArm(selftestTrials, "cues");
    const noCuesSummary = summarizeArm(selftestTrials, "no-cues");
    const empty = summarizeArm([], "cues");
    if (
      cuesSummary.runs !== 2 ||
      cuesSummary.passed !== 1 ||
      cuesSummary.passRate !== 0.5 ||
      cuesSummary.meanTokens !== 200 ||
      cuesSummary.meanMs !== 2000
    ) {
      findings.push("cues arm summary did not match the sample trials");
    }
    if (
      noCuesSummary.runs !== 2 ||
      noCuesSummary.passed !== 1 ||
      noCuesSummary.passRate !== 0.5 ||
      noCuesSummary.meanTokens !== 75 ||
      noCuesSummary.meanMs !== 1500
    ) {
      findings.push("no-cues arm summary did not match the sample trials");
    }
    if (
      empty.runs !== 0 ||
      empty.passRate !== 0 ||
      empty.meanTokens !== 0 ||
      empty.meanMs !== 0 ||
      !Number.isFinite(empty.passRate) ||
      !Number.isFinite(empty.meanTokens) ||
      !Number.isFinite(empty.meanMs)
    ) {
      findings.push("an empty arm summary must use zero values, never NaN");
    }
    const formatted = formatComparison(cuesSummary, noCuesSummary);
    if (!formatted.includes("tokens") || !formatted.includes("ms") || !formatted.includes("1/2")) {
      findings.push("formatComparison omitted pass counts, tokens, or timing");
    }
    lines.push(`trial scoring: ${formatted.replaceAll("\n", " | ")}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return { passed: findings.length === 0, findings, lines };
};

const runTurn = async (
  client: Opencode,
  model: ModelRef,
  directory: string,
  text: string,
  body: string,
  arm: CohortArmName,
  index: number,
): Promise<number> => {
  const session = await client.session.create({
    title: `cohort-${arm}-${index + 1}`,
    agent: "spectre",
    model,
    location: { directory },
  });
  try {
    await client.session.prompt({ sessionID: session.id, text: `${text}\n\n${body}` });
    await client.experimental.session.wait({ sessionID: session.id });
    const transcript = await client.transcript(session.id);
    if (transcript.failure !== undefined) throw new Error(transcript.failure.reason);
    return transcript.usage?.total ?? 0;
  } finally {
    await client.session.remove({ sessionID: session.id }).catch(() => {});
  }
};

interface LiveOptions {
  readonly trials: number;
  readonly model: ModelChoice;
  readonly scenarios: ReadonlyArray<string>;
  readonly keep: boolean;
}

interface TrialResult {
  readonly trial: CohortTrial;
  readonly reason: string;
  readonly records: ReadonlyArray<UsageRecord>;
}

const readTrialRecords = async (dbPath: string): Promise<ReadonlyArray<UsageRecord>> => {
  if (!(await Bun.file(dbPath).exists())) return [];
  try {
    return await allRecordsFromSqlite(dbPath);
  } catch (cause) {
    console.error(
      `  warning: could not read usage rows from ${dbPath}: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return [];
  }
};

const runLiveTrial = async (input: {
  readonly staged: StagedCueArm;
  readonly scenario: OutcomeScenario;
  readonly index: number;
  readonly scratch: string;
  readonly options: LiveOptions;
}): Promise<TrialResult> => {
  const label = `${input.scenario.id}-${input.staged.arm}-${input.index + 1}`;
  const directory = join(input.scratch, "trials", label);
  const dbPath = join(input.scratch, "db", `${label}.db`);
  await prepareOutcomeWorkspace(input.scenario, directory);
  const before = await treeDigest(directory);
  const started = Date.now();
  let live: Live | undefined;
  let tokens = 0;
  let pass = false;
  let reason = "ok";
  try {
    live = await startLive({
      workspace: directory,
      pluginDir: input.staged.pluginDir,
      model: `${input.options.model.base}#${input.options.model.variant}`,
      env: { ...providerKeyEnv(Bun.env), OPENCODE_DB: dbPath },
    });
    const picked = select(await live.client.models(), {
      models: input.options.model.base,
      variant: input.options.model.variant,
    });
    const model = picked.models[0];
    if (model === undefined) {
      throw new Error(
        `no model matched ${input.options.model.base}#${input.options.model.variant}`,
      );
    }
    for (const [turnIndex, text] of input.scenario.turns.entries()) {
      tokens += await runTurn(
        live.client,
        model,
        live.workspace,
        text,
        TURN_BODY,
        input.staged.arm,
        turnIndex,
      );
    }
    await applyHiddenTests(input.scenario, live.workspace);
    const verdict = await checkOutcome(input.scenario, live.workspace, before);
    pass = verdict.pass;
    reason = verdict.reason;
  } catch (cause) {
    reason = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (live !== undefined) {
      try {
        await live.stop();
      } catch (cause) {
        console.error(
          `  warning: stopping the live server failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    }
  }
  const records = await readTrialRecords(dbPath);
  return {
    trial: {
      arm: input.staged.arm,
      scenario: input.scenario.id,
      pass,
      tokens,
      ms: Date.now() - started,
    },
    reason,
    records,
  };
};

const runLive = async (options: LiveOptions): Promise<void> => {
  const scenarios = await loadOutcomeScenarios(options.scenarios);
  if (scenarios.length === 0) throw new Error("no outcome scenarios selected");
  const scratch = join(
    Bun.env.TMPDIR ?? "/tmp",
    `spectre-cohort-${crypto.randomUUID().slice(0, 8)}`,
  );
  await mkdir(join(scratch, "db"), { recursive: true });
  await mkdir(join(scratch, "trials"), { recursive: true });
  try {
    const cues = await stageCueArm({ baseDir: scratch, arm: "cues" });
    const noCues = await stageCueArm({ baseDir: scratch, arm: "no-cues" });
    const audits = await Promise.all([auditCueArm(cues), auditCueArm(noCues)]);
    for (const audit of audits) {
      if (!audit.ok) {
        throw new Error(`staged ${audit.arm} arm failed its probe: ${audit.findings.join("; ")}`);
      }
    }
    const arms: ReadonlyArray<StagedCueArm> = [cues, noCues];
    const trials: Array<CohortTrial> = [];
    const records: Array<UsageRecord> = [];
    for (const scenario of scenarios) {
      for (let index = 0; index < options.trials; index += 1) {
        const ordered = index % 2 === 0 ? arms : [...arms].reverse();
        for (const staged of ordered) {
          const outcome = await runLiveTrial({
            staged,
            scenario,
            index,
            scratch,
            options,
          });
          trials.push(outcome.trial);
          records.push(...outcome.records);
          console.log(
            `${outcome.trial.scenario.padEnd(18)} ${outcome.trial.arm.padEnd(7)} ${outcome.trial.pass ? "PASS" : "FAIL"}  ${String(outcome.trial.tokens).padStart(8)} tok  ${outcome.trial.ms}ms`,
          );
          if (!outcome.trial.pass) console.log(`  ${outcome.reason}`);
        }
      }
    }
    console.log(
      `\n${formatComparison(summarizeArm(trials, "cues"), summarizeArm(trials, "no-cues"))}`,
    );
    console.log(`\n${compareCohorts(records).summary}`);
  } finally {
    if (options.keep) console.log(`kept ${scratch}`);
    else await rm(scratch, { recursive: true, force: true });
  }
};

const main = async (): Promise<void> => {
  let cli: CliOptions;
  try {
    cli = parseCli(Bun.argv.slice(2));
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : String(cause));
    console.error(USAGE);
    process.exit(2);
  }

  if (cli.help) {
    console.log(USAGE);
    return;
  }

  if (cli.selfTest === cli.live) {
    console.error("Specify exactly one of --self-test or --live.\n");
    console.error(USAGE);
    process.exit(2);
  }

  if (cli.selfTest) {
    const result = await runSelfTest();
    console.log("eval:cohort self-test");
    for (const line of result.lines) console.log(`- ${line}`);
    for (const finding of result.findings) console.error(`finding: ${finding}`);
    console.log(`self-test: ${result.passed ? "PASS" : "FAIL"}`);
    if (!result.passed) process.exit(1);
    return;
  }

  await runLive({
    trials: cli.trials ?? 1,
    model: modelChoiceOf(cli.model),
    scenarios: cli.scenarios,
    keep: cli.keep,
  });
};

if (import.meta.main) await main();
