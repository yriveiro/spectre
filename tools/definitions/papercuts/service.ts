import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Cause, Context, Effect, Layer, Schema } from "effect";
import { assertPermission } from "#tools/guard";
import { degradeOr, provideWith } from "#tools/result";
import {
  compareGroupOrder,
  type FoldedGroup,
  GroupStatusSchema,
  type OccurrenceRecord,
  type StateEventRecord,
  TargetKindSchema,
} from "./fold";
import {
  canonicalizeTarget,
  computeGroupId,
  isValidGroupId,
  rankByBm25,
  targetBody,
} from "./normalize";
import {
  FIELD_LIMITS,
  fenceUntrusted,
  redactOptional,
  redactText,
  sanitizeDisplay,
  sanitizeDisplayOptional,
  sanitizeRepoName,
} from "./redact";
import {
  type LoadedStore,
  loadStore,
  logOccurrenceWriteCap,
  logStateWriteCap,
  MAX_OCCURRENCES_PER_CYCLE,
  type PapercutRollup,
  type PapercutsRollupOptions,
  type PapercutsStoreOptions,
  persistEvent,
  pruneExpiredResolvedForRecovery,
  pruneExpiredResolvedGroups,
  writeLock,
} from "./store";

const DAY_MS = 24 * 60 * 60 * 1_000;
const CANONICAL_TARGET_LIMIT = FIELD_LIMITS.target + 16;
const QueryStatusSchema = Schema.Literals(["open", "resolved", "all"]);
const ProjectScopeSchema = Schema.Literals(["all", "current"]);

const LogInput = Schema.Struct({
  action: Schema.Literals(["log"]).annotate({
    description:
      "File a structured Spectre friction report mid-session. Deduplicates deterministically and returns any known workaround.",
  }),
  targetKind: TargetKindSchema.annotate({
    description: "Kind of Spectre surface that misbehaved: tool, skill, flag, doc, agent, or hook.",
  }),
  target: Schema.String.annotate({
    description:
      "Exact Spectre surface name (for example `tools.spectre.worktrees`, `playbook-bug-fix`, `--edit-check`, `docs/features/tools-system.md`).",
  }),
  tried: Schema.String.annotate({
    description: "Concrete command, tool call, flag, or skill step attempted.",
  }),
  expected: Schema.String.annotate({
    description: "Behavior promised by the skill, schema, doc, or contract.",
  }),
  actual: Schema.String.annotate({
    description: "Observed failure, wrong output, or contradiction.",
  }),
  suggestedFix: Schema.optionalKey(Schema.String).annotate({
    description: "Optional concrete change in Spectre that eliminates this friction.",
  }),
  workaround: Schema.optionalKey(Schema.String).annotate({
    description: "Optional verified workaround that unblocked this session.",
  }),
  context: Schema.optionalKey(Schema.String).annotate({
    description:
      "Optional repro details. Project, repo name, session, agent, and OpenCode version are captured automatically.",
  }),
  groupId: Schema.optionalKey(Schema.String).annotate({
    description:
      "Optional existing `pc_...` group ID from query to attach a +1 occurrence directly. Must share the same canonical target.",
  }),
});

const ResolveInput = Schema.Struct({
  action: Schema.Literals(["resolve"]).annotate({
    description:
      "Mark a grouped papercut resolved after fixing Spectre, or reopen an existing group with status=open.",
  }),
  groupId: Schema.String.annotate({
    description: "Group ID (`pc_...`) returned by query or log.",
  }),
  resolution: Schema.String.annotate({
    description:
      "Required explanation: commit SHA, PR number, fixed file/symbol, or reason for status change.",
  }),
  status: Schema.optionalKey(GroupStatusSchema).annotate({
    description: "Target status (`resolved` or `open`). Defaults to `resolved`.",
  }),
  workaround: Schema.optionalKey(Schema.String).annotate({
    description: "Optional fallback workaround for installs that have not updated yet.",
  }),
  fixedInVersion: Schema.optionalKey(Schema.String).annotate({
    description: "Optional commit SHA, plugin version, or OpenCode version containing the fix.",
  }),
});

const QueryInput = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["query"])).annotate({
    description:
      "Search known Spectre papercuts and workarounds across repositories, or inspect one groupId in detail. Default action.",
  }),
  query: Schema.optionalKey(Schema.String).annotate({
    description: "Error phrase, symptom, flag, or surface words to rank by BM25.",
  }),
  target: Schema.optionalKey(Schema.String).annotate({
    description: "Filter to one Spectre surface (exact or prefix match after canonicalization).",
  }),
  targetKind: Schema.optionalKey(TargetKindSchema).annotate({
    description: "Filter by surface kind: tool, skill, flag, doc, agent, or hook.",
  }),
  groupId: Schema.optionalKey(Schema.String).annotate({
    description: "Fetch one exact group with its occurrence samples.",
  }),
  status: Schema.optionalKey(QueryStatusSchema).annotate({
    description:
      "Filter by lifecycle status (`open`, `resolved`, `all`). Default `open` (ignored when `groupId` is set).",
  }),
  project: Schema.optionalKey(ProjectScopeSchema).annotate({
    description: "Scope to `all` repositories (default) or `current` project only.",
  }),
  sinceDays: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
  ).annotate({
    description: "Optional lookback window in days (1..365) on `lastSeenAt`.",
  }),
  limit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
  ).annotate({
    description: "Maximum grouped papercuts to return (1..50). Default 10.",
  }),
  includeOccurrences: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "Include up to 5 recent occurrence samples per group. Automatically true when `groupId` is set.",
  }),
});

