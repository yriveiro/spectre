import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Duration, Effect, Schema } from "effect";
import { durableTool, jsonCodec } from "#tools/jobs";
import { Process } from "#tools/process";
import { compareCohorts, findingsOf } from "./cohort";
import { CONTRACT, INSTALL, MAP_USAGE, PACK_USAGE, REVIEW_USAGE } from "./contract";
import { legendSeenFile, recordLegendSeen } from "./legend";
import { recordCheckOnce, recordPackOnce, recordsOf, type UsageRecord } from "./measure";
import { codeMutationOf, type Health } from "./policy";
import { rootOf } from "./root";
import { relativeScope, scope } from "./run";
import { provideSearch, Search } from "./service";
import { codePath } from "./signals";
import { cueFor, memoryOf, remember } from "./state";
import {
  isViewVerb,
  MapResult,
  ReviewResult,
  type ViewPlan,
  type ViewVerb,
  viewOutcomeOf,
  viewPlanOf,
} from "./views";
import {
  type Delta,
  type Pack,
  parseDelta,
  parsePack,
  parseTestGate,
  scopeArgOf,
  type TestGate,
  testRowPaths,
} from "./wire";

export const RipwireInput = Schema.Struct({
  action: Schema.optionalKey(
    Schema.Literals(["check", "report", "pack", "review", "map"]),
  ).annotate({
    description:
      "Defaults to `check` (run --quality-delta --scope and --test-gate --json on edited code). `pack` carves `task` into `partition` slices for fan-out. `report` audits session usage records. `review` runs `verb` from pr-context, merge-scout, plan-lanes. `map` runs `verb` from report, mermaid, communities, zoom, owners, tree.",
  }),
  paths: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "Optional project-relative code paths to check instead of session memory.",
  }),
  range: Schema.optionalKey(Schema.String).annotate({
    description:
      "Optional git revision or two-dot range (such as `main..HEAD`) for `--quality-delta=<range>`.",
  }),
  task: Schema.optionalKey(Schema.String).annotate({
    description:
      'Required for `action: "pack"` and `review` verb `plan-lanes`: the task text to carve into slices or plan lanes for.',
  }),
  partition: Schema.optionalKey(Schema.Number).annotate({
    description: 'Required for `action: "pack"`: an integer slice count from 2 to 16.',
  }),
  verb: Schema.optionalKey(
    Schema.Literals([
      "pr-context",
      "merge-scout",
      "plan-lanes",
      "report",
      "mermaid",
      "communities",
      "zoom",
      "owners",
      "tree",
    ]),
  ).annotate({
    description:
      'Required for `action: "review"` (pr-context, merge-scout, plan-lanes) or `action: "map"` (report, mermaid, communities, zoom, owners, tree): the one view flag to run.',
  }),
  base: Schema.optionalKey(Schema.String).annotate({
    description: "For `review` verb `pr-context`: the base ref to compare against.",
  }),
  refs: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "For `review` verb `merge-scout`: one or more refs to compare.",
  }),
  lanes: Schema.optionalKey(Schema.Number).annotate({
    description: "For `review` verb `plan-lanes`: an integer lane count from 2 to 16.",
  }),
  symbol: Schema.optionalKey(Schema.String).annotate({
    description: "For `map` verb `owners`: the symbol to inspect.",
  }),
  depth: Schema.optionalKey(Schema.Number).annotate({
    description: "For `map` verb `zoom`: an integer depth of at least 1.",
  }),
});

const Finding = Schema.Struct({
  session: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  count: Schema.Number,
  missing: Schema.String,
});

const TestRunRow = Schema.Struct({
  paths: Schema.Array(Schema.String),
  hops: Schema.optionalKey(Schema.Number),
  n: Schema.optionalKey(Schema.Number),
  runUnknown: Schema.optionalKey(Schema.Boolean),
});

const UntestedRow = Schema.Struct({
  sym: Schema.String,
  p: Schema.String,
  l: Schema.Number,
  ccx: Schema.Number,
});

const Graph = Schema.Struct({
  ambiguous: Schema.optionalKey(Schema.Number),
  unresolved: Schema.optionalKey(Schema.Number),
  unindexed: Schema.optionalKey(Schema.Number),
});

const CheckResult = Schema.Struct({
  action: Schema.Literals(["check"]),
  status: Schema.Literals(["ok", "gating", "partial", "nothing-edited", "absent", "refused"]),
  sha: Schema.String,
  at: Schema.optionalKey(Schema.String),
  verdict: Schema.optionalKey(Schema.Literals(["block", "warn", "pass"])),
  gating: Schema.Number,
  regressions: Schema.Number,
  newSymbols: Schema.Number,
  newSymbolRows: Schema.Array(Schema.String),
  testsToRun: Schema.optionalKey(Schema.Array(TestRunRow)),
  tests: Schema.optionalKey(Schema.Number),
  untested: Schema.optionalKey(Schema.Number),
  runFirst: Schema.optionalKey(Schema.Number),
  testsCapped: Schema.optionalKey(Schema.Boolean),
  untestedCapped: Schema.optionalKey(Schema.Boolean),
  untestedBlastRadius: Schema.optionalKey(Schema.Array(UntestedRow)),
  graph: Schema.optionalKey(Graph),
  countsFloor: Schema.optionalKey(Schema.Boolean),
  declinedCalls: Schema.optionalKey(Schema.Number),
  obligation: Schema.optionalKey(Schema.Boolean),
  stale: Schema.optionalKey(Schema.Number),
  staleByKind: Schema.optionalKey(Schema.String),
  acked: Schema.optionalKey(Schema.Number),
  scope: Schema.optionalKey(Schema.String),
  scopedOut: Schema.optionalKey(Schema.Number),
  scopedOutGating: Schema.optionalKey(Schema.Number),
  coversSession: Schema.optionalKey(Schema.Boolean),
  paths: Schema.Array(Schema.String),
  commands: Schema.Array(Schema.String),
  summary: Schema.String,
});

