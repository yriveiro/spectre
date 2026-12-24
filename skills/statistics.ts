import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, Option, Schema, type Scope, Semaphore, Stream } from "effect";
import { type SkillStatistics, SpectreRpc } from "#rpc";
import { catchNonInterrupt, guardHook, isPlainRecord } from "./preload";

export const SKILL_STATISTICS_PREFIX = "skills:statistics:v1:";
export const MAX_SEEN_KEYS = 512;
const MAX_SESSION_CACHE = 1024;

export const SkillTriggerCounts = Schema.Struct({
  tool: Schema.Number,
  prompt: Schema.Number,
  direct: Schema.Number,
});
export type SkillTriggerCounts = typeof SkillTriggerCounts.Type;

export const StoredSkill = Schema.Struct({
  id: Schema.String,
  name: Schema.optionalKey(Schema.String),
  counts: SkillTriggerCounts,
});
export type StoredSkill = typeof StoredSkill.Type;

export const StoredSession = Schema.Struct({
  sessionID: Schema.String,
  origin: Schema.Literals(["primary", "subagent"]),
  skills: Schema.Array(StoredSkill),
  seen: Schema.Array(Schema.String),
});
export type StoredSession = typeof StoredSession.Type;

export const SkillStatisticsLedger = Schema.Struct({
  version: Schema.Literals([1]),
  root: Schema.String,
  updatedAt: Schema.Number,
  sessions: Schema.Array(StoredSession),
});
export type SkillStatisticsLedger = typeof SkillStatisticsLedger.Type;

export type SkillTrigger = keyof SkillTriggerCounts;
export type SkillOrigin = "primary" | "subagent";

const decodeLedger = Schema.decodeUnknownOption(SkillStatisticsLedger);
const encodeLedger = Schema.encodeSync(SkillStatisticsLedger);

export const skillStatisticsKey = (root: string): string => `${SKILL_STATISTICS_PREFIX}${root}`;

const emptyLedger = (root: string, at: number): SkillStatisticsLedger => ({
  version: 1,
  root,
  updatedAt: at,
  sessions: [],
});

export const decodeSkillStatisticsLedger = (value: unknown): SkillStatisticsLedger | undefined =>
  Option.getOrUndefined(decodeLedger(value));

const encodeSkillStatisticsLedger = (ledger: SkillStatisticsLedger): Schema.Json =>
  encodeLedger(ledger) as unknown as Schema.Json;

export interface SkillLoadRecord {
  readonly sessionID: string;
  readonly origin: SkillOrigin;
  readonly skillID: string;
  readonly name?: string;
  readonly trigger: SkillTrigger;
  readonly key: string;
}

export const appendSkillLoad = (
  ledger: SkillStatisticsLedger,
  record: SkillLoadRecord,
  at: number,
): { readonly ledger: SkillStatisticsLedger; readonly changed: boolean } => {
  const existing = ledger.sessions.find((one) => one.sessionID === record.sessionID);
  if (existing?.seen.includes(record.key)) {
    return { ledger, changed: false };
  }
  const prior = existing ?? {
    sessionID: record.sessionID,
    origin: record.origin,
    skills: [],
    seen: [],
  };
  const priorSkill = prior.skills.find((one) => one.id === record.skillID);
  const priorCounts = priorSkill?.counts ?? { tool: 0, prompt: 0, direct: 0 };
  const counts: SkillTriggerCounts = {
    ...priorCounts,
    [record.trigger]: priorCounts[record.trigger] + 1,
  };
  const name = record.name !== undefined && record.name.length > 0 ? record.name : priorSkill?.name;
  const skill: StoredSkill = {
    id: record.skillID,
    ...(name === undefined ? {} : { name }),
    counts,
  };
  const skills =
    priorSkill === undefined
      ? [...prior.skills, skill]
      : prior.skills.map((one) => (one.id === record.skillID ? skill : one));
  const seen = [...prior.seen, record.key].slice(-MAX_SEEN_KEYS);
  const session: StoredSession = {
    sessionID: record.sessionID,
    origin: prior.origin,
    skills,
    seen,
  };
  const sessions =
    existing === undefined
      ? [...ledger.sessions, session]
      : ledger.sessions.map((one) => (one.sessionID === record.sessionID ? session : one));
  return {
    ledger: { version: 1, root: ledger.root, updatedAt: at, sessions },
    changed: true,
  };
};

type MutableCounts = { tool: number; prompt: number; direct: number };