export const PapercutsInput = Schema.Union([LogInput, ResolveInput, QueryInput]);

export const OccurrenceSampleSchema = Schema.Struct({
  id: Schema.String,
  repo: Schema.String,
  projectId: Schema.String,
  sessionID: Schema.optionalKey(Schema.String),
  agent: Schema.optionalKey(Schema.String),
  opencodeVersion: Schema.String,
  tried: Schema.String,
  expected: Schema.String,
  actual: Schema.String,
  suggestedFix: Schema.optionalKey(Schema.String),
  workaround: Schema.optionalKey(Schema.String),
  context: Schema.optionalKey(Schema.String),
  at: Schema.Number,
});

export const PapercutGroupSchema = Schema.Struct({
  groupId: Schema.String,
  status: GroupStatusSchema,
  reopened: Schema.Boolean,
  targetKind: TargetKindSchema,
  target: Schema.String,
  canonicalTarget: Schema.String,
  occurrences: Schema.Int,
  sessions: Schema.Int,
  projects: Schema.Int,
  repos: Schema.Array(Schema.String),
  firstSeenAt: Schema.Number,
  lastSeenAt: Schema.Number,
  score: Schema.optionalKey(Schema.Number),
  latestTried: Schema.String,
  latestExpected: Schema.String,
  latestActual: Schema.String,
  suggestedFix: Schema.optionalKey(Schema.String),
  workaround: Schema.optionalKey(Schema.String),
  resolution: Schema.optionalKey(Schema.String),
  previousResolution: Schema.optionalKey(Schema.String),
  fixedInVersion: Schema.optionalKey(Schema.String),
  samples: Schema.optionalKey(Schema.Array(OccurrenceSampleSchema)),
});

const QueriedOutput = Schema.Struct({
  status: Schema.Literals(["queried"]),
  totalMatched: Schema.Int,
  openGroups: Schema.Int,
  resolvedGroups: Schema.Int,
  scanTruncated: Schema.Boolean,
  items: Schema.Array(PapercutGroupSchema),
  problems: Schema.Array(Schema.String),
});

const LoggedOutput = Schema.Struct({
  status: Schema.Literals(["logged"]),
  id: Schema.String,
  groupId: Schema.String,
  targetKind: TargetKindSchema,
  canonicalTarget: Schema.String,
  wrote: Schema.Boolean,
  deduplicated: Schema.Boolean,
  alreadyLoggedInSession: Schema.Boolean,
  reopened: Schema.Boolean,
  saturated: Schema.Boolean,
  scanTruncated: Schema.Boolean,
  occurrences: Schema.Int,
  projects: Schema.Int,
  repos: Schema.Array(Schema.String),
  knownWorkaround: Schema.optionalKey(Schema.String),
  previousResolution: Schema.optionalKey(Schema.String),
});

const ResolvedOutput = Schema.Struct({
  status: Schema.Literals(["resolved"]),
  groupId: Schema.String,
  stateStatus: GroupStatusSchema,
  wrote: Schema.Boolean,
  resolution: Schema.String,
  prunedKeys: Schema.Int,
  scanTruncated: Schema.Boolean,
});

const RejectedOutput = Schema.Struct({
  status: Schema.Literals(["rejected"]),
  action: Schema.Literals(["query", "log", "resolve"]),
  reason: Schema.String,
});

export const PapercutsOutput = Schema.Union([
  QueriedOutput,
  LoggedOutput,
  ResolvedOutput,
  RejectedOutput,
]);

type ToolOutputResult = {
  readonly output: typeof PapercutsOutput.Type;
  readonly content: string;
};

interface CallerMeta {
  readonly projectId: string;
  readonly repo: string;
  readonly sessionID?: string;
  readonly agent?: string;
  readonly opencodeVersion: string;
}

interface ParsedLog {
  readonly targetKind: typeof TargetKindSchema.Type;
  readonly target: string;
  readonly canonicalTarget: string;
  readonly tried: string;
  readonly expected: string;
  readonly actual: string;
  readonly suggestedFix?: string;
  readonly workaround?: string;
  readonly note?: string;
  readonly explicitGroupId?: string;
}

