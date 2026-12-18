import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { type Context, Effect, Option, Schema, type Scope, Semaphore } from "effect";
import type { Process } from "#tools/process";
import { isSpectre } from "./agents";
import {
  envOf,
  isShuntAgent,
  needsEndOfWork,
  shuntAfter,
  syncEndOfWork,
  syncEndOfWorkFromMemory,
  type ToolAfter,
} from "./apply";
import { recordLegendSeen } from "./legend";
import { decide, type Health, type Outcome, type SurfaceAsk } from "./policy";
import { receiptAfter } from "./receipt";
import { sessionScopeOf } from "./root";
import { scope } from "./run";
import { provideSearch, Search } from "./service";
import { mutateAsk, readAsk, shellAsk, subagentAsk } from "./signals";
import { cueFor, memoriesOf, memoryOf, remember } from "./state";

/**
 * The usage record: one small row per session, written on `tool.execute.after`
 * and stored in `ctx.storage` under this plugin's namespace.
 *
 * The namespace is keyed to the plugin id, not to the project
 * (`packages/core/src/plugin/host.ts`, `storage`), so a record names its project
 * and the report reads its own project's key. `decide` never reads this: the
 * record is a measurement, and the only memory it writes is through `remember`.
 */

const CAP = 64;
const PREFIX = "usage:";

export const ShuntUsage = Schema.Struct({
  bytesRaw: Schema.Number,
  bytesServed: Schema.Number,
  summarized: Schema.Number,
  escalations: Schema.Number,
});
export type ShuntUsage = typeof ShuntUsage.Type;

export const UsageRecord = Schema.Struct({
  session: Schema.String,
  project: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  lookups: Schema.Number,
  reads: Schema.Number,
  edits: Schema.Number,
  subagents: Schema.Number,
  packed: Schema.Number,
  measured: Schema.Struct({
    delta: Schema.optionalKey(Schema.Number),
    testGate: Schema.optionalKey(Schema.Number),
    coversSession: Schema.optionalKey(Schema.Boolean),
  }),
  outcome: Schema.optionalKey(
    Schema.Literals(["answered", "empty", "partial", "absent", "refused"]),
  ),
  shunt: Schema.optionalKey(ShuntUsage),
  cue: Schema.optionalKey(Schema.Boolean),
  firstTouch: Schema.optionalKey(Schema.Literals(["lookup-first", "read-first"])),
});
export type UsageRecord = typeof UsageRecord.Type;

const Store = Schema.Struct({ records: Schema.Array(UsageRecord) });
// The storage value is `Schema.Json`; one schema decodes and encodes the whole
// list, so the reader never guesses at a shape it did not write.
const Stored = Schema.fromJsonString(Store);
const decodeStore = Schema.decodeUnknownOption(Stored);
const encodeStore = Schema.encodeSync(Stored);

const key = (project: string): string => `${PREFIX}${project}`;

const CHECK_PREFIX = "usage:check:";
const CHECK_CAP = 64;
const ChecksStore = Schema.Struct({ ids: Schema.Array(Schema.String) });
const StoredChecks = Schema.fromJsonString(ChecksStore);
const decodeChecks = Schema.decodeUnknownOption(StoredChecks);
const encodeChecks = Schema.encodeSync(StoredChecks);

const checksKey = (project: string): string => `${CHECK_PREFIX}${project}`;

/** Every record this project holds, oldest first. An unreadable value reads as no records. */
export const recordsOf = (
  storage: Plugin.Context["storage"],
  project: string,
): Effect.Effect<ReadonlyArray<UsageRecord>> =>
  storage.get(key(project)).pipe(
    Effect.map((raw) => {
      const decoded = Option.getOrUndefined(decodeStore(raw));
      return decoded === undefined ? [] : decoded.records;
    }),
  );

type Change =
  | { readonly kind: "search"; readonly outcome: Outcome }
  | { readonly kind: "ripwire"; readonly lookup: boolean }
  | { readonly kind: "pack" }
  | {
      readonly kind: "check";
      readonly delta: number;
      readonly testGate?: number;
      readonly coversSession: boolean;
    }
  | { readonly kind: "read" }
  | { readonly kind: "edit" }
  | { readonly kind: "spawn" }
  | {
      readonly kind: "shunt";
      readonly bytesRaw: number;
      readonly bytesServed: number;
      readonly summarized: boolean;
      readonly escalation: boolean;
    };

interface Observed {
  readonly session: Session.ID;
  readonly changes: ReadonlyArray<Change>;
  readonly child?: Session.ID;
  readonly cue?: boolean;
}

