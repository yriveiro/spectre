import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Duration, Effect, Schema } from "effect";
import { durableTool, jsonCodec } from "#tools/jobs";
import { Process } from "#tools/process";
import { CONTRACT, INSTALL } from "./contract";
import { legendSeenFile, recordLegendSeen } from "./legend";
import { recordCheckOnce, recordsOf, type UsageRecord } from "./measure";
import { codeMutationOf, type Health } from "./policy";
import { rootOf } from "./root";
import { scope } from "./run";
import { provideSearch, Search } from "./service";
import { codePath } from "./signals";
import { memoryOf, remember } from "./state";

export const RipwireInput = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["check", "report"])).annotate({
    description:
      "Defaults to `check` (run --quality-delta and --affected on edited code). `report` audits session usage records.",
  }),
  paths: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "Optional project-relative code paths to check instead of session memory.",
  }),
  range: Schema.optionalKey(Schema.String).annotate({
    description:
      "Optional git revision or two-dot range (such as `main..HEAD`) for `--quality-delta=<range>`.",
  }),
});

const Finding = Schema.Struct({
  session: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  count: Schema.Number,
  missing: Schema.String,
});

const CheckResult = Schema.Struct({
  action: Schema.Literals(["check"]),
  status: Schema.Literals(["ok", "gating", "partial", "nothing-edited", "absent", "refused"]),
  sha: Schema.String,
  verdict: Schema.optionalKey(Schema.Literals(["block", "warn", "pass"])),
  gating: Schema.Number,
  regressions: Schema.Number,
  newSymbols: Schema.Number,
  newSymbolRows: Schema.Array(Schema.String),
  testsToRun: Schema.Array(Schema.String),
  paths: Schema.Array(Schema.String),
  commands: Schema.Array(Schema.String),
  summary: Schema.String,
});

const ReportResult = Schema.Struct({
  action: Schema.Literals(["report"]),
  status: Schema.Literals(["reported"]),
  project: Schema.String,
  sessions: Schema.Number,
  findings: Schema.Array(Finding),
  summary: Schema.String,
});

export const RipwireOutput = Schema.Union([CheckResult, ReportResult]);

type Finding = typeof Finding.Type;
type CheckOutput = typeof CheckResult.Type;

const DELTA = "ripwire . --quality-delta";
const LOOKUP = "ripwire . --for=<task>";
const FANOUT = "ripwire . --pack-task=<task> --partition=<n>";

const deltaFresh = (record: UsageRecord): boolean =>
  record.measured.delta !== undefined && record.measured.delta >= record.edits;

const named = (record: UsageRecord, count: number, missing: string): Finding => ({
  session: record.session,
  ...(record.parent === undefined ? {} : { parent: record.parent }),
  count,
  missing,
});