const boundedInt = (
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number => {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  const whole = Math.trunc(value);
  if (whole < min) return min;
  if (whole > max) return max;
  return whole;
};

const reject = (action: "query" | "log" | "resolve", reason: string): ToolOutputResult => ({
  output: { status: "rejected", action, reason },
  content: `Rejected papercuts ${action}: ${reason}`,
});

const toStorageError = (cause: Cause.Cause<unknown>): Tool.Error =>
  new Tool.Error({
    message: "Failed to access papercut storage.",
    error: Cause.squash(cause),
  });

const storageSafe = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, Tool.Error> =>
  degradeOr(effect, (cause) => Effect.fail(toStorageError(cause)));

const captureCallerMeta = (ctx: Plugin.Context, context: Tool.Context | undefined): CallerMeta => ({
  projectId: ctx.location.project.id,
  repo: sanitizeRepoName(ctx.location.project.canonical),
  ...(context?.sessionID === undefined ? {} : { sessionID: context.sessionID }),
  ...(context?.agent === undefined ? {} : { agent: context.agent }),
  opencodeVersion:
    redactText(ctx.app?.version ?? "unknown", FIELD_LIMITS.fixedInVersion) || "unknown",
});

const formatSample = (
  occ: OccurrenceRecord,
  currentProjectId: string,
): typeof OccurrenceSampleSchema.Type => {
  const agent = sanitizeDisplayOptional(occ.agent, FIELD_LIMITS.target);
  const suggestedFix = sanitizeDisplayOptional(occ.suggestedFix, FIELD_LIMITS.suggestedFix);
  const workaround = sanitizeDisplayOptional(occ.workaround, FIELD_LIMITS.workaround);
  const context = sanitizeDisplayOptional(occ.context, FIELD_LIMITS.context);
  return {
    id: occ.id,
    repo: sanitizeDisplay(occ.repo, FIELD_LIMITS.repo),
    projectId: occ.projectId,
    ...(occ.sessionID !== undefined && occ.projectId === currentProjectId
      ? { sessionID: occ.sessionID }
      : {}),
    ...(agent === undefined ? {} : { agent }),
    opencodeVersion: sanitizeDisplay(occ.opencodeVersion, FIELD_LIMITS.fixedInVersion),
    tried: sanitizeDisplay(occ.tried, FIELD_LIMITS.tried),
    expected: sanitizeDisplay(occ.expected, FIELD_LIMITS.expected),
    actual: sanitizeDisplay(occ.actual, FIELD_LIMITS.actual),
    ...(suggestedFix === undefined ? {} : { suggestedFix }),
    ...(workaround === undefined ? {} : { workaround }),
    ...(context === undefined ? {} : { context }),
    at: occ.at,
  };
};

const formatGroup = (
  group: FoldedGroup,
  currentProjectId: string,
  includeOccurrences: boolean,
  score?: number,
): typeof PapercutGroupSchema.Type => {
  const suggestedFix = sanitizeDisplayOptional(group.suggestedFix, FIELD_LIMITS.suggestedFix);
  const workaround = sanitizeDisplayOptional(group.workaround, FIELD_LIMITS.workaround);
  const resolution = sanitizeDisplayOptional(group.resolution, FIELD_LIMITS.resolution);
  const previousResolution = sanitizeDisplayOptional(
    group.previousResolution,
    FIELD_LIMITS.resolution,
  );
  const fixedInVersion = sanitizeDisplayOptional(group.fixedInVersion, FIELD_LIMITS.fixedInVersion);
  return {
    groupId: group.groupId,
    status: group.status,
    reopened: group.reopened,
    targetKind: group.targetKind,
    target: sanitizeDisplay(group.target, FIELD_LIMITS.target),
    canonicalTarget: sanitizeDisplay(group.canonicalTarget, CANONICAL_TARGET_LIMIT),
    occurrences: group.occurrences,
    sessions: group.sessions,
    projects: group.projects,
    repos: group.repos.map((repo) => sanitizeDisplay(repo, FIELD_LIMITS.repo)),
    firstSeenAt: group.firstSeenAt,
    lastSeenAt: group.lastSeenAt,
    ...(score === undefined ? {} : { score }),
    latestTried: sanitizeDisplay(group.latestTried, FIELD_LIMITS.tried),
    latestExpected: sanitizeDisplay(group.latestExpected, FIELD_LIMITS.expected),
    latestActual: sanitizeDisplay(group.latestActual, FIELD_LIMITS.actual),
    ...(suggestedFix === undefined ? {} : { suggestedFix }),
    ...(workaround === undefined ? {} : { workaround }),
    ...(resolution === undefined ? {} : { resolution }),
    ...(previousResolution === undefined ? {} : { previousResolution }),
    ...(fixedInVersion === undefined ? {} : { fixedInVersion }),
    ...(includeOccurrences
      ? {
          samples: group.occurrenceRecords
            .slice(-5)
            .toReversed()
            .map((occ) => formatSample(occ, currentProjectId)),
        }
      : {}),
  };
};

const matchesTargetFilter = (
  group: FoldedGroup,
  rawTarget: string,
  kindFilter: typeof TargetKindSchema.Type | undefined,
): boolean => {
  if (kindFilter !== undefined && group.targetKind !== kindFilter) return false;
  const canonicalNeedle = canonicalizeTarget(kindFilter ?? group.targetKind, rawTarget);
  return (
    group.canonicalTarget === canonicalNeedle || group.canonicalTarget.startsWith(canonicalNeedle)
  );
};

const selectQueryCandidates = (
  loaded: LoadedStore,
  input: typeof QueryInput.Type,
  currentProjectId: string,
  now: number,
): Array<FoldedGroup> => {
  if (input.groupId !== undefined) {
    const exact = loaded.groups.get(input.groupId.trim());
    return exact === undefined ? [] : [exact];
  }
  const targetNeedle = redactOptional(input.target, FIELD_LIMITS.target);
  const cutoffAt =
    input.sinceDays === undefined
      ? undefined
      : now - boundedInt(input.sinceDays, 30, 1, 365) * DAY_MS;
  const statusFilter = input.status ?? "open";
  const projectFilter = input.project ?? "all";

  return [...loaded.groups.values()].filter((group) => {
    if (statusFilter !== "all" && group.status !== statusFilter) return false;
    if (input.targetKind !== undefined && group.targetKind !== input.targetKind) return false;
    if (targetNeedle !== undefined && !matchesTargetFilter(group, targetNeedle, input.targetKind)) {
      return false;
    }
    if (projectFilter === "current" && !group.projectIds.has(currentProjectId)) return false;
    if (cutoffAt !== undefined && group.lastSeenAt < cutoffAt) return false;
    return true;
  });
};

const formatQueryItems = (
  candidates: ReadonlyArray<FoldedGroup>,
  input: typeof QueryInput.Type,
  currentProjectId: string,
): { readonly totalMatched: number; readonly items: Array<typeof PapercutGroupSchema.Type> } => {
  const limit = boundedInt(input.limit, 10, 1, 50);
  const includeOccurrences = Boolean(input.includeOccurrences || input.groupId !== undefined);
  const queryNeedle = redactOptional(input.query, FIELD_LIMITS.actual);

  if (queryNeedle === undefined || input.groupId !== undefined) {
    const sorted = candidates.toSorted(compareGroupOrder);
    return {
      totalMatched: sorted.length,
      items: sorted
        .slice(0, limit)
        .map((group) => formatGroup(group, currentProjectId, includeOccurrences)),
    };
  }

  const docs = candidates.map((group) => ({
    groupId: group.groupId,
    target: redactText(group.target, FIELD_LIMITS.target),
    canonicalTarget: redactText(group.canonicalTarget, CANONICAL_TARGET_LIMIT),
    body: [
      redactText(group.latestActual, FIELD_LIMITS.actual),
      redactText(group.latestTried, FIELD_LIMITS.tried),
      redactText(group.latestExpected, FIELD_LIMITS.expected),
      redactOptional(group.workaround, FIELD_LIMITS.workaround) ?? "",
      redactOptional(group.suggestedFix, FIELD_LIMITS.suggestedFix) ?? "",
    ].join(" "),
    group,
  }));
  const scored = rankByBm25(docs, queryNeedle).toSorted(
    (left, right) =>
      right.score - left.score || compareGroupOrder(left.item.group, right.item.group),
  );
  return {
    totalMatched: scored.length,
    items: scored
      .slice(0, limit)
      .map((hit) => formatGroup(hit.item.group, currentProjectId, includeOccurrences, hit.score)),
  };
};

const runQuery = (
  ctx: Plugin.Context,
  input: typeof QueryInput.Type,
  now: number,
  options: PapercutsStoreOptions,
) =>
  Effect.gen(function* () {
    if (input.groupId !== undefined && !isValidGroupId(input.groupId.trim())) {
      return reject("query", `Invalid groupId format: ${input.groupId}`);
    }

    const loaded = yield* loadStore(ctx.storage, options);
    const allGroups = [...loaded.groups.values()];
    const openGroups = allGroups.filter((group) => group.status === "open").length;
    const resolvedGroups = allGroups.length - openGroups;

    const candidates = selectQueryCandidates(loaded, input, ctx.location.project.id, now);
    const { totalMatched, items } = formatQueryItems(candidates, input, ctx.location.project.id);

    const output: typeof QueriedOutput.Type = {
      status: "queried",
      totalMatched,
      openGroups,
      resolvedGroups,
      scanTruncated: loaded.scanTruncated,
      items,
      problems: [...loaded.problems],
    };

    const header = `Found ${totalMatched} papercut group(s), showing ${items.length} (${openGroups} open, ${resolvedGroups} resolved${loaded.scanTruncated ? ", scan truncated" : ""}).`;
    if (items.length === 0) return { output, content: header };

    const lines = items.map(
      (item) =>
        `- ${item.groupId} [${item.status}${item.reopened ? ", reopened" : ""}] ${item.target} (${item.occurrences} hits, ${item.projects} project(s)): ${item.latestActual}${item.workaround === undefined ? "" : ` | workaround: ${item.workaround}`}`,
    );
    return { output, content: `${header}\n${fenceUntrusted(lines.join("\n"))}` };
  }).pipe(storageSafe);

const parseLogInput = (
  input: typeof LogInput.Type,
):
  | { readonly ok: true; readonly parsed: ParsedLog }
  | { readonly ok: false; readonly reason: string } => {
  const target = redactText(input.target, FIELD_LIMITS.target);
  const tried = redactText(input.tried, FIELD_LIMITS.tried);
  const expected = redactText(input.expected, FIELD_LIMITS.expected);
  const actual = redactText(input.actual, FIELD_LIMITS.actual);
  if (target.length === 0) return { ok: false, reason: "target must be non-empty." };
  if (tried.length === 0) return { ok: false, reason: "tried must be non-empty." };
  if (expected.length === 0) return { ok: false, reason: "expected must be non-empty." };
  if (actual.length === 0) return { ok: false, reason: "actual must be non-empty." };

  const canonicalTarget = canonicalizeTarget(input.targetKind, target);
  if (targetBody(canonicalTarget).length === 0) {
    return { ok: false, reason: "target must contain a valid surface name." };
  }

  const explicitGroupId = input.groupId?.trim();
  if (explicitGroupId !== undefined && !isValidGroupId(explicitGroupId)) {
    return { ok: false, reason: `Invalid groupId format: ${explicitGroupId}` };
  }

  const suggestedFix = redactOptional(input.suggestedFix, FIELD_LIMITS.suggestedFix);
  const workaround = redactOptional(input.workaround, FIELD_LIMITS.workaround);
  const note = redactOptional(input.context, FIELD_LIMITS.context);

  return {
    ok: true,
    parsed: {
      targetKind: input.targetKind,
      target,
      canonicalTarget,
      tried,
      expected,
      actual,
      ...(suggestedFix === undefined ? {} : { suggestedFix }),
      ...(workaround === undefined ? {} : { workaround }),
      ...(note === undefined ? {} : { note }),
      ...(explicitGroupId === undefined ? {} : { explicitGroupId }),
    },
  };
};

const resolveLogGroup = (
  loaded: LoadedStore,
  parsed: ParsedLog,
):
  | { readonly ok: true; readonly groupId: string; readonly existing: FoldedGroup | undefined }
  | { readonly ok: false; readonly reason: string } => {
  if (parsed.explicitGroupId === undefined) {
    const groupId = computeGroupId(parsed.canonicalTarget, parsed.actual, parsed.tried);
    return { ok: true, groupId, existing: loaded.groups.get(groupId) };
  }

  const existing = loaded.groups.get(parsed.explicitGroupId);
  if (existing === undefined) {
    return {
      ok: false,
      reason: loaded.scanTruncated
        ? `Unknown or truncated groupId: ${parsed.explicitGroupId}`
        : `Unknown groupId: ${parsed.explicitGroupId}`,
    };
  }
  if (existing.canonicalTarget !== parsed.canonicalTarget) {
    return {
      ok: false,
      reason: `Explicit groupId ${parsed.explicitGroupId} targets ${redactText(existing.canonicalTarget, CANONICAL_TARGET_LIMIT)}, not ${parsed.canonicalTarget}.`,
    };
  }
  return { ok: true, groupId: parsed.explicitGroupId, existing };
};

const buildExistingLogResponse = (
  existing: FoldedGroup,
  flags: {
    readonly id: string;
    readonly wrote: boolean;
    readonly alreadyLoggedInSession: boolean;
    readonly saturated: boolean;
    readonly scanTruncated: boolean;
    readonly workaround?: string;
  },
  content: string,
): ToolOutputResult => {
  const knownWorkaround = sanitizeDisplayOptional(
    flags.workaround ?? existing.workaround,
    FIELD_LIMITS.workaround,
  );
  const previousResolution = sanitizeDisplayOptional(
    existing.previousResolution,
    FIELD_LIMITS.resolution,
  );
  const output: typeof LoggedOutput.Type = {
    status: "logged",
    id: flags.id,
    groupId: existing.groupId,
    targetKind: existing.targetKind,
    canonicalTarget: sanitizeDisplay(existing.canonicalTarget, CANONICAL_TARGET_LIMIT),
    wrote: flags.wrote,
    deduplicated: true,
    alreadyLoggedInSession: flags.alreadyLoggedInSession,
    reopened: existing.reopened,
    saturated: flags.saturated,
    scanTruncated: flags.scanTruncated,
    occurrences: existing.occurrences,
    projects: existing.projects,
    repos: existing.repos.map((repo) => sanitizeDisplay(repo, FIELD_LIMITS.repo)),
    ...(knownWorkaround === undefined ? {} : { knownWorkaround }),
    ...(previousResolution === undefined ? {} : { previousResolution }),
  };
  return { output, content };
};

interface WorkaroundWriteArgs {
  readonly storage: Plugin.Context["storage"];
  readonly existing: FoldedGroup;
  readonly workaround: string;
  readonly meta: CallerMeta;
  readonly now: number;
  readonly loaded: LoadedStore;
  readonly options: PapercutsStoreOptions;
  readonly alreadyLoggedInSession: boolean;
  readonly saturated: boolean;
}

const isLogStateAtCap = (loaded: LoadedStore): boolean =>
  loaded.stateTruncated || loaded.stateCount >= logStateWriteCap(loaded.stateCap);

const isLogOccurrenceAtCap = (loaded: LoadedStore): boolean =>
  loaded.occurrenceTruncated ||
  loaded.occurrenceCount >= logOccurrenceWriteCap(loaded.occurrenceCap);

const annotateExistingWorkaround = (args: WorkaroundWriteArgs): Effect.Effect<ToolOutputResult> =>
  Effect.gen(function* () {
    let loaded = args.loaded;
    if (isLogStateAtCap(loaded)) {
      const recovered = yield* pruneExpiredResolvedForRecovery(
        args.storage,
        loaded,
        args.now,
        args.existing.groupId,
      );
      if (recovered > 0) {
        loaded = yield* loadStore(args.storage, args.options);
      }
    }
    if (isLogStateAtCap(loaded)) {
      return reject(
        "log",
        "Papercut state store reached scan capacity; cannot append workaround annotation safely.",
      );
    }
    const stateId = Bun.randomUUIDv7();
    const annotation: StateEventRecord = {
      v: 1,
      id: stateId,
      groupId: args.existing.groupId,
      status: "open",
      workaround: args.workaround,
      projectId: args.meta.projectId,
      repo: args.meta.repo,
      ...(args.meta.sessionID === undefined ? {} : { sessionID: args.meta.sessionID }),
      ...(args.meta.agent === undefined ? {} : { agent: args.meta.agent }),
      at: args.now,
    };
    yield* persistEvent(args.storage, "state", annotation);
    const escaped = sanitizeDisplay(args.workaround, FIELD_LIMITS.workaround);
    return buildExistingLogResponse(
      args.existing,
      {
        id: stateId,
        wrote: true,
        alreadyLoggedInSession: args.alreadyLoggedInSession,
        saturated: args.saturated,
        scanTruncated: loaded.scanTruncated,
        workaround: args.workaround,
      },
      `Updated workaround on ${args.existing.groupId}.\n${fenceUntrusted(`workaround: ${escaped}`)}`,
    );
  });

interface AppendOccurrenceArgs {
  readonly storage: Plugin.Context["storage"];
  readonly parsed: ParsedLog;
  readonly groupId: string;
  readonly existing: FoldedGroup | undefined;
  readonly meta: CallerMeta;
  readonly now: number;
  readonly scanTruncated: boolean;
}

const buildOccurrenceRecord = (id: string, args: AppendOccurrenceArgs): OccurrenceRecord => ({
  v: 1,
  id,
  groupId: args.groupId,
  targetKind: args.parsed.targetKind,
  target: args.parsed.target,
  canonicalTarget: args.parsed.canonicalTarget,
  tried: args.parsed.tried,
  expected: args.parsed.expected,
  actual: args.parsed.actual,
  ...(args.parsed.suggestedFix === undefined ? {} : { suggestedFix: args.parsed.suggestedFix }),
  ...(args.parsed.workaround === undefined ? {} : { workaround: args.parsed.workaround }),
  ...(args.parsed.note === undefined ? {} : { context: args.parsed.note }),
  projectId: args.meta.projectId,
  repo: args.meta.repo,
  ...(args.meta.sessionID === undefined ? {} : { sessionID: args.meta.sessionID }),
  ...(args.meta.agent === undefined ? {} : { agent: args.meta.agent }),
  opencodeVersion: args.meta.opencodeVersion,
  at: args.now,
});

const buildLoggedResult = (id: string, args: AppendOccurrenceArgs): ToolOutputResult => {
  const reopened = args.existing !== undefined && args.existing.status === "resolved";
  const previousResolution = sanitizeDisplayOptional(
    reopened ? args.existing?.resolution : args.existing?.previousResolution,
    FIELD_LIMITS.resolution,
  );
  const knownWorkaround = sanitizeDisplayOptional(
    args.parsed.workaround ?? args.existing?.workaround,
    FIELD_LIMITS.workaround,
  );
  const updatedProjects = new Set(args.existing?.projectIds ?? []);
  updatedProjects.add(args.meta.projectId);
  const updatedRepos = [...new Set([...(args.existing?.repos ?? []), args.meta.repo])].toSorted(
    (left, right) => (left < right ? -1 : left > right ? 1 : 0),
  );
  const occurrences = (args.existing?.occurrences ?? 0) + 1;
  const displayCanonicalTarget = sanitizeDisplay(
    args.parsed.canonicalTarget,
    CANONICAL_TARGET_LIMIT,
  );

  const output: typeof LoggedOutput.Type = {
    status: "logged",
    id,
    groupId: args.groupId,
    targetKind: args.parsed.targetKind,
    canonicalTarget: displayCanonicalTarget,
    wrote: true,
    deduplicated: args.existing !== undefined,
    alreadyLoggedInSession: false,
    reopened,
    saturated: false,
    scanTruncated: args.scanTruncated,
    occurrences,
    projects: updatedProjects.size,
    repos: updatedRepos.map((repo) => sanitizeDisplay(repo, FIELD_LIMITS.repo)),
    ...(knownWorkaround === undefined ? {} : { knownWorkaround }),
    ...(previousResolution === undefined ? {} : { previousResolution }),
  };

  const summary = reopened
    ? `Reopened papercut ${args.groupId} on regression (${occurrences} hit(s) across ${updatedProjects.size} project(s)).`
    : args.existing !== undefined
      ? `Logged occurrence on existing papercut ${args.groupId} (${occurrences} hit(s) across ${updatedProjects.size} project(s)).`
      : `Logged new papercut ${args.groupId} for ${displayCanonicalTarget}.`;

  return {
    output,
    content:
      knownWorkaround === undefined
        ? summary
        : `${summary}\n${fenceUntrusted(`known workaround: ${knownWorkaround}`)}`,
  };
};

const appendNewOccurrence = (args: AppendOccurrenceArgs): Effect.Effect<ToolOutputResult> =>
  Effect.gen(function* () {
    const id = Bun.randomUUIDv7();
    yield* persistEvent(args.storage, "occurrence", buildOccurrenceRecord(id, args));
    return buildLoggedResult(id, args);
  });

const handleOpenGroupGuard = (args: {
  readonly storage: Plugin.Context["storage"];
  readonly existing: FoldedGroup;
  readonly workaround: string | undefined;
  readonly meta: CallerMeta;
  readonly now: number;
  readonly loaded: LoadedStore;
  readonly options: PapercutsStoreOptions;
}): Effect.Effect<ToolOutputResult | undefined> => {
  const newWorkaround =
    args.workaround !== undefined && args.workaround !== args.existing.workaround
      ? args.workaround
      : undefined;
  const repeatInSession =
    args.meta.sessionID !== undefined &&
    args.existing.sessionIdsAfterLastResolve.has(args.meta.sessionID);
  const saturated = args.existing.occurrencesAfterLastResolve >= MAX_OCCURRENCES_PER_CYCLE;

  if (!repeatInSession && !saturated) return Effect.succeed(undefined);

  if (newWorkaround !== undefined) {
    return annotateExistingWorkaround({
      storage: args.storage,
      existing: args.existing,
      workaround: newWorkaround,
      meta: args.meta,
      now: args.now,
      loaded: args.loaded,
      options: args.options,
      alreadyLoggedInSession: repeatInSession,
      saturated: !repeatInSession && saturated,
    });
  }

  const known = sanitizeDisplayOptional(args.existing.workaround, FIELD_LIMITS.workaround);
  const content = repeatInSession
    ? known === undefined
      ? `Papercut ${args.existing.groupId} was already logged in this session.`
      : `Papercut ${args.existing.groupId} was already logged in this session.\n${fenceUntrusted(`known workaround: ${known}`)}`
    : `Papercut ${args.existing.groupId} reached per-cycle occurrence cap (${MAX_OCCURRENCES_PER_CYCLE}).`;

  return Effect.succeed(
    buildExistingLogResponse(
      args.existing,
      {
        id: args.existing.occurrenceRecords.at(-1)?.id ?? args.existing.groupId,
        wrote: false,
        alreadyLoggedInSession: repeatInSession,
        saturated: !repeatInSession && saturated,
        scanTruncated: args.loaded.scanTruncated,
      },
      content,
    ),
  );
};

const runLog = (
  ctx: Plugin.Context,
  input: typeof LogInput.Type,
  context: Tool.Context | undefined,
  now: number,
  options: PapercutsStoreOptions,
) =>
  writeLock
    .withPermits(1)(
      Effect.gen(function* () {
        const checked = parseLogInput(input);
        if (!checked.ok) return reject("log", checked.reason);
        const parsed = checked.parsed;

        let loaded = yield* loadStore(ctx.storage, options);
        if (isLogOccurrenceAtCap(loaded)) {
          const recovered = yield* pruneExpiredResolvedForRecovery(
            ctx.storage,
            loaded,
            now,
            parsed.explicitGroupId,
          );
          if (recovered > 0) {
            loaded = yield* loadStore(ctx.storage, options);
          }
        }
        const target = resolveLogGroup(loaded, parsed);
        if (!target.ok) return reject("log", target.reason);

        const meta = captureCallerMeta(ctx, context);
        const { groupId, existing } = target;
        if (existing !== undefined && existing.status === "open") {
          const guarded = yield* handleOpenGroupGuard({
            storage: ctx.storage,
            existing,
            workaround: parsed.workaround,
            meta,
            now,
            loaded,
            options,
          });
          if (guarded !== undefined) return guarded;
        }

        if (isLogOccurrenceAtCap(loaded)) {
          return reject(
            "log",
            "Papercut occurrence store reached scan capacity; resolve older groups before logging new reports.",
          );
        }

        return yield* appendNewOccurrence({
          storage: ctx.storage,
          parsed,
          groupId,
          existing,
          meta,
          now,
          scanTruncated: loaded.scanTruncated,
        });
      }),
    )
    .pipe(storageSafe);

const isRedundantState = (
  existing: FoldedGroup,
  targetStatus: "open" | "resolved",
  resolution: string,
  fixedInVersion: string | undefined,
  workaround: string | undefined,
): boolean =>
  existing.status === targetStatus &&
  existing.resolution === resolution &&
  (fixedInVersion === undefined || existing.fixedInVersion === fixedInVersion) &&
  (workaround === undefined || existing.workaround === workaround);

interface ParsedResolve {
  readonly groupId: string;
  readonly resolution: string;
  readonly workaround?: string;
  readonly fixedInVersion?: string;
  readonly targetStatus: "open" | "resolved";
}

const parseResolveInput = (
  input: typeof ResolveInput.Type,
):
  | { readonly ok: true; readonly parsed: ParsedResolve }
  | { readonly ok: false; readonly reason: string } => {
  const groupId = input.groupId.trim();
  if (!isValidGroupId(groupId)) return { ok: false, reason: `Invalid groupId format: ${groupId}` };
  const resolution = redactText(input.resolution, FIELD_LIMITS.resolution);
  if (resolution.length === 0) return { ok: false, reason: "resolution must be non-empty." };
  const workaround = redactOptional(input.workaround, FIELD_LIMITS.workaround);
  const fixedInVersion = redactOptional(input.fixedInVersion, FIELD_LIMITS.fixedInVersion);
  return {
    ok: true,
    parsed: {
      groupId,
      resolution,
      ...(workaround === undefined ? {} : { workaround }),
      ...(fixedInVersion === undefined ? {} : { fixedInVersion }),
      targetStatus: input.status ?? "resolved",
    },
  };
};

const writeResolutionIfNeeded = (
  ctx: Plugin.Context,
  existing: FoldedGroup,
  parsed: ParsedResolve,
  context: Tool.Context | undefined,
  now: number,
): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    if (
      isRedundantState(
        existing,
        parsed.targetStatus,
        parsed.resolution,
        parsed.fixedInVersion,
        parsed.workaround,
      )
    ) {
      return false;
    }
    const meta = captureCallerMeta(ctx, context);
    const record: StateEventRecord = {
      v: 1,
      id: Bun.randomUUIDv7(),
      groupId: parsed.groupId,
      status: parsed.targetStatus,
      resolution: parsed.resolution,
      ...(parsed.workaround === undefined ? {} : { workaround: parsed.workaround }),
      ...(parsed.fixedInVersion === undefined ? {} : { fixedInVersion: parsed.fixedInVersion }),
      projectId: meta.projectId,
      repo: meta.repo,
      ...(meta.sessionID === undefined ? {} : { sessionID: meta.sessionID }),
      ...(meta.agent === undefined ? {} : { agent: meta.agent }),
      at: now,
    };
    yield* persistEvent(ctx.storage, "state", record);
    return true;
  });