const MissedRates = Schema.Struct({
  delta: Schema.Number,
  lookup: Schema.Number,
  fanout: Schema.Number,
});

const CohortArm = Schema.Struct({
  sessions: Schema.Number,
  readSessions: Schema.Number,
  firstTouchLookup: Schema.Number,
  firstTouchRate: Schema.Number,
  missed: MissedRates,
});

const CohortComparison = Schema.Struct({
  cohorts: Schema.Struct({
    cues: CohortArm,
    noCues: CohortArm,
    unknown: CohortArm,
  }),
  firstTouchDelta: Schema.Number,
  missedDelta: MissedRates,
  verdict: Schema.Literals(["keep", "inert", "insufficient"]),
  summary: Schema.String,
});

const ReportResult = Schema.Struct({
  action: Schema.Literals(["report"]),
  status: Schema.Literals(["reported"]),
  project: Schema.String,
  sessions: Schema.Number,
  findings: Schema.Array(Finding),
  comparison: Schema.optionalKey(CohortComparison),
  summary: Schema.String,
});

const PackResult = Schema.Struct({
  action: Schema.Literals(["pack"]),
  status: Schema.Literals(["packed", "partial", "absent", "refused"]),
  partitions: Schema.Number,
  requested: Schema.Number,
  overlapMax: Schema.optionalKey(Schema.String),
  overlapMean: Schema.optionalKey(Schema.String),
  sharedSymbols: Schema.optionalKey(Schema.Number),
  unionSymbols: Schema.optionalKey(Schema.Number),
  coreSymbols: Schema.optionalKey(Schema.Number),
  modules: Schema.optionalKey(Schema.Number),
  totalBytes: Schema.optionalKey(Schema.Number),
  bytes: Schema.Number,
  answer: Schema.String,
  commands: Schema.Array(Schema.String),
  summary: Schema.String,
});

export const RipwireOutput = Schema.Union([
  CheckResult,
  ReportResult,
  PackResult,
  ReviewResult,
  MapResult,
]);

type Finding = typeof Finding.Type;
type CheckOutput = typeof CheckResult.Type;
type PackOutput = typeof PackResult.Type;
type TestRunRow = typeof TestRunRow.Type;
type UntestedRow = typeof UntestedRow.Type;

const describeReport = (
  project: string,
  records: ReadonlyArray<UsageRecord>,
  findings: ReadonlyArray<Finding>,
): string => {
  if (records.length === 0) return `No session in ${project} has been recorded yet.`;
  if (findings.length === 0)
    return `No session in ${project} skipped a ripwire verb across ${records.length} recorded.`;
  const rows = findings.map(
    (one) => `- ${one.session} (${one.count}): \`${one.missing}\` never ran`,
  );
  return `${findings.length} findings across ${records.length} sessions in ${project}:\n${rows.join("\n")}`;
};

const runReport = (ctx: Plugin.Context) =>
  Effect.gen(function* () {
    const project = ctx.location.project.id;
    const records = yield* recordsOf(ctx.storage, project);
    const findings = findingsOf(records);
    const baseSummary = describeReport(project, records, findings);
    const comparison = records.some((record) => record.cue !== undefined)
      ? compareCohorts(records)
      : undefined;
    const summary =
      comparison === undefined ? baseSummary : `${baseSummary}\n${comparison.summary}`;
    return {
      output: {
        action: "report" as const,
        status: "reported" as const,
        project,
        sessions: records.length,
        findings,
        ...(comparison === undefined ? {} : { comparison }),
        summary,
      },
      content: summary,
    };
  });

interface SpawnOutcome {
  readonly ok: boolean;
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

const spawnRipwire = Effect.fn("spectre.search.ripwire.spawn")(function* (
  args: readonly string[],
  cwd: string,
  timeoutMs: number = 20_000,
) {
  const process = yield* Process;
  const [binary, ...rest] = args;
  if (binary === undefined)
    return {
      ok: false,
      code: -1,
      stdout: "",
      stderr: "no binary to spawn",
      timedOut: false,
    } satisfies SpawnOutcome;
  const raced = yield* Effect.result(
    process.run({ command: binary, args: rest, cwd, env: { ...Bun.env } }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(timeoutMs),
        orElse: () => Effect.succeed(undefined),
      }),
    ),
  );
  if (raced._tag === "Failure")
    return {
      ok: false,
      code: -1,
      stdout: "",
      stderr: raced.failure.message,
      timedOut: false,
    } satisfies SpawnOutcome;
  if (raced.success === undefined)
    return { ok: false, code: -1, stdout: "", stderr: "", timedOut: true } satisfies SpawnOutcome;
  const { out, err, code } = raced.success;
  return { ok: true, code, stdout: out, stderr: err, timedOut: false } satisfies SpawnOutcome;
});

const emptyCheck = (
  status: CheckOutput["status"],
  summary: string,
  paths: Array<string> = [],
  commands: Array<string> = [],
): CheckOutput => ({
  action: "check",
  status,
  sha: "",
  gating: 0,
  regressions: 0,
  newSymbols: 0,
  newSymbolRows: [],
  coversSession: false,
  paths,
  commands,
  summary,
});

const failureMessage = (label: string, outcome: SpawnOutcome): string => {
  if (outcome.timedOut) return `${label} did not answer within 20000ms.`;
  const detail = outcome.stderr.trim();
  return detail === "" ? `${label} exited ${outcome.code}.` : detail;
};

const parseDiffCodePaths = (stdout: string, root: string): Array<string> => {
  const found = new Set<string>();
  for (const line of stdout.split("\n")) {
    const path = line.trim();
    if (path === "") continue;
    if (codePath(path) && scope(root, path) !== undefined) found.add(path);
  }
  return [...found].sort();
};

const RANGE_CODE_CAP = 100;
const GATE_FILES = [".ripwire_quality_acks", ".ripwire_arch_baseline", ".ripwire_config"];