export const aggregateSkillStatistics = (ledger: SkillStatisticsLedger): SkillStatistics => {
  const bySkill = new Map<
    string,
    { id: string; name?: string; primary: MutableCounts; subagent: MutableCounts }
  >();
  for (const session of ledger.sessions) {
    for (const skill of session.skills) {
      const existing = bySkill.get(skill.id) ?? {
        id: skill.id,
        primary: { tool: 0, prompt: 0, direct: 0 },
        subagent: { tool: 0, prompt: 0, direct: 0 },
      };
      const bucket = session.origin === "primary" ? existing.primary : existing.subagent;
      bucket.tool += skill.counts.tool;
      bucket.prompt += skill.counts.prompt;
      bucket.direct += skill.counts.direct;
      if (skill.name !== undefined && skill.name.length > 0) existing.name = skill.name;
      bySkill.set(skill.id, existing);
    }
  }
  return {
    root: ledger.root,
    skills: [...bySkill.values()]
      .toSorted((left, right) => left.id.localeCompare(right.id))
      .map((one) => ({
        id: one.id,
        ...(one.name === undefined ? {} : { name: one.name }),
        primary: { ...one.primary },
        subagent: { ...one.subagent },
      })),
  };
};

type Lineage = { readonly root: string; readonly origin: SkillOrigin };

const remember = (cache: Map<string, Lineage>, sessionID: string, lineage: Lineage): void => {
  if (!cache.has(sessionID) && cache.size >= MAX_SESSION_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(sessionID, lineage);
};

const readParent = (
  ctx: Plugin.Context,
  sessionID: string,
): Effect.Effect<{ readonly parentID?: string } | undefined> => {
  const get = ctx.session?.get;
  if (typeof get !== "function") return Effect.succeed(undefined);
  return Effect.result(get({ sessionID: Session.ID.make(sessionID) })).pipe(
    Effect.map((result) =>
      result._tag === "Success"
        ? (result.success as { readonly parentID?: string } | undefined)
        : undefined,
    ),
  );
};

const resolveLineage = (
  ctx: Plugin.Context,
  cache: Map<string, Lineage>,
  sessionID: string,
): Effect.Effect<Lineage> =>
  Effect.gen(function* () {
    const known = cache.get(sessionID);
    if (known !== undefined) return known;
    let current = sessionID;
    let origin: SkillOrigin = "primary";
    const seen = new Set<string>();
    while (!seen.has(current)) {
      seen.add(current);
      const info = yield* readParent(ctx, current);
      const parent = info?.parentID;
      if (parent === undefined || parent.length === 0) break;
      origin = "subagent";
      current = parent;
    }
    const lineage: Lineage = { root: current, origin };
    remember(cache, sessionID, lineage);
    if (current !== sessionID) remember(cache, current, { root: current, origin: "primary" });
    return lineage;
  });

// ctx.storage is process-wide with get, set, remove and scan only, and no compare-and-set.
const writes = Semaphore.makeUnsafe(1);

export const recordSkillLoad = (
  ctx: Plugin.Context,
  cache: Map<string, Lineage>,
  record: Omit<SkillLoadRecord, "origin">,
  notify: (root: string) => Effect.Effect<void>,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const storage = ctx.storage;
    if (typeof storage?.get !== "function" || typeof storage?.set !== "function") return;
    const lineage = yield* resolveLineage(ctx, cache, record.sessionID);
    const at = Date.now();
    const changed = yield* writes.withPermits(1)(
      Effect.gen(function* () {
        const stored = yield* storage.get(skillStatisticsKey(lineage.root));
        const current = decodeSkillStatisticsLedger(stored) ?? emptyLedger(lineage.root, at);
        const next = appendSkillLoad(current, { ...record, origin: lineage.origin }, at);
        if (!next.changed) return false;
        yield* storage.set(
          skillStatisticsKey(lineage.root),
          encodeSkillStatisticsLedger(next.ledger),
        );
        return true;
      }),
    );
    if (changed) yield* notify(lineage.root);
  });

export const readSkillStatistics = (
  ctx: Plugin.Context,
  cache: Map<string, Lineage>,
  sessionID: string,
): Effect.Effect<SkillStatistics> => {
  const empty: SkillStatistics = { root: sessionID, skills: [] };
  return Effect.gen(function* () {
    const lineage = yield* resolveLineage(ctx, cache, sessionID);
    const storage = ctx.storage;
    if (typeof storage?.get !== "function") return { root: lineage.root, skills: [] };
    const stored = yield* storage.get(skillStatisticsKey(lineage.root));
    const ledger = decodeSkillStatisticsLedger(stored);
    return ledger === undefined
      ? { root: lineage.root, skills: [] }
      : aggregateSkillStatistics(ledger);
  }).pipe(
    catchNonInterrupt((cause) =>
      Effect.logWarning("skill statistics read failed", { cause }).pipe(Effect.as(empty)),
    ),
  );
};

const nonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

const promptSkills = (
  value: unknown,
): ReadonlyArray<{ readonly id: string; readonly name?: string }> => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const skills: Array<{ readonly id: string; readonly name?: string }> = [];
  for (const item of value) {
    const fields = isPlainRecord(item) ? item : undefined;
    const id = nonEmptyString(fields?.id);
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const name = nonEmptyString(fields?.name);
    skills.push({ id, ...(name === undefined ? {} : { name }) });
  }
  return skills;
};

export const attachSkillStatistics = (
  ctx: Plugin.Context,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    const storage = ctx.storage;
    if (typeof storage?.get !== "function" || typeof storage?.set !== "function") return;
    const cache = new Map<string, Lineage>();
    const rpc = ctx.rpc;
    const registration =
      typeof rpc?.register === "function"
        ? yield* rpc
            .register(SpectreRpc, {
              skillStatistics: ({ sessionID }) => readSkillStatistics(ctx, cache, sessionID),
            })
            .pipe(
              catchNonInterrupt((cause) =>
                Effect.logWarning("skill statistics RPC registration failed", { cause }).pipe(
                  Effect.as(undefined),
                ),
              ),
            )
        : undefined;
    const notify = (root: string): Effect.Effect<void> =>
      registration === undefined
        ? Effect.void
        : guardHook(
            "skill statistics event failed",
            registration.events.emit("skillStatisticsChanged", { rootSessionID: root }),
          );

    if (typeof ctx.tool?.hook === "function") {
      yield* ctx.tool.hook("execute.after", (event) =>
        guardHook(
          "skill statistics tool hook failed",
          Effect.suspend(() => {
            if (event.tool !== "skill" || event.status !== "completed" || event.codemode)
              return Effect.void;
            const input = isPlainRecord(event.input) ? event.input : undefined;
            const skillID = nonEmptyString(input?.id);
            if (skillID === undefined) return Effect.void;
            const metadata = event.result.metadata;
            const name = isPlainRecord(metadata) ? nonEmptyString(metadata.name) : undefined;
            return recordSkillLoad(
              ctx,
              cache,
              {
                sessionID: event.sessionID,
                skillID,
                ...(name === undefined ? {} : { name }),
                trigger: "tool",
                key: `tool:${event.messageID}:${event.id}`,
              },
              notify,
            );
          }),
        ),
      );
    }

    if (typeof ctx.session?.hook === "function") {
      yield* ctx.session.hook("prompt", (event) =>
        guardHook(
          "skill statistics prompt hook failed",
          Effect.suspend(() => {
            const skills = promptSkills(event.prompt?.skills);
            return Effect.forEach(
              skills,
              (skill) =>
                recordSkillLoad(
                  ctx,
                  cache,
                  {
                    sessionID: event.sessionID,
                    skillID: skill.id,
                    ...(skill.name === undefined ? {} : { name: skill.name }),
                    trigger: "prompt",
                    key: `prompt:${event.messageID}:${skill.id}`,
                  },
                  notify,
                ),
              { discard: true },
            );
          }),
        ),
      );
    }

    if (typeof ctx.event?.subscribe === "function") {
      yield* ctx.event.subscribe({ types: ["session.skill.activated"] }).pipe(
        Stream.runForEach((event) =>
          guardHook(
            "skill statistics activation failed",
            Effect.suspend(() => {
              const envelope = isPlainRecord(event)
                ? (event as unknown as Record<string, unknown>)
                : undefined;
              const data = isPlainRecord(envelope?.data) ? envelope.data : undefined;
              const sessionID =
                nonEmptyString(data?.sessionID) ?? nonEmptyString(envelope?.sessionID);
              const skillID = nonEmptyString(data?.id);
              if (sessionID === undefined || skillID === undefined) return Effect.void;
              const eventID =
                nonEmptyString(envelope?.id) ??
                (typeof envelope?.created === "number" ? String(envelope.created) : undefined);
              if (eventID === undefined) return Effect.void;
              const name = nonEmptyString(data?.name);
              return recordSkillLoad(
                ctx,
                cache,
                {
                  sessionID,
                  skillID,
                  ...(name === undefined ? {} : { name }),
                  trigger: "direct",
                  key: `direct:${eventID}`,
                },
                notify,
              );
            }),
          ),
        ),
        catchNonInterrupt((cause) =>
          Effect.logWarning("skill statistics event stream failed", { cause }).pipe(Effect.asVoid),
        ),
        Effect.forkScoped({ startImmediately: true }),
        Effect.asVoid,
      );
    }
  });