const loadStoreForResolve = (
  storage: Plugin.Context["storage"],
  options: PapercutsStoreOptions,
  groupId: string,
  now: number,
): Effect.Effect<{ readonly loaded: LoadedStore; readonly prePrunedKeys: number }> =>
  Effect.gen(function* () {
    let loaded = yield* loadStore(storage, options);
    let prePrunedKeys = 0;
    if (loaded.stateTruncated || loaded.stateCount >= loaded.stateCap) {
      prePrunedKeys = yield* pruneExpiredResolvedForRecovery(storage, loaded, now, groupId);
      if (prePrunedKeys > 0) {
        loaded = yield* loadStore(storage, options);
      }
    }
    return { loaded, prePrunedKeys };
  });

const buildResolvedResult = (
  parsed: ParsedResolve,
  wrote: boolean,
  prunedKeys: number,
  scanTruncated: boolean,
): ToolOutputResult => ({
  output: {
    status: "resolved",
    groupId: parsed.groupId,
    stateStatus: parsed.targetStatus,
    wrote,
    resolution: sanitizeDisplay(parsed.resolution, FIELD_LIMITS.resolution),
    prunedKeys,
    scanTruncated,
  },
  content: `Papercut ${parsed.groupId} set to ${parsed.targetStatus} (wrote=${wrote}, prunedKeys=${prunedKeys}${scanTruncated ? ", scan truncated" : ""}).`,
});