const gateEditedOf = (root: string, edited: ReadonlySet<string>): Array<string> => {
  const scopes = new Set<string>();
  for (const path of edited) {
    const resolved = scope(root, path);
    if (resolved !== undefined) scopes.add(resolved);
  }
  return [...GATE_FILES]
    .filter((name) => {
      const resolved = scope(root, name);
      return resolved !== undefined && scopes.has(resolved);
    })
    .sort();
};

const appendGateEdited = (root: string, edited: ReadonlySet<string>, summary: string): string => {
  const names = gateEditedOf(root, edited);
  return names.length === 0 ? summary : `${summary}; gate-edited=${names.join(",")}`;
};

type SelectedPaths =
  | { readonly kind: "refused"; readonly summary: string }
  | { readonly kind: "empty" }
  | { readonly kind: "ready"; readonly paths: Array<string> };

type NormalizedEdited =
  | { readonly kind: "ready"; readonly paths: Set<string> }
  | { readonly kind: "refused"; readonly path: string };

const normalizeEditedCode = (root: string, editedCode: ReadonlySet<string>): NormalizedEdited => {
  const paths = new Set<string>();
  for (const path of editedCode) {
    const normalized = relativeScope(root, path);
    if (normalized === undefined) return { kind: "refused", path };
    paths.add(normalized);
  }
  return { kind: "ready", paths };
};