interface Observation {
  readonly change: Change;
  readonly ask?: SurfaceAsk<"complete"> | SurfaceAsk<"subagent">;
  readonly child?: Session.ID;
}

const blank = (session: string, project: string, parent?: string): UsageRecord => ({
  session,
  project,
  ...(parent === undefined ? {} : { parent }),
  lookups: 0,
  reads: 0,
  edits: 0,
  subagents: 0,
  packed: 0,
  measured: {},
});

const mergeShunt = (
  prev: ShuntUsage | undefined,
  change: Extract<Change, { readonly kind: "shunt" }>,
): ShuntUsage => {
  const base = prev ?? { bytesRaw: 0, bytesServed: 0, summarized: 0, escalations: 0 };
  return {
    bytesRaw: base.bytesRaw + change.bytesRaw,
    bytesServed: base.bytesServed + change.bytesServed,
    summarized: base.summarized + (change.summarized ? 1 : 0),
    escalations: base.escalations + (change.escalation ? 1 : 0),
  };
};

const merged = (record: UsageRecord, change: Change): UsageRecord => {
  switch (change.kind) {
    case "search":
      return { ...record, lookups: record.lookups + 1, outcome: change.outcome };
    case "ripwire": {
      if (!change.lookup) return record;
      return { ...record, lookups: record.lookups + 1 };
    }
    case "pack":
      return {
        ...record,
        lookups: record.lookups + 1,
        packed: record.packed + 1,
      };
    case "check":
      return {
        ...record,
        lookups: record.lookups + 1,
        measured: {
          ...record.measured,
          delta: change.delta,
          ...(change.testGate === undefined ? {} : { testGate: change.testGate }),
          coversSession: change.coversSession,
        },
      };
    case "read":
      return {
        ...record,
        reads: record.reads + 1,
        ...(record.reads === 0 && record.firstTouch === undefined
          ? { firstTouch: record.lookups > 0 ? ("lookup-first" as const) : ("read-first" as const) }
          : {}),
      };
    case "edit":
      return { ...record, edits: record.edits + 1 };
    case "spawn":
      return { ...record, subagents: record.subagents + 1 };
    case "shunt":
      return { ...record, shunt: mergeShunt(record.shunt, change) };
  }
};

/**
 * The list after one event: the session's row moves to the end, a spawn seeds
 * its child's row with the parent id the child cannot know, and the oldest row
 * falls off at the cap.
 */
const advance = (
  records: ReadonlyArray<UsageRecord>,
  project: string,
  event: Observed,
): ReadonlyArray<UsageRecord> => {
  const prior =
    records.find((one) => one.session === event.session) ?? blank(event.session, project);
  const others = records.filter((one) => one.session !== event.session);
  const child =
    event.child === undefined ||
    event.child === event.session ||
    others.some((one) => one.session === event.child)
      ? []
      : [blank(event.child, project, event.session)];
  const reduced = event.changes.reduce(merged, prior);
  const updated = event.cue === undefined ? reduced : { ...reduced, cue: event.cue };
  return [...others, ...child, updated].slice(-CAP);
};

/**
 * One lock per process, not one per plugin instance. Two sessions can finish a tool call at
 * once, and a read-modify-write on one key would drop one of them. `ctx.storage` is the host's
 * process-wide KV store and offers only get, set, remove, and scan
 * (`packages/plugin/src/effect/storage.ts` at v2.6.3), with no compare-and-set. The lifecycle
 * tracker #226 allows this exception.
 */
const writes = Semaphore.makeUnsafe(1);

const write = (
  storage: Plugin.Context["storage"],
  project: string,
  event: Observed,
): Effect.Effect<void> =>
  writes.withPermits(1)(
    Effect.gen(function* () {
      const records = yield* recordsOf(storage, project);
      yield* storage.set(key(project), encodeStore({ records: advance(records, project, event) }));
    }),
  );

const recordOnce = (
  storage: Plugin.Context["storage"] | undefined,
  project: string,
  session: Session.ID,
  change: Change,
  checkID: string,
  cue?: boolean,
): Effect.Effect<boolean> => {
  if (storage === undefined) return Effect.succeed(true);
  const event: Observed = {
    session,
    changes: [change],
    ...(cue === undefined ? {} : { cue }),
  };
  return writes.withPermits(1)(
    Effect.gen(function* () {
      const raw = yield* storage.get(checksKey(project));
      const ids = Option.getOrUndefined(decodeChecks(raw))?.ids ?? [];
      if (ids.includes(checkID)) return false;
      const records = yield* recordsOf(storage, project);
      yield* storage.set(key(project), encodeStore({ records: advance(records, project, event) }));
      yield* storage.set(
        checksKey(project),
        encodeChecks({ ids: [...ids, checkID].slice(-CHECK_CAP) }),
      );
      return true;
    }),
  );
};