const runResolve = (
  ctx: Plugin.Context,
  input: typeof ResolveInput.Type,
  context: Tool.Context | undefined,
  now: number,
  options: PapercutsStoreOptions,
) =>
  writeLock
    .withPermits(1)(
      Effect.gen(function* () {
        const checked = parseResolveInput(input);
        if (!checked.ok) return reject("resolve", checked.reason);
        const parsed = checked.parsed;

        const { loaded, prePrunedKeys } = yield* loadStoreForResolve(
          ctx.storage,
          options,
          parsed.groupId,
          now,
        );
        const existing = loaded.groups.get(parsed.groupId);
        if (existing === undefined) {
          return reject(
            "resolve",
            loaded.scanTruncated
              ? `Unknown or truncated groupId: ${parsed.groupId}`
              : `Unknown groupId: ${parsed.groupId}`,
          );
        }
        const redundant = isRedundantState(
          existing,
          parsed.targetStatus,
          parsed.resolution,
          parsed.fixedInVersion,
          parsed.workaround,
        );
        if (loaded.stateTruncated || (!redundant && loaded.stateCount >= loaded.stateCap)) {
          return reject(
            "resolve",
            "Papercut state store reached scan capacity; cannot append state event safely.",
          );
        }

        const wrote = redundant
          ? false
          : yield* writeResolutionIfNeeded(ctx, existing, parsed, context, now);
        const postPruned = yield* pruneExpiredResolvedGroups(
          ctx.storage,
          loaded,
          now,
          parsed.groupId,
        );
        return buildResolvedResult(parsed, wrote, prePrunedKeys + postPruned, loaded.scanTruncated);
      }),
    )
    .pipe(storageSafe);