const unquotePorcelainPath = (raw: string): string =>
  raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/\\(["\\])/g, "$1") : raw;

const parsePorcelainLine = (line: string): string | undefined => {
  const clean = line.endsWith("\r") ? line.slice(0, -1) : line;
  if (clean.length < 4 || clean[2] !== " ") return undefined;
  const status = clean.slice(0, 2);
  if (status === "!!" || status[1] === "D" || status === "D ") return undefined;
  const rest = clean.slice(3);
  const arrow = status.includes("R") || status.includes("C") ? rest.lastIndexOf(" -> ") : -1;
  const target = arrow >= 0 ? rest.slice(arrow + 4) : rest;
  return unquotePorcelainPath(target);
};

const parsePorcelainCodePaths = (stdout: string, root: string, prefix: string): Array<string> => {
  const found = new Set<string>();
  for (const line of stdout.split("\n")) {
    const path = parsePorcelainLine(line);
    if (path === undefined) continue;
    if (prefix !== "" && !path.startsWith(prefix)) continue;
    const local = prefix === "" ? path : path.slice(prefix.length);
    if (codePath(local) && scope(root, local) !== undefined) found.add(local);
  }
  return [...found].sort();
};

const gitWorkingTreeCodePaths = Effect.fn("spectre.search.ripwire.gitPaths")(function* (
  root: string,
) {
  const [prefix, status] = yield* Effect.all(
    [
      spawnRipwire(["git", "rev-parse", "--show-prefix"], root, 20_000),
      spawnRipwire(["git", "status", "--porcelain", "-uall"], root, 20_000),
    ],
    { concurrency: "unbounded" },
  );
  if (!prefix.ok || prefix.code !== 0 || !status.ok || status.code !== 0) return undefined;
  return parsePorcelainCodePaths(status.stdout, root, prefix.stdout.trim());
});

const selectTargetPaths = (
  root: string,
  inputPaths: ReadonlyArray<string> | undefined,
  editedCode: ReadonlySet<string>,
): SelectedPaths => {
  if (inputPaths !== undefined && inputPaths.length > 0) {
    const escaped = inputPaths.find((candidate) => scope(root, candidate) === undefined);
    if (escaped !== undefined) {
      return {
        kind: "refused",
        summary: `${escaped} is outside ${root}, so no code index was read.`,
      };
    }
    const normalized = inputPaths
      .map((candidate) => relativeScope(root, candidate))
      .filter((candidate): candidate is string => candidate !== undefined && codePath(candidate));
    const paths = [...new Set(normalized)].sort();
    return paths.length === 0 ? { kind: "empty" } : { kind: "ready", paths };
  }
  const paths = [...editedCode].sort();
  return paths.length === 0 ? { kind: "empty" } : { kind: "ready", paths };
};

const editedPathsDirty = (
  dirtyPaths: ReadonlyArray<string> | undefined,
  editedCode: ReadonlySet<string>,
): boolean => {
  if (dirtyPaths === undefined) return true;
  const dirty = new Set(dirtyPaths);
  return [...editedCode].some((path) => dirty.has(path));
};

const checkPathsOf = (
  rangePaths: ReadonlyArray<string> | undefined,
  selectedPaths: ReadonlyArray<string>,
): {
  readonly targetPaths: Array<string>;
  readonly measuredPaths: ReadonlyArray<string>;
  readonly scopeText: string | undefined;
} => {
  const targetPaths =
    rangePaths === undefined
      ? [...selectedPaths]
      : [...new Set([...rangePaths, ...selectedPaths])].sort();
  const measuredPaths = rangePaths ?? targetPaths;
  return { targetPaths, measuredPaths, scopeText: scopeArgOf(measuredPaths) };
};

const resolveTargetPaths = (
  root: string,
  inputPaths: ReadonlyArray<string> | undefined,
  editedCode: ReadonlySet<string>,
  skipWorkingTree: boolean,
): Effect.Effect<SelectedPaths, never, Process> =>
  Effect.gen(function* () {
    const selected = selectTargetPaths(root, inputPaths, editedCode);
    if (skipWorkingTree || selected.kind !== "empty" || inputPaths !== undefined) return selected;
    const gitPaths = yield* gitWorkingTreeCodePaths(root);
    if (gitPaths === undefined || gitPaths.length === 0) return { kind: "empty" };
    return { kind: "ready", paths: gitPaths };
  });

const validRange = (range: string): boolean =>
  range !== "" &&
  range !== ".." &&
  !range.startsWith("-") &&
  !/\s/.test(range) &&
  !range.includes("...");

const checkStatus = (code: number, gating: number): "ok" | "gating" | "partial" => {
  if (code === 2 || gating > 0) return "gating";
  return code === 6 ? "partial" : "ok";
};

const formatCheckExtras = (parsed: Delta): string => {
  const parts: Array<string> = [];
  if (parsed.baseline) parts.push(`baseline=${parsed.baseline}`);
  if (parsed.stale.kind === "reported" && parsed.stale.value > 0)
    parts.push(`stale-acks=${parsed.stale.value}`);
  if (parsed.scopedOutGating.kind === "reported" && parsed.scopedOutGating.value > 0)
    parts.push(`outside-gating=${parsed.scopedOutGating.value}`);
  if (parsed.kindsSkipped) parts.push(`kinds_skipped=${parsed.kindsSkipped}`);
  if (parsed.alsoSkipped) parts.push(`also_skipped=${parsed.alsoSkipped}`);
  if (parsed.ingestScope) parts.push(`ingest_scope=${parsed.ingestScope}`);
  if (parsed.memoryNeed) parts.push(`memory_need=${parsed.memoryNeed}`);
  if (parsed.churn) parts.push(`churn=${parsed.churn}`);
  if (parsed.kindsNext) parts.push(`next=${parsed.kindsNext}`);
  return parts.length === 0 ? "" : ` (${parts.join(", ")})`;
};

const rowSummary = (row: TestRunRow): string => {
  const attrs: Array<string> = [];
  if (row.hops !== undefined) attrs.push(`hops=${row.hops}`);
  if (row.n !== undefined) attrs.push(`n=${row.n}`);
  if (row.runUnknown !== undefined) attrs.push(`run_unknown=${row.runUnknown}`);
  return `[${attrs.join(" ")}] ${row.paths.join(", ")}`;
};

const deltaSummary = (parsed: Delta, coversSession: boolean): string => {
  const parts: Array<string> = [];
  if (parsed.scope.kind === "reported") parts.push(`scope=${parsed.scope.value}`);
  if (parsed.scopedOut.kind === "reported") parts.push(`scoped_out=${parsed.scopedOut.value}`);
  if (parsed.scopedOutGating.kind === "reported")
    parts.push(`scoped_out_gating=${parsed.scopedOutGating.value}`);
  parts.push(`covers_session=${coversSession}`);
  if (parsed.stale.kind === "reported") parts.push(`stale=${parsed.stale.value}`);
  if (parsed.staleByKind.kind === "reported")
    parts.push(`stale_by_kind=${parsed.staleByKind.value}`);
  if (parsed.acked.kind === "reported") parts.push(`acked=${parsed.acked.value}`);
  return `delta ${parts.join(" ")}`;
};

const gateSummary = (gate: TestGate, obligation: boolean): string => {
  const parts: Array<string> = [];
  if (gate.tests.kind === "reported") parts.push(`tests=${gate.tests.value}`);
  if (gate.untested.kind === "reported") parts.push(`untested=${gate.untested.value}`);
  if (gate.runFirst.kind === "reported") parts.push(`run_first=${gate.runFirst.value}`);
  if (gate.testsCapped.kind === "reported") parts.push(`tests_capped=${gate.testsCapped.value}`);
  if (gate.untestedCapped.kind === "reported")
    parts.push(`untested_capped=${gate.untestedCapped.value}`);
  if (gate.countsFloor.kind === "reported") parts.push(`counts_floor=${gate.countsFloor.value}`);
  if (gate.declinedCalls.kind === "reported")
    parts.push(`declined_calls=${gate.declinedCalls.value}`);
  if (gate.graphAmbiguous.kind === "reported")
    parts.push(`graph_ambiguous=${gate.graphAmbiguous.value}`);
  const unresolved =
    gate.graphUnresolved.kind === "reported"
      ? `graph_unresolved=${gate.graphUnresolved.value}`
      : "graph_unresolved unknown";
  parts.push(unresolved);
  if (gate.graphUnindexed.kind === "reported")
    parts.push(`graph_unindexed=${gate.graphUnindexed.value}`);
  if (gate.at.kind === "reported") parts.push(`at=${gate.at.value}`);
  if (obligation) parts.push("obligation=true");
  return `test gate: ${parts.join(" ")}`;
};

const testsSummary = (gate: TestGate, rows: ReadonlyArray<TestRunRow>): string | undefined => {
  if (gate.testsToRun.kind !== "reported") return undefined;
  if (rows.length === 0) {
    const unresolved =
      gate.graphUnresolved.kind === "reported" ? String(gate.graphUnresolved.value) : " unknown";
    return `tests to run: none found within a floor graph (graph_unresolved=${unresolved}), not proof none exists.`;
  }
  return `tests to run: ${rows.map(rowSummary).join("; ")}`;
};

const blastSummary = (gate: TestGate, rows: ReadonlyArray<UntestedRow>): string | undefined => {
  if (gate.untestedBlastRadius.kind !== "reported" || rows.length === 0) return undefined;
  return `untested blast radius: ${rows
    .map((row) => `${row.sym}@${row.p}:${row.l} (ccx=${row.ccx})`)
    .join(", ")}`;
};

const buildCheckCommands = (
  ctx: Plugin.Context,
  binary: string,
  root: string,
  sessionID: string,
  targetPaths: Array<string>,
  scopeText: string | undefined,
  range?: string,
) => {
  const seen = legendSeenFile(ctx, sessionID);
  const seenArg = seen === undefined ? [] : [`--legend-seen=${seen}`];
  const deltaFlag = range === undefined ? "--quality-delta" : `--quality-delta=${range}`;
  const deltaArgs = [
    binary,
    root,
    deltaFlag,
    ...(scopeText === undefined ? [] : [`--scope=${scopeText}`]),
    ...seenArg,
  ];
  const gateArgs =
    targetPaths.length === 0
      ? undefined
      : [binary, root, `--test-gate=${targetPaths.join(",")}`, "--json", ...seenArg];
  const commands = [deltaArgs.join(" "), ...(gateArgs === undefined ? [] : [gateArgs.join(" ")])];
  return { deltaArgs, gateArgs, commands };
};

interface CheckOutputInput {
  readonly delta: SpawnOutcome;
  readonly parsed: Delta;
  readonly gate: SpawnOutcome | undefined;
  readonly parsedGate: ReturnType<typeof parseTestGate> | undefined;
  readonly root: string;
  readonly edited: ReadonlySet<string>;
  readonly scopeText: string | undefined;
  readonly paths: Array<string>;
  readonly measuredPaths: ReadonlyArray<string>;
  readonly rangeDirty: boolean;
  readonly commands: Array<string>;
}

const buildCheckOutput = ({
  delta,
  parsed,
  gate,
  parsedGate,
  root,
  edited,
  scopeText,
  paths,
  measuredPaths,
  rangeDirty,
  commands,
}: CheckOutputInput): CheckOutput => {
  const status = checkStatus(delta.code, parsed.gating);
  const gateValue = parsedGate?.kind === "parsed" ? parsedGate.gate : undefined;
  const obligation = gate?.code === 4;
  const scopeMatches =
    scopeText !== undefined && parsed.scope.kind === "reported" && parsed.scope.value === scopeText;
  const coversSession =
    status !== "partial" &&
    !rangeDirty &&
    scopeText !== undefined &&
    scopeMatches &&
    gateValue !== undefined &&
    coversEditedPaths(root, measuredPaths, edited);
  const rows =
    gateValue === undefined
      ? undefined
      : gateValue.testsToRun.kind === "reported"
        ? gateValue.testsToRun.value.map((row) => ({
            paths: [...testRowPaths(row)],
            ...(row.hops.kind === "reported" ? { hops: row.hops.value } : {}),
            ...(row.n.kind === "reported" ? { n: row.n.value } : {}),
            ...(row.runUnknown.kind === "reported" ? { runUnknown: row.runUnknown.value } : {}),
          }))
        : undefined;
  const blast =
    gateValue?.untestedBlastRadius.kind === "reported"
      ? gateValue.untestedBlastRadius.value.map((row) => ({
          sym: row.sym,
          p: row.p,
          l: row.l,
          ccx: row.ccx,
        }))
      : undefined;
  const graph =
    gateValue === undefined
      ? undefined
      : {
          ...(gateValue.graphAmbiguous.kind === "reported"
            ? { ambiguous: gateValue.graphAmbiguous.value }
            : {}),
          ...(gateValue.graphUnresolved.kind === "reported"
            ? { unresolved: gateValue.graphUnresolved.value }
            : {}),
          ...(gateValue.graphUnindexed.kind === "reported"
            ? { unindexed: gateValue.graphUnindexed.value }
            : {}),
        };
  const hasGraph = graph !== undefined && Object.keys(graph).length > 0;
  const at = parsed.sha === "" ? "" : ` at=${parsed.sha}`;
  const verdictText = parsed.verdict === undefined ? "" : `, verdict=${parsed.verdict}`;
  const extraText = formatCheckExtras(parsed);
  const sections = [
    `gating=${parsed.gating} regressions=${parsed.regressions} new-symbol=${parsed.newSymbols}${extraText}`,
    deltaSummary(parsed, coversSession),
    ...(gateValue === undefined ? [] : [gateSummary(gateValue, obligation)]),
    ...(gateValue === undefined || rows === undefined
      ? []
      : [testsSummary(gateValue, rows)].filter((one): one is string => one !== undefined)),
    ...(gateValue === undefined || blast === undefined
      ? []
      : [blastSummary(gateValue, blast)].filter((one): one is string => one !== undefined)),
  ];
  const summary = `ripwire check (${status}${at}${verdictText}): ${sections.join("; ")}`;
  return {
    action: "check",
    status,
    sha: parsed.sha,
    ...(parsed.verdict === undefined ? {} : { verdict: parsed.verdict }),
    gating: parsed.gating,
    regressions: parsed.regressions,
    newSymbols: parsed.newSymbols,
    newSymbolRows: parsed.newSymbolRows,
    ...(rows === undefined ? {} : { testsToRun: rows }),
    ...(gateValue === undefined
      ? {}
      : {
          ...(gateValue.tests.kind === "reported" ? { tests: gateValue.tests.value } : {}),
          ...(gateValue.untested.kind === "reported" ? { untested: gateValue.untested.value } : {}),
          ...(gateValue.runFirst.kind === "reported" ? { runFirst: gateValue.runFirst.value } : {}),
          ...(gateValue.testsCapped.kind === "reported"
            ? { testsCapped: gateValue.testsCapped.value }
            : {}),
          ...(gateValue.untestedCapped.kind === "reported"
            ? { untestedCapped: gateValue.untestedCapped.value }
            : {}),
          ...(blast === undefined ? {} : { untestedBlastRadius: blast }),
          ...(hasGraph ? { graph } : {}),
          ...(gateValue.countsFloor.kind === "reported"
            ? { countsFloor: gateValue.countsFloor.value }
            : {}),
          ...(gateValue.declinedCalls.kind === "reported"
            ? { declinedCalls: gateValue.declinedCalls.value }
            : {}),
          ...(gateValue.at.kind === "reported" ? { at: gateValue.at.value } : {}),
          ...(obligation ? { obligation: true } : {}),
        }),
    ...(parsed.stale.kind === "reported" ? { stale: parsed.stale.value } : {}),
    ...(parsed.staleByKind.kind === "reported" ? { staleByKind: parsed.staleByKind.value } : {}),
    ...(parsed.acked.kind === "reported" ? { acked: parsed.acked.value } : {}),
    ...(parsed.scope.kind === "reported" ? { scope: parsed.scope.value } : {}),
    ...(parsed.scopedOut.kind === "reported" ? { scopedOut: parsed.scopedOut.value } : {}),
    ...(parsed.scopedOutGating.kind === "reported"
      ? { scopedOutGating: parsed.scopedOutGating.value }
      : {}),
    coversSession,
    paths,
    commands,
    summary,
  };
};

const executeCheckSpawns = Effect.fn("spectre.search.ripwire.executeCheck")(function* (
  ctx: Plugin.Context,
  binary: string,
  root: string,
  sessionID: Tool.Context["sessionID"],
  targetPaths: Array<string>,
  measuredPaths: ReadonlyArray<string>,
  edited: ReadonlySet<string>,
  rangeDirty: boolean,
  scopeText: string | undefined,
  range?: string,
) {
  const { deltaArgs, gateArgs, commands } = buildCheckCommands(
    ctx,
    binary,
    root,
    sessionID,
    targetPaths,
    scopeText,
    range,
  );
  const [delta, gate] = yield* Effect.all(
    [
      spawnRipwire(deltaArgs, root, 20_000),
      gateArgs === undefined ? Effect.succeed(undefined) : spawnRipwire(gateArgs, root, 20_000),
    ],
    { concurrency: "unbounded" },
  );
  const fail = (status: CheckOutput["status"], why: string) => ({
    ok: false as const,
    output: emptyCheck(status, why, targetPaths, commands),
  });
  if (delta.ok && delta.code === 5)
    return fail(
      "partial",
      `${failureMessage("ripwire --quality-delta", delta)} The changed files did not fit the memory limit or could not stand in for the trees, so no kind was measured.`,
    );
  if (!delta.ok || ![0, 2, 6].includes(delta.code))
    return fail("refused", failureMessage("ripwire --quality-delta", delta));
  const deltaParse = parseDelta(delta.stdout, delta.code);
  if (deltaParse.kind !== "parsed")
    return fail("partial", "ripwire --quality-delta answer could not be parsed.");
  let parsedGate: ReturnType<typeof parseTestGate> | undefined;
  if (gate !== undefined) {
    if (!gate.ok || (gate.code !== 0 && gate.code !== 4))
      return fail("partial", failureMessage("ripwire --test-gate", gate));
    parsedGate = parseTestGate(gate.stdout);
    if (parsedGate.kind !== "parsed")
      return fail("partial", failureMessage("ripwire --test-gate", gate));
  }
  yield* Effect.all(
    [
      recordLegendSeen(ctx, binary, sessionID, delta.stdout),
      ...(gate === undefined ? [] : [recordLegendSeen(ctx, binary, sessionID, gate.stdout)]),
    ],
    { concurrency: "unbounded", discard: true },
  );
  const output = buildCheckOutput({
    delta,
    parsed: deltaParse.delta,
    gate,
    parsedGate,
    root,
    edited,
    scopeText,
    paths: targetPaths,
    measuredPaths,
    rangeDirty,
    commands,
  });
  return { ok: true as const, output };
});

const coversEditedPaths = (
  root: string,
  targetPaths: ReadonlyArray<string>,
  editedCode: ReadonlySet<string>,
): boolean => {
  const direct = new Set(targetPaths);
  const resolved = new Set(targetPaths.map((candidate) => scope(root, candidate) ?? candidate));
  return [...editedCode].every(
    (edited) => direct.has(edited) || resolved.has(scope(root, edited) ?? edited),
  );
};

const recordCompletedCheck = (
  ctx: Plugin.Context,
  sessionID: Tool.Context["sessionID"],
  checkID: string,
  coverage: { readonly coversSession: boolean; readonly testGate: boolean },
) =>
  Effect.gen(function* () {
    const prev = memoryOf(ctx, sessionID);
    const code = codeMutationOf(prev);
    const recorded = yield* recordCheckOnce(
      ctx.storage,
      ctx.location.project.id,
      sessionID,
      {
        delta: code,
        ...(coverage.testGate ? { testGate: code } : {}),
        coversSession: coverage.coversSession,
      },
      checkID,
      cueFor(ctx, sessionID),
    );
    if (!recorded) return;
    remember(ctx, sessionID, {
      ...prev,
      touched: prev.touched + 1,
      measured: {
        ...prev.measured,
        delta: code,
        ...(coverage.testGate ? { testGate: code } : {}),
        coversSession: coverage.coversSession,
      },
    });
  });

const absentSummary = (health: Exclude<Health, { readonly kind: "ready" }>): string =>
  health.kind === "stale"
    ? `${health.binary} is version ${health.version}, older than 0.7.2. Run ripwire --doctor.`
    : `${health.why}. Install it:\n${INSTALL}`;

const viewRefusal = (action: "review" | "map", plan: Extract<ViewPlan, { readonly ok: false }>) => {
  const common = {
    ...(plan.verb === undefined ? {} : { verb: plan.verb }),
    status: "refused" as const,
    bytes: 0,
    answer: "",
    commands: [],
    summary: plan.message,
  };
  const output =
    action === "review"
      ? { action: "review" as const, ...common }
      : { action: "map" as const, ...common };
  return { output, content: output.summary };
};

const viewVerbOf = (plan: Extract<ViewPlan, { readonly ok: true }>): ViewVerb | undefined =>
  isViewVerb(plan.verb) ? plan.verb : undefined;

const runView = (
  ctx: Plugin.Context,
  input: typeof RipwireInput.Type,
  context: Tool.Context,
  action: "review" | "map",
) =>
  Effect.gen(function* () {
    const plan = viewPlanOf({ ...input, action });
    if (!plan.ok) return viewRefusal(action, plan);
    const root = yield* rootOf(ctx, context.sessionID);
    yield* ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      action: "read",
      resources: [root],
      source: { type: "tool", messageID: context.messageID, id: context.id },
    });
    const svc = yield* Search;
    const health = yield* svc.probe();
    const verb = viewVerbOf(plan);
    if (verb === undefined) {
      const usage = action === "review" ? REVIEW_USAGE : MAP_USAGE;
      return viewRefusal(action, { ok: false, action, message: usage });
    }
    if (health.kind !== "ready") {
      const output = viewOutcomeOf({
        action,
        verb,
        outcome: { ok: false, code: -1, stdout: "", stderr: "", timedOut: false },
        command: "",
        absent: absentSummary(health),
      });
      return { output, content: output.summary };
    }
    const argv = [health.binary, root, ...plan.flags];
    const seen = legendSeenFile(ctx, context.sessionID);
    const fullArgv = seen === undefined ? argv : [...argv, `--legend-seen=${seen}`];
    const command = fullArgv.join(" ");
    const outcome = yield* spawnRipwire(fullArgv, root, 20_000);
    if (outcome.ok && outcome.code === 0 && outcome.stdout.trim() !== "") {
      yield* recordLegendSeen(ctx, health.binary, context.sessionID, outcome.stdout);
    }
    const output = viewOutcomeOf({ action, verb, outcome, command });
    return {
      output,
      content: output.answer === "" ? output.summary : `${output.summary}\n\n${output.answer}`,
    };
  });