const findingsOf = (records: ReadonlyArray<UsageRecord>): Array<Finding> =>
  records.flatMap((record) => [
    ...(record.edits > 0 && !deltaFresh(record) ? [named(record, record.edits, DELTA)] : []),
    ...(record.reads > 0 && record.lookups === 0 ? [named(record, record.reads, LOOKUP)] : []),
    ...(record.subagents >= 2 && record.packed === 0
      ? [named(record, record.subagents, FANOUT)]
      : []),
  ]);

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
    const summary = describeReport(project, records, findings);
    return {
      output: {
        action: "report" as const,
        status: "reported" as const,
        project,
        sessions: records.length,
        findings,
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
    process.run({ command: binary, args: rest, cwd }).pipe(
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

const parseDelta = (xml: string, code: number) => {
  const header = /<quality-delta\b([^>]*)>/.exec(xml)?.[1] ?? "";
  const attr = (name: string): string | undefined =>
    new RegExp(`\\b${name}="([^"]*)"`).exec(header)?.[1];
  const newSymbolRows = [
    ...xml.matchAll(/<r\b[^>]*\borigin="new-symbol"[^>]*?(?:\/>|>[\s\S]*?<\/r>)/g),
  ].map((match) => match[0].trim());
  const gatingRaw = attr("gating");
  const gating = gatingRaw !== undefined ? Number(gatingRaw) : code === 2 ? 1 : 0;
  const regressions = Number(attr("regressions") ?? "0");
  const newSymbolsRaw = attr("new-symbol") ?? attr("new_symbol");
  const newSymbols = newSymbolsRaw !== undefined ? Number(newSymbolsRaw) : newSymbolRows.length;
  const sha = attr("at") ?? attr("target_ref") ?? "";
  const baseline = attr("baseline");
  const stale = Number(attr("stale") ?? "0");
  const kindsSkipped = attr("kinds_skipped");
  const kindsNext = attr("kinds_next");
  const alsoSkipped = attr("also_skipped");
  const ingestScope = attr("ingest_scope");
  const memoryNeed = attr("memory_need");
  const churn = attr("churn");
  const content = xml.replace(/<!--[\s\S]*?-->/g, "");
  const verdictRaw = /<verdict\b[^>]*\bv="([^"]*)"/.exec(content)?.[1];
  const verdict: CheckOutput["verdict"] =
    verdictRaw === "block" || verdictRaw === "warn" || verdictRaw === "pass"
      ? verdictRaw
      : undefined;
  return {
    sha,
    verdict,
    gating,
    regressions,
    newSymbols,
    newSymbolRows,
    baseline,
    stale,
    kindsSkipped,
    kindsNext,
    alsoSkipped,
    ingestScope,
    memoryNeed,
    churn,
  };
};

// ripwire folds a run of paths with equal attributes into one <g pf=> row.
// PRE{A,B}SUF expands to PREASUF,PREBSUF, and braces nest.
const matchingBrace = (pattern: string, open: number): number => {
  let depth = 0;
  for (let index = open; index < pattern.length; index += 1) {
    if (pattern[index] === "{") depth += 1;
    else if (pattern[index] === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
};

const topLevelParts = (body: string): Array<string> => {
  const parts: Array<string> = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index <= body.length; index += 1) {
    const char = body[index];
    if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    if ((char === "," || index === body.length) && depth === 0) {
      parts.push(body.slice(start, index));
      start = index + 1;
    }
  }
  return parts;
};

const expandFoldedPaths = (pattern: string): Array<string> => {
  const open = pattern.indexOf("{");
  if (open === -1) return [pattern];
  const close = matchingBrace(pattern, open);
  if (close === -1) return [pattern];
  const head = pattern.slice(0, open);
  const body = pattern.slice(open + 1, close);
  const tail = pattern.slice(close + 1);
  return topLevelParts(body).flatMap((part) => expandFoldedPaths(`${head}${part}${tail}`));
};

const attrIn = (tag: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];

const XML_ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&quot;": '"',
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
};

const decodeXml = (value: string): string =>
  value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
    if (decimal !== undefined) return String.fromCodePoint(Number(decimal));
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
    return XML_ENTITIES[`&${name};`] ?? entity;
  });

const parseAffected = (xml: string): Array<string> => {
  const found = new Set<string>();
  const content = xml.replace(/<!--[\s\S]*?-->/g, "");
  for (const match of content.matchAll(/<(test|t|g)(?=\s|>)[^>]*>/g)) {
    const kind = match[1];
    const tag = match[0];
    const folded = attrIn(tag, "pf");
    const raw = folded ?? attrIn(tag, "p");
    if (raw === undefined || raw === "") continue;
    const paths =
      folded !== undefined
        ? topLevelParts(raw).flatMap(expandFoldedPaths)
        : kind === "g"
          ? raw.split(",")
          : [raw];
    for (const part of paths) {
      const path = decodeXml(part).trim();
      if (path !== "") found.add(path);
    }
  }
  return [...found].sort();
};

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
  testsToRun: [],
  paths,
  commands,
  summary,
});

const failureMessage = (label: string, outcome: SpawnOutcome): string => {
  if (outcome.timedOut) return `${label} did not answer within 20000ms.`;
  const detail = outcome.stderr.trim();
  return detail === "" ? `${label} exited ${outcome.code}.` : detail;
};

type SelectedPaths =
  | { readonly kind: "refused"; readonly summary: string }
  | { readonly kind: "empty" }
  | { readonly kind: "ready"; readonly paths: Array<string> };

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