const dispatchAction = (
  ctx: Plugin.Context,
  input: typeof PapercutsInput.Type,
  context: Tool.Context | undefined,
  clock: () => number,
  options: PapercutsStoreOptions,
) => {
  const now = clock();
  switch (input.action) {
    case "log":
      return runLog(ctx, input, context, now, options);
    case "resolve":
      return runResolve(ctx, input, context, now, options);
    default:
      return runQuery(ctx, input, now, options);
  }
};

export interface PapercutsInterface {
  readonly execute: (
    input: typeof PapercutsInput.Type,
    context: Tool.Context,
  ) => Effect.Effect<ToolOutputResult, Tool.Error>;
  readonly summarize: (
    cutoffAt: number,
    options?: PapercutsRollupOptions,
  ) => Effect.Effect<PapercutRollup>;
}

export class Papercuts extends Context.Service<Papercuts, PapercutsInterface>()(
  "spectre/Papercuts",
) {}

const executeImpl = (ctx: Plugin.Context, clock: () => number, options: PapercutsStoreOptions) =>
  Effect.fn("spectre.papercuts.execute")(function* (
    input: typeof PapercutsInput.Type,
    context: Tool.Context,
  ) {
    if (input.action !== "query")
      yield* assertPermission(ctx, context, "papercuts", [ctx.location.project.directory]);
    return yield* dispatchAction(ctx, input, context, clock, options);
  });