export const recordCheckOnce = (
  storage: Plugin.Context["storage"] | undefined,
  project: string,
  session: Session.ID,
  measured: { readonly delta: number; readonly testGate?: number; readonly coversSession: boolean },
  checkID: string,
  cue?: boolean,
): Effect.Effect<boolean> =>
  recordOnce(
    storage,
    project,
    session,
    {
      kind: "check",
      delta: measured.delta,
      ...(measured.testGate === undefined ? {} : { testGate: measured.testGate }),
      coversSession: measured.coversSession,
    },
    checkID,
    cue,
  );

export const recordPackOnce = (
  storage: Plugin.Context["storage"] | undefined,
  project: string,
  session: Session.ID,
  checkID: string,
  cue?: boolean,
): Effect.Effect<boolean> => recordOnce(storage, project, session, { kind: "pack" }, checkID, cue);

const SearchInput = Schema.Struct({
  query: Schema.optional(Schema.String),
  pattern: Schema.optional(Schema.String),
  expand: Schema.optional(Schema.String),
  impact: Schema.optional(Schema.String),
  uses: Schema.optional(Schema.String),
  around: Schema.optional(Schema.String),
  at: Schema.optional(Schema.String),
  queries: Schema.optional(
    Schema.Array(Schema.Struct({ verb: Schema.String, arg: Schema.String })),
  ),
});

const SearchAnswer = Schema.Struct({
  status: Schema.Literals(["answered", "empty", "partial", "absent", "refused"]),
});

const decodeSearchInput = Schema.decodeUnknownOption(SearchInput);
const decodeSearchAnswer = Schema.decodeUnknownOption(SearchAnswer);

const outputOf = (event: ToolAfter): unknown =>
  event.status === "completed" ? event.result.output : undefined;

const shellTextOf = (event: Extract<ToolAfter, { readonly status: "completed" }>): string => {
  const out = event.result.output;
  if (typeof out === "string" && out !== "") return out;
  if (typeof out === "object" && out !== null) {
    if ("output" in out && typeof out.output === "string" && out.output !== "") return out.output;
    if ("stdout" in out && typeof out.stdout === "string" && out.stdout !== "") return out.stdout;
  }
  const content = event.result.content;
  if (typeof content === "string" && content !== "") return content;
  if (Array.isArray(content)) {
    return content
      .flatMap((part) =>
        typeof part === "object" && part !== null && "text" in part && typeof part.text === "string"
          ? [part.text]
          : [],
      )
      .join("\n");
  }
  return "";
};

const readSearch = (event: ToolAfter): Observation | undefined => {
  const answer = Option.getOrUndefined(decodeSearchAnswer(outputOf(event)));
  if (answer === undefined) return undefined;
  const input = Option.getOrUndefined(decodeSearchInput(event.input));
  const text =
    input?.expand ??
    input?.pattern ??
    input?.query ??
    input?.impact ??
    input?.uses ??
    input?.around ??
    input?.at ??
    input?.queries?.map((query) => `${query.verb}:${query.arg}`).join("\n") ??
    "";
  return {
    ask: { surface: "complete", text, outcome: answer.status },
    change: { kind: "search", outcome: answer.status },
  };
};

const readMutate = (event: ToolAfter, root: string): Observation | undefined => {
  const ask = mutateAsk(event.input, event.tool);
  if (ask === undefined || !ask.code || scope(root, ask.path) === undefined) return undefined;
  return { change: { kind: "edit" } };
};

const readEvent = (event: ToolAfter, root: string): Observation | undefined => {
  if (event.status !== "completed") return undefined;
  switch (event.tool) {
    case "spectre_search":
      return readSearch(event);
    case "shell": {
      const ask = shellAsk(event.input);
      if (ask === undefined || ask.parsed.kind !== "ripwire") return undefined;
      return { change: { kind: "ripwire", lookup: ask.parsed.lookup } };
    }
    case "read": {
      const ask = readAsk(event.input, root);
      if (ask === undefined || !ask.code || !ask.insideRoot) return undefined;
      return { change: { kind: "read" } };
    }
    case "edit":
    case "write":
      return readMutate(event, root);
    case "subagent": {
      const ask = subagentAsk(event.input, outputOf(event));
      if (ask === undefined || ask.agent === "nocturna" || ask.agent === "sicko") return undefined;
      // A stock child never writes a row, so a seed would be a tombstone: it
      // inflates the report's session count and takes a slot at the cap.
      const seed = ask.agent !== undefined && isSpectre(ask.agent);
      return {
        change: { kind: "spawn" },
        ask,
        ...(seed ? { child: Session.ID.make(ask.child) } : {}),
      };
    }
    default:
      return undefined;
  }
};