const runReview = (ctx: Plugin.Context, input: typeof RipwireInput.Type, context: Tool.Context) =>
  runView(ctx, input, context, "review");

const runMap = (ctx: Plugin.Context, input: typeof RipwireInput.Type, context: Tool.Context) =>
  runView(ctx, input, context, "map");

const recordCompletedPack = (
  ctx: Plugin.Context,
  sessionID: Tool.Context["sessionID"],
  checkID: string,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const prev = memoryOf(ctx, sessionID);
    yield* recordPackOnce(
      ctx.storage,
      ctx.location.project.id,
      sessionID,
      checkID,
      cueFor(ctx, sessionID),
    );
    remember(ctx, sessionID, {
      ...prev,
      touched: prev.touched + 1,
      packed: Math.max(prev.packed, 1),
    });
  });

const packParts = (pack: Pack): Array<string> => {
  const parts = [`partitions=${pack.partitions}`, `requested=${pack.requested}`];
  if (pack.overlapMax !== undefined) parts.push(`overlap_max=${pack.overlapMax}`);
  if (pack.overlapMean !== undefined) parts.push(`overlap_mean=${pack.overlapMean}`);
  if (pack.sharedSymbols !== undefined) parts.push(`shared_symbols=${pack.sharedSymbols}`);
  if (pack.unionSymbols !== undefined) parts.push(`union_symbols=${pack.unionSymbols}`);
  if (pack.coreSymbols !== undefined) parts.push(`core_symbols=${pack.coreSymbols}`);
  if (pack.modules !== undefined) parts.push(`modules=${pack.modules}`);
  if (pack.totalBytes !== undefined) parts.push(`total_bytes=${pack.totalBytes}`);
  return parts;
};