const parsePorcelainCodePaths = (stdout: string, root: string): Array<string> => {
  const found = new Set<string>();
  for (const line of stdout.split("\n")) {
    const path = parsePorcelainLine(line);
    if (path !== undefined && codePath(path) && scope(root, path) !== undefined) {
      found.add(path);
    }
  }
  return [...found].sort();
};

const gitWorkingTreeCodePaths = Effect.fn("spectre.search.ripwire.gitPaths")(function* (
  root: string,
) {
  const outcome = yield* spawnRipwire(["git", "status", "--porcelain", "-uall"], root, 20_000);
  if (!outcome.ok || outcome.code !== 0) return [];
  return parsePorcelainCodePaths(outcome.stdout, root);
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
    const paths = [...new Set(inputPaths.filter((candidate) => codePath(candidate)))].sort();
    return paths.length === 0 ? { kind: "empty" } : { kind: "ready", paths };
  }
  const paths = [...editedCode].sort();
  return paths.length === 0 ? { kind: "empty" } : { kind: "ready", paths };
};

const resolveTargetPaths = (
  root: string,
  inputPaths: ReadonlyArray<string> | undefined,
  editedCode: ReadonlySet<string>,
): Effect.Effect<SelectedPaths, never, Process> =>
  Effect.gen(function* () {
    const selected = selectTargetPaths(root, inputPaths, editedCode);
    if (selected.kind !== "empty" || inputPaths !== undefined) return selected;
    const gitPaths = yield* gitWorkingTreeCodePaths(root);
    return gitPaths.length === 0 ? { kind: "empty" } : { kind: "ready", paths: gitPaths };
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

const formatCheckExtras = (parsed: ReturnType<typeof parseDelta>): string => {
  const parts: Array<string> = [];
  if (parsed.baseline) parts.push(`baseline=${parsed.baseline}`);
  if (parsed.stale > 0) parts.push(`stale-acks=${parsed.stale}`);
  if (parsed.kindsSkipped) parts.push(`kinds_skipped=${parsed.kindsSkipped}`);
  if (parsed.alsoSkipped) parts.push(`also_skipped=${parsed.alsoSkipped}`);
  if (parsed.ingestScope) parts.push(`ingest_scope=${parsed.ingestScope}`);
  if (parsed.memoryNeed) parts.push(`memory_need=${parsed.memoryNeed}`);
  if (parsed.churn) parts.push(`churn=${parsed.churn}`);
  if (parsed.kindsNext) parts.push(`next=${parsed.kindsNext}`);
  return parts.length === 0 ? "" : ` (${parts.join(", ")})`;
};

const buildCheckOutput = (
  delta: SpawnOutcome,
  affectedXml: string,
  paths: Array<string>,
  commands: Array<string>,
): CheckOutput => {
  const parsed = parseDelta(delta.stdout, delta.code);
  const testsToRun = parseAffected(affectedXml);
  const status = checkStatus(delta.code, parsed.gating);
  const at = parsed.sha === "" ? "" : ` at=${parsed.sha}`;
  const verdict = parsed.verdict === undefined ? "" : `, verdict=${parsed.verdict}`;
  const tests = testsToRun.length === 0 ? "none" : testsToRun.join(", ");
  const extraText = formatCheckExtras(parsed);
  const summary = `ripwire check (${status}${at}${verdict}): gating=${parsed.gating} regressions=${parsed.regressions} new-symbol=${parsed.newSymbols}${extraText}; tests to run: ${tests}`;
  return {
    action: "check",
    status,
    sha: parsed.sha,
    ...(parsed.verdict === undefined ? {} : { verdict: parsed.verdict }),
    gating: parsed.gating,
    regressions: parsed.regressions,
    newSymbols: parsed.newSymbols,
    newSymbolRows: parsed.newSymbolRows,
    testsToRun,
    paths,
    commands,
    summary,
  };
};

const buildCheckCommands = (
  ctx: Plugin.Context,
  binary: string,
  root: string,
  sessionID: string,
  targetPaths: Array<string>,
  range?: string,
) => {
  const seen = legendSeenFile(ctx, sessionID);
  const seenArg = seen === undefined ? [] : [`--legend-seen=${seen}`];
  const deltaFlag = range === undefined ? "--quality-delta" : `--quality-delta=${range}`;
  const deltaArgs = [binary, root, deltaFlag, ...seenArg];
  const affectedArgs =
    targetPaths.length === 0
      ? undefined
      : [binary, root, `--affected=${targetPaths.join(",")}`, ...seenArg];
  const commands = [
    deltaArgs.join(" "),
    ...(affectedArgs === undefined ? [] : [affectedArgs.join(" ")]),
  ];
  return { deltaArgs, affectedArgs, commands };
};

const executeCheckSpawns = Effect.fn("spectre.search.ripwire.executeCheck")(function* (
  ctx: Plugin.Context,
  binary: string,
  root: string,
  sessionID: string,
  targetPaths: Array<string>,
  range?: string,
) {
  const { deltaArgs, affectedArgs, commands } = buildCheckCommands(
    ctx,
    binary,
    root,
    sessionID,
    targetPaths,
    range,
  );
  const [delta, affected] = yield* Effect.all(
    [
      spawnRipwire(deltaArgs, root, 20_000),
      affectedArgs === undefined
        ? Effect.succeed(undefined)
        : spawnRipwire(affectedArgs, root, 20_000),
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
  if (affected !== undefined && (!affected.ok || affected.code !== 0))
    return fail("refused", failureMessage("ripwire --affected", affected));
  yield* Effect.all(
    [
      recordLegendSeen(ctx, binary, sessionID, delta.stdout),
      ...(affected === undefined
        ? []
        : [recordLegendSeen(ctx, binary, sessionID, affected.stdout)]),
    ],
    { concurrency: "unbounded", discard: true },
  );
  return {
    ok: true,
    output: buildCheckOutput(delta, affected?.stdout ?? "", targetPaths, commands),
  };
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
  root: string,
  targetPaths: ReadonlyArray<string>,
  checkID: string,
) =>
  Effect.gen(function* () {
    const prev = memoryOf(ctx, sessionID);
    const full = coversEditedPaths(root, targetPaths, prev.editedCode);
    const code = codeMutationOf(prev);
    const recorded = yield* recordCheckOnce(
      ctx.storage,
      ctx.location.project.id,
      sessionID,
      full,
      checkID,
    );
    if (!recorded) return;
    remember(ctx, sessionID, {
      ...prev,
      touched: prev.touched + 1,
      measured: {
        ...prev.measured,
        delta: code,
        ...(full ? { affected: code } : {}),
      },
    });
  });

const absentSummary = (health: Exclude<Health, { readonly kind: "ready" }>): string =>
  health.kind === "stale"
    ? `${health.binary} is version ${health.version}, older than 0.7.2. Run ripwire --doctor.`
    : `${health.why}. Install it:\n${INSTALL}`;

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

    if (input.range !== undefined && !validRange(input.range)) {
      const output = emptyCheck(
        "refused",
        `Invalid range "${input.range}": pass a revision or two-dot range such as main..HEAD.`,
      );
      return { output, content: output.summary };
    }

    const svc = yield* Search;
    const health = yield* svc.probe();
    if (health.kind !== "ready") {
      const output = emptyCheck("absent", absentSummary(health));
      return { output, content: output.summary };
    }

    const selected = yield* resolveTargetPaths(
      root,
      input.paths,
      memoryOf(ctx, context.sessionID).editedCode,
    );
    if (selected.kind === "refused") {
      const output = emptyCheck("refused", selected.summary);
      return { output, content: output.summary };
    }
    if (selected.kind === "empty" && input.range === undefined) {
      const output = emptyCheck("nothing-edited", "No code files were edited in this session.");
      return { output, content: output.summary };
    }

    const targetPaths = selected.kind === "ready" ? selected.paths : [];
    const run = yield* executeCheckSpawns(
      ctx,
      health.binary,
      root,
      context.sessionID,
      targetPaths,
      input.range,
    );
    if (run.ok && run.output.status !== "partial") {
      yield* recordCompletedCheck(ctx, context.sessionID, root, targetPaths, checkID);
    }
    return { output: run.output, content: run.output.summary };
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
): Effect.Effect<RipwireResult, Tool.Error, Search | Process> =>
  (payload.input.action ?? "check") === "report"
    ? runReport(ctx)
    : runCheck(ctx, payload.input, context, payload.checkID);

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