const probeHealth = (): Effect.Effect<Health, never, Search | Process> =>
  Effect.gen(function* () {
    const svc = yield* Search;
    const outcome = yield* Effect.result(svc.probe());
    return outcome._tag === "Success"
      ? outcome.success
      : ({ kind: "absent", why: "probe-failed" } satisfies Health);
  });

const writeChanges = (
  ctx: Plugin.Context,
  session: Session.ID,
  changes: ReadonlyArray<Change>,
  child?: Session.ID,
): Effect.Effect<void> => {
  if (changes.length === 0) return Effect.void;
  const cue = cueFor(ctx, session);
  return write(ctx.storage, ctx.location.project.id, {
    session,
    changes,
    ...(child === undefined ? {} : { child }),
    ...(cue === undefined ? {} : { cue }),
  });
};

interface ObserveContext {
  readonly root: string;
  readonly health: Health;
  readonly shuntChange?: Change;
}

const applyObservation = (
  ctx: Plugin.Context,
  event: ToolAfter,
  observation: Observation,
  health: Extract<Health, { readonly kind: "ready" }>,
  base: ReadonlyArray<Change>,
): Effect.Effect<void, never, Search | Process> =>
  Effect.gen(function* () {
    if (
      event.status === "completed" &&
      event.tool === "shell" &&
      observation.change.kind === "ripwire"
    ) {
      const text = shellTextOf(event);
      if (text !== "") {
        yield* recordLegendSeen(ctx, health.binary, event.sessionID, text);
      }
    }

    if (observation.ask !== undefined) {
      const decision = decide(observation.ask, memoryOf(ctx, event.sessionID), envOf(health));
      remember(ctx, event.sessionID, decision.next);
    }

    yield* writeChanges(ctx, event.sessionID, [...base, observation.change], observation.child);

    const memory = memoriesOf(ctx).get(event.sessionID);
    if (memory !== undefined) {
      yield* syncEndOfWork(ctx, event.sessionID, needsEndOfWork(memory, health));
    }
  });

const observe = (
  ctx: Plugin.Context,
  event: ToolAfter,
  context: ObserveContext,
): Effect.Effect<void, never, Search | Process> =>
  Effect.gen(function* () {
    const base: ReadonlyArray<Change> =
      context.shuntChange === undefined ? [] : [context.shuntChange];
    const observation = readEvent(event, context.root);
    if (observation === undefined) {
      yield* writeChanges(ctx, event.sessionID, base);
      yield* syncEndOfWorkFromMemory(ctx, event.sessionID);
      return;
    }
    if (context.health.kind !== "ready") {
      yield* writeChanges(ctx, event.sessionID, base);
      return;
    }
    yield* applyObservation(ctx, event, observation, context.health, base);
  });

const observeFiltered = (
  ctx: Plugin.Context,
  event: ToolAfter,
): Effect.Effect<void, never, Search | Process> =>
  Effect.gen(function* () {
    if (!isShuntAgent(event.agent)) return;
    const sessionScope = yield* sessionScopeOf(ctx, event.sessionID);
    const health = yield* probeHealth();
    const shuntEvent = yield* shuntAfter(ctx, event, health, sessionScope.directory);
    const shuntChange: Change | undefined =
      shuntEvent === undefined ? undefined : { kind: "shunt", ...shuntEvent };
    if (event.tool === "read" && (event.agent !== "spectre" || sessionScope.hasParent)) {
      yield* writeChanges(ctx, event.sessionID, shuntChange === undefined ? [] : [shuntChange]);
      yield* syncEndOfWorkFromMemory(ctx, event.sessionID);
      return;
    }
    yield* observe(ctx, event, {
      root: sessionScope.directory,
      health,
      ...(shuntChange === undefined ? {} : { shuntChange }),
    });
  });

export const attachMeasure = (
  ctx: Plugin.Context,
  context?: Context.Context<Search | Process>,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    yield* ctx.tool.hook("execute.after", (event) =>
      provideSearch(
        ctx,
        context,
        observeFiltered(ctx, event).pipe(Effect.andThen(receiptAfter(ctx, event))),
      ).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("search measurement failed", { cause }).pipe(Effect.asVoid),
        ),
      ),
    );

    yield* Effect.logInfo("Registered search measurement", { trigger: "tool.execute.after" });
  });