const packOutput = (
  status: PackOutput["status"],
  parts: ReadonlyArray<string>,
  command: string | undefined,
  requested: number,
  answer: string,
  pack?: Pack,
): PackOutput => {
  const bytes = answer === "" ? 0 : new TextEncoder().encode(answer).byteLength;
  const summaryParts = [...parts, ...(bytes === 0 ? [] : [`bytes=${bytes}`])];
  return {
    action: "pack",
    status,
    partitions: pack?.partitions ?? 0,
    requested: pack?.requested ?? requested,
    ...(pack?.overlapMax === undefined ? {} : { overlapMax: pack.overlapMax }),
    ...(pack?.overlapMean === undefined ? {} : { overlapMean: pack.overlapMean }),
    ...(pack?.sharedSymbols === undefined ? {} : { sharedSymbols: pack.sharedSymbols }),
    ...(pack?.unionSymbols === undefined ? {} : { unionSymbols: pack.unionSymbols }),
    ...(pack?.coreSymbols === undefined ? {} : { coreSymbols: pack.coreSymbols }),
    ...(pack?.modules === undefined ? {} : { modules: pack.modules }),
    ...(pack?.totalBytes === undefined ? {} : { totalBytes: pack.totalBytes }),
    bytes,
    answer,
    commands: command === undefined ? [] : [command],
    summary: `ripwire pack (${status}): ${summaryParts.join(" ")}`,
  };
};