const UNAVAILABLE_ROLLUP: PapercutRollup = {
  status: "unavailable",
  openGroups: 0,
  newReportsInWindow: 0,
  scanTruncated: false,
  topGroups: [],
};

const rollupOf = (
  loaded: LoadedStore,
  cutoffAt: number,
  options: PapercutsRollupOptions,
): PapercutRollup => {
  const open = [...loaded.groups.values()]
    .filter((group) => group.status === "open")
    .toSorted(compareGroupOrder);

  let newReportsInWindow = 0;
  for (const group of open) {
    for (const occ of group.occurrenceRecords) {
      if (occ.at >= cutoffAt) newReportsInWindow += 1;
    }
  }

  const limit = Math.max(1, Math.min(50, Math.trunc(options.limit ?? 15)));
  const topGroups = open.slice(0, limit).map((group) => ({
    groupId: group.groupId,
    targetKind: group.targetKind,
    target: sanitizeDisplay(group.target, FIELD_LIMITS.target),
    projects: group.projects,
    occurrences: group.occurrences,
    reopened: group.reopened,
  }));

  return {
    status: "ok",
    openGroups: open.length,
    newReportsInWindow,
    scanTruncated: loaded.scanTruncated,
    topGroups,
  };
};

const layerFor = (ctx: Plugin.Context, clock: () => number, options: PapercutsStoreOptions) =>
  Layer.succeed(Papercuts)({
    execute: (input, context) => executeImpl(ctx, clock, options)(input, context),
    summarize: (cutoffAt, rollupOptions) =>
      degradeOr(
        Effect.map(loadStore(ctx.storage, rollupOptions ?? {}), (loaded) =>
          rollupOf(loaded, cutoffAt, rollupOptions ?? {}),
        ),
        () => Effect.succeed(UNAVAILABLE_ROLLUP),
      ),
  });

export const appLayer = (
  ctx: Plugin.Context,
  clock: () => number = Date.now,
  options: PapercutsStoreOptions = {},
) => layerFor(ctx, clock, options);

export const providePapercuts = <A, E>(
  ctx: Plugin.Context,
  clock: () => number,
  options: PapercutsStoreOptions,
  context: Context.Context<Papercuts> | undefined,
  program: Effect.Effect<A, E, Papercuts>,
): Effect.Effect<A, E, never> => provideWith(appLayer(ctx, clock, options), context, program);