const validPartition = (value: number | undefined): value is number =>
  value !== undefined && Number.isInteger(value) && value >= 2 && value <= 16;

const runPack = (
  ctx: Plugin.Context,
  input: typeof RipwireInput.Type,
  context: Tool.Context,
  checkID: string,
) =>
  Effect.gen(function* () {
    const task = input.task?.trim() ?? "";
    if (task === "" || !validPartition(input.partition)) {
      const output = packOutput("refused", [PACK_USAGE], undefined, 0, "");
      return { output, content: output.summary };
    }
    const partition = input.partition;
    const root = yield* rootOf(ctx, context.sessionID);
    yield* ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      action: "read",
      resources: [root],
      source: { type: "tool", messageID: context.messageID, id: context.id },
    });
    const svc = yield* Search;
    const health = yield* svc.probe();
    if (health.kind !== "ready") {
      const output = packOutput("absent", [absentSummary(health)], undefined, partition, "");
      return { output, content: output.summary };
    }
    const argv = [health.binary, root, `--pack-task=${task}`, `--partition=${partition}`];
    const command = argv.join(" ");
    const outcome = yield* spawnRipwire(argv, root, 20_000);
    if (!outcome.ok) {
      const status: PackOutput["status"] = outcome.timedOut ? "partial" : "refused";
      const output = packOutput(
        status,
        [failureMessage("ripwire --pack-task", outcome)],
        command,
        partition,
        "",
      );
      return { output, content: output.summary };
    }
    if (outcome.code !== 0) {
      const output = packOutput(
        "refused",
        [failureMessage("ripwire --pack-task", outcome)],
        command,
        partition,
        "",
      );
      return { output, content: output.summary };
    }
    const parsed = parsePack(outcome.stdout);
    if (parsed.kind !== "parsed") {
      const output = packOutput(
        "partial",
        ["ripwire --pack-task returned no parsable <ctx-partitions> packet."],
        command,
        partition,
        "",
      );
      return { output, content: output.summary };
    }
    const pack = parsed.pack;
    if (pack.partitions !== pack.requested || pack.partitions < 1) {
      const output = packOutput(
        "partial",
        [`partitions=${pack.partitions} requested=${pack.requested} do not match`],
        command,
        partition,
        "",
        pack,
      );
      return { output, content: output.summary };
    }
    const answer = outcome.stdout;
    const output = packOutput("packed", packParts(pack), command, partition, answer, pack);
    yield* recordCompletedPack(ctx, context.sessionID, checkID);
    return { output, content: `${output.summary}\n\n${answer}` };
  });

type RangeOutcome =
  | { readonly kind: "ready"; readonly paths: Array<string> }
  | { readonly kind: "stop"; readonly output: CheckOutput };

const rangeOutcomeOf = (
  root: string,
  range: string,
  gitCommand: string,
  outcome: SpawnOutcome,
): RangeOutcome => {
  if (!outcome.ok || outcome.code !== 0) {
    return {
      kind: "stop",
      output: emptyCheck(
        "refused",
        failureMessage("git diff --name-only --relative", outcome),
        [],
        [gitCommand],
      ),
    };
  }
  const diffPaths = parseDiffCodePaths(outcome.stdout, root);
  if (diffPaths.length > RANGE_CODE_CAP) {
    return {
      kind: "stop",
      output: emptyCheck(
        "partial",
        `Range ${range} changed ${diffPaths.length} code files, over the ${RANGE_CODE_CAP}-file cap; pass explicit paths instead.`,
        [],
        [gitCommand],
      ),
    };
  }
  return { kind: "ready", paths: diffPaths };
};

const runCheck = (
  ctx: Plugin.Context,
  input: typeof RipwireInput.Type,
  context: Tool.Context,
  checkID: string,
) =>
  Effect.gen(function* () {
    const root = yield* rootOf(ctx, context.sessionID);
    yield* ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      action: "read",
      resources: [root],
      source: { type: "tool", messageID: context.messageID, id: context.id },
    });
    const memory = memoryOf(ctx, context.sessionID);
    const finish = (output: CheckOutput) => {
      const final = {
        ...output,
        summary: appendGateEdited(root, memory.edited, output.summary),
      };
      return { output: final, content: final.summary };
    };

    if (input.range !== undefined && !validRange(input.range)) {
      return finish(
        emptyCheck(
          "refused",
          `Invalid range "${input.range}": pass a revision or two-dot range such as main..HEAD.`,
        ),
      );
    }

    const svc = yield* Search;
    const health = yield* svc.probe();
    if (health.kind !== "ready") {
      return finish(emptyCheck("absent", absentSummary(health)));
    }

    let rangePaths: Array<string> | undefined;
    if (input.range !== undefined) {
      const gitCommand = `git diff --name-only --relative ${input.range}`;
      const outcome = yield* spawnRipwire(
        ["git", "diff", "--name-only", "--relative", input.range],
        root,
        20_000,
      );
      const rangeResult = rangeOutcomeOf(root, input.range, gitCommand, outcome);
      if (rangeResult.kind === "stop") return finish(rangeResult.output);
      rangePaths = rangeResult.paths;
    }
    const normalized = normalizeEditedCode(root, memory.editedCode);
    if (normalized.kind === "refused") {
      return finish(
        emptyCheck("refused", `${normalized.path} is outside ${root}, so no code index was read.`),
      );
    }
    const editedCode = normalized.paths;

    const selected = yield* resolveTargetPaths(
      root,
      input.paths,
      editedCode,
      input.range !== undefined,
    );
    if (selected.kind === "refused") return finish(emptyCheck("refused", selected.summary));
    if (selected.kind === "empty" && input.range === undefined) {
      return finish(emptyCheck("nothing-edited", "No code files were edited in this session."));
    }

    let rangeDirty = false;
    if (input.range !== undefined && editedCode.size > 0) {
      rangeDirty = editedPathsDirty(yield* gitWorkingTreeCodePaths(root), editedCode);
    }

    const selectedPaths = selected.kind === "ready" ? selected.paths : [];
    const { targetPaths, measuredPaths, scopeText } = checkPathsOf(rangePaths, selectedPaths);
    const run = yield* executeCheckSpawns(
      ctx,
      health.binary,
      root,
      context.sessionID,
      targetPaths,
      measuredPaths,
      editedCode,
      rangeDirty,
      scopeText,
      input.range,
    );
    if (run.ok && run.output.status !== "partial") {
      yield* recordCompletedCheck(ctx, context.sessionID, checkID, {
        coversSession: run.output.coversSession === true,
        testGate: targetPaths.length > 0,
      });
    }
    return finish(run.output);
  });

const RipwirePayload = Schema.Struct({
  input: RipwireInput,
  checkID: Schema.String,
});

type RipwireResult = {
  readonly output: typeof RipwireOutput.Type;
  readonly content: string;
};

const runRipwire = (
  ctx: Plugin.Context,
  payload: typeof RipwirePayload.Type,
  context: Tool.Context,
): Effect.Effect<RipwireResult, Tool.Error, Search | Process> => {
  switch (payload.input.action ?? "check") {
    case "pack":
      return runPack(ctx, payload.input, context, payload.checkID);
    case "report":
      return runReport(ctx);
    case "review":
      return runReview(ctx, payload.input, context);
    case "map":
      return runMap(ctx, payload.input, context);
    default:
      return runCheck(ctx, payload.input, context, payload.checkID);
  }
};

export const ripwire = (
  ctx: Plugin.Context,
  searchContext?: Context.Context<Search | Process>,
): Tool.Info<typeof RipwireInput, typeof RipwireOutput> =>
  durableTool(
    {
      name: "ripwire",
      description: CONTRACT.ripwire,
      input: RipwireInput,
      output: RipwireOutput,
      options: { namespace: "spectre", codemode: true },
    },
    {
      codec: jsonCodec(RipwirePayload),
      make: (input: typeof RipwireInput.Type) => ({ input, checkID: crypto.randomUUID() }),
      work: (payload: typeof RipwirePayload.Type, context: Tool.Context) =>
        provideSearch(ctx, searchContext, runRipwire(ctx, payload, context)),
    },
  );
