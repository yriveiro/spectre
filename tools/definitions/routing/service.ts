import { Model, type Plugin, Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer } from "effect";
import { Process } from "#tools/process";
import { agentIds } from "../../../agents";
import { candidates, known, ladder } from "./catalogue";
import { check } from "./check";
import type {
  JudgedValue,
  NotThis,
  Page,
  Profile as ProfileRow,
  RoutingInput,
  RowValue,
  Spent,
  StarterProfile,
} from "./contract";
import { clampEffort, effortOf } from "./effort";
import { configFacts, hostCatalogue, sessionState } from "./host";
import { jevJudge, sessionJudge } from "./jev";
import { type Judge, surface, type Verdict } from "./judge";
import { decode, type Loaded, load } from "./load";
import {
  FILE_NAME,
  fileExists,
  type HostFacts,
  inheritedConfigPath,
  readText,
  writePath,
} from "./locate";
import { mechanicalShellMetrics } from "./metrics";
import { crosscheckOf, priorityOf } from "./order";
import { decide } from "./policy";
import { resolve } from "./resolve";
import { costPair, outputRungs, rowShell } from "./rows";
import {
  type Candidate,
  DEFAULT_AGENT,
  DEFAULT_PROFILES,
  type Excluded as ExcludedRow,
  type File,
  type Known,
  type Pick as ModelPick,
  modelNames,
  type Resolution,
  type SettledProfile,
  type Tables,
} from "./types";
import { proposeAlias, writeConfig } from "./write";
export type ToolCall = Pick<Tool.Context, "sessionID" | "agent" | "messageID" | "id">;

export interface RoutingInterface {
  readonly resolve: (
    input: RoutingInput,
    call: ToolCall,
  ) => Effect.Effect<Page, Tool.Error, Process>;
  readonly tables: (directory: string, facts?: HostFacts) => Effect.Effect<Loaded, never, Process>;
  readonly dictionaryPath: (directory: string) => Effect.Effect<string | undefined, never, Process>;
  readonly catalogue: () => Effect.Effect<
    { readonly models: ReadonlyArray<Model.Info>; readonly problem: string | undefined },
    never,
    never
  >;
}

export class Routing extends Context.Service<Routing, RoutingInterface>()("spectre/Routing") {}

const rows = (
  record: Readonly<Record<string, string | null>> | undefined,
  priority: ReadonlyArray<string> | undefined,
): ReadonlyArray<RowValue> => {
  const models = Object.fromEntries(
    Object.entries(record ?? {}).flatMap(([name, model]) =>
      model === null ? [] : [[name, model]],
    ),
  );
  return priorityOf(models, priority).ranked.map((one) =>
    rowShell(one.alias, one.ref, one.priority),
  );
};

const starterProfiles = (
  record: Readonly<Record<string, { readonly effort?: string | undefined } | null>> | undefined,
): ReadonlyArray<typeof StarterProfile.Type> =>
  Object.entries(record ?? {}).flatMap(([name, entry]) =>
    entry === null
      ? []
      : [{ name, ...(entry.effort === undefined ? {} : { effort: entry.effort }) }],
  );

const spendRef = (one: ModelPick): string =>
  one.rung === undefined || one.ref.includes("#") ? one.ref : `${one.ref}#${one.rung}`;

const spent = (one: ModelPick): typeof Spent.Type => ({
  ref: spendRef(one),
  ...(one.rung === undefined ? {} : { rung: one.rung }),
  pinned: one.pinned,
  steppedUp: one.steppedUp,
  ...(one.below === undefined ? {} : { below: one.below }),
  ...(one.family === undefined ? {} : { family: one.family }),
  rungs: outputRungs(one.rungs),
  cost: costPair(one.costInput, one.costOutput),
});

const notThis = (one: ExcludedRow): typeof NotThis.Type => ({
  name: one.alias,
  ref: one.ref,
  reason: one.reason,
  rungs: outputRungs(one.rungs),
  ...(one.reaches === undefined ? {} : { reaches: one.reaches }),
});

const skipped = (reason: string): JudgedValue => ({ status: "skipped", reason });

const text = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

const criteria = (profiles: Tables["profiles"]): Record<string, string> =>
  Object.fromEntries(
    surface(profiles)
      .filter((one) => profiles[one.profile]?.enabled !== false && one.text !== "")
      .map((one) => [one.profile, one.text]),
  );

const NO_MATCH_PROBLEM =
  'profiles: no enabled profile states a "match" line, so the judge has no profile to choose. Add a "match" line to at least one enabled profile.';

const needsMatchProblem = (
  input: { readonly profile?: string | undefined; readonly task?: string | undefined },
  profiles: Tables["profiles"],
): boolean =>
  input.profile === undefined &&
  input.task !== undefined &&
  Object.keys(criteria(profiles)).length === 0;

const sessionShown = (
  profiles: Readonly<Record<string, SettledProfile>>,
  candidate: Candidate,
): ReadonlyArray<typeof ProfileRow.Type> =>
  Object.entries(profiles).flatMap(([name, entry]) => {
    const one = resolve(
      name,
      { ...entry, effort: entry.effort ?? "none" },
      [candidate],
      DEFAULT_AGENT,
      [],
    );
    return one.resolution === undefined
      ? []
      : [toProfileRow(name, entry.match, entry.effort, one.resolution)];
  });

const fallbackWarning = (
  found: { readonly sources: ReadonlyArray<string> },
  ordered: { readonly ranked: ReadonlyArray<unknown> },
): string => {
  const sourceLabel = found.sources.at(-1) ?? FILE_NAME;
  return ordered.ranked.length === 0
    ? `No models configured in ${sourceLabel} — using defaults from current session model.`
    : `No configured models in ${sourceLabel} are available in this session — using defaults from current session model.`;
};

const judgeFor = (ctx: Plugin.Context, tables: Tables, call: ToolCall): Judge => {
  const settings = tables.judge;
  const choices = criteria(tables.profiles);
  if (settings?.model !== undefined && settings.model !== "")
    return jevJudge(
      { model: settings.model, timeout: settings.timeout },
      choices,
      ctx.experimental.generate.decisions,
    );
  return sessionJudge({ timeout: settings?.timeout }, choices, (prompt) =>
    ctx.session.generate({ sessionID: call.sessionID, prompt }),
  );
};

const ask = (judge: Judge, task: string): Effect.Effect<JudgedValue, Tool.Error> =>
  Effect.gen(function* () {
    const verdict = yield* judge.judge(task).pipe(
      Effect.catchDefect(
        (cause): Effect.Effect<Verdict> =>
          Effect.succeed({
            kind: "quiet",
            why: `The judge stopped with an error: ${text(cause)}`,
            failure: true,
          }),
      ),
    );
    if (verdict.kind === "quiet") {
      if (verdict.failure === true)
        return yield* Effect.fail(
          new Tool.Error({
            message: `The judge failed: ${verdict.why}`,
          }),
        );
      return yield* Effect.fail(
        new Tool.Error({
          message: `Unroutable task: ${verdict.why} Restate the task so it names a kind of work, or pass profile with a configured profile name.`,
        }),
      );
    }
    return {
      status: "used",
      profile: verdict.profile,
      ...(verdict.confidence === undefined ? {} : { confidence: verdict.confidence }),
      ...(verdict.alternatives === undefined || verdict.alternatives.length === 0
        ? {}
        : { alternatives: [...verdict.alternatives] }),
    };
  });

const failed = (
  lines: ReadonlyArray<string>,
  models?: ReadonlyArray<RowValue>,
  crosscheck?: ReadonlyArray<RowValue>,
): { output: Page } => ({
  output: {
    status: "problems",
    problems: lines.join("\n"),
    ...(models === undefined ? {} : { models }),
    ...(crosscheck === undefined ? {} : { crosscheck }),
  },
});

const STARTER_PATH = `${import.meta.dir}/../../../spectre.default.json`;

const starter = Effect.fn("spectre.routing.starter")(function* () {
  if (!(yield* fileExists(STARTER_PATH)))
    return { problem: `${STARTER_PATH}: the starter set is missing` };
  return decode(STARTER_PATH, yield* readText(STARTER_PATH));
});

const written = (path: string, config: File): Effect.Effect<string | undefined, Tool.Error> =>
  writeConfig(path, config).pipe(
    Effect.map(() => undefined),
    Effect.catchTag("Routing.DecodeRefused", (failure) => Effect.succeed(failure.message)),
  );

const answer = (
  mode: "accepted" | "declined",
  path: string,
): Effect.Effect<string | undefined, Tool.Error> =>
  Effect.gen(function* () {
    if (mode === "declined") return yield* written(path, { setup: "declined" });

    const set = yield* starter();
    if (set.problem !== undefined) return set.problem;
    if (set.file === undefined) return `${path}: the starter set could not be read`;
    return yield* written(path, set.file);
  });

const asRow = (one: Candidate, priority: number): RowValue => ({
  ...rowShell(one.alias, one.ref, priority),
  ...(one.model.family === undefined ? {} : { family: one.model.family }),
  rungs: outputRungs(one.model.rungs),
  cost: costPair(one.model.costInput, one.model.costOutput),
});

const toProfileRow = (
  name: string,
  match: string | undefined,
  effort: string | undefined,
  resolution: Resolution,
): typeof ProfileRow.Type => ({
  name,
  ...(match === undefined ? {} : { match }),
  ...(effort === undefined ? {} : { effort }),
  agent: resolution.agent,
  model: spent(resolution.primary),
  ...(resolution.crosscheck === undefined ? {} : { crosscheck: spent(resolution.crosscheck) }),
  ...(resolution.crosscheckProblem === undefined
    ? {}
    : { crosscheckProblem: resolution.crosscheckProblem }),
  excluded: resolution.excluded.map(notThis),
});

type JudgePassInput = {
  readonly ctx: Plugin.Context;
  readonly call: ToolCall;
  readonly tables: Tables;
  readonly shown: ReadonlyArray<typeof ProfileRow.Type>;
  readonly kept: ReadonlyArray<Candidate>;
  readonly input: {
    readonly task?: string | undefined;
    readonly profile?: string | undefined;
    readonly setup?: "accepted" | "declined" | undefined;
  };
  readonly clamp?: ((effort: string | undefined) => string | undefined) | undefined;
};

const escalateChoice = (
  args: JudgePassInput,
  judgement: Extract<JudgedValue, { readonly status: "used" }>,
) => {
  const { profile } = judgement;
  const choice = decide(
    { profile, confidence: judgement.confidence, alternatives: judgement.alternatives },
    args.tables.profiles,
    args.tables.judge?.threshold,
  );
  const entry = args.tables.profiles[profile];
  if (choice?.escalated !== true || entry === undefined) return undefined;
  const nextEffort = args.clamp === undefined ? choice.effort : args.clamp(choice.effort);
  const resolved = resolve(
    profile,
    { ...entry, effort: args.clamp === undefined ? nextEffort : (nextEffort ?? "none") },
    args.kept,
    DEFAULT_AGENT,
    args.tables.crosscheck,
  );
  if (resolved.problem !== undefined || resolved.resolution === undefined) return undefined;
  const row = toProfileRow(profile, entry.match, nextEffort, resolved.resolution);
  return {
    table: args.shown.map((item) => (item.name === profile ? row : item)),
    judgement: {
      ...judgement,
      ...(nextEffort !== entry.effort ? { escalated: true, effort: nextEffort } : {}),
      alternatives: choice.alternatives,
    },
  };
};

const judgeAndEscalate = (
  args: JudgePassInput,
): Effect.Effect<
  { readonly table: ReadonlyArray<typeof ProfileRow.Type>; readonly judgement: JudgedValue },
  Tool.Error,
  never
> =>
  Effect.gen(function* () {
    const { profile, task } = args.input;
    if (profile !== undefined) {
      if (args.tables.profiles[profile] === undefined)
        return yield* Effect.fail(
          new Tool.Error({
            message: `profiles.${profile}: the config defines no profile with that name. Pass profile with a configured profile name, or pass task to let the judge choose.`,
          }),
        );
      return {
        table: [...args.shown],
        judgement: skipped("The call names a profile, so the choice is already made."),
      };
    }
    if (task === undefined) {
      if (args.input.setup === "accepted")
        return {
          table: [...args.shown],
          judgement: skipped(
            "The setup answer resolved the starter set, so no profile was judged.",
          ),
        };
      return yield* Effect.fail(
        new Tool.Error({
          message:
            "No task or profile was given. Pass task with the prompt being delegated, or pass profile naming a configured profile. Every prompt to an agent is a task.",
        }),
      );
    }
    const raw = yield* ask(judgeFor(args.ctx, args.tables, args.call), task);
    if (raw.status !== "used") return { table: [...args.shown], judgement: raw };
    const escalated = escalateChoice(args, raw);
    const base = escalated?.judgement ?? raw;
    const table = escalated?.table ?? [...args.shown];
    const alternatives = (base.alternatives ?? []).filter((one) => one.profile !== base.profile);
    return { table, judgement: { ...base, alternatives } };
  });

const ALIAS = /^[a-z0-9][a-z0-9-]*$/;

const sessionCandidate = (
  models: ReadonlyArray<Model.Info>,
  modelRef: string,
): Candidate | undefined => {
  const foundModel = models
    .map(known)
    .find(
      (one) =>
        `${one.providerID}/${one.id}` === modelRef &&
        one.enabled &&
        one.status !== "deprecated" &&
        one.tools,
    );
  if (foundModel === undefined) return undefined;
  const alias = proposeAlias(foundModel, []);
  return candidates([{ alias, ref: modelRef, pinned: undefined }], [foundModel]).kept[0];
};

const isAllowlistEntryFallbackEligible = (
  entry: { readonly alias: string; readonly ref: string },
  catalogue: ReadonlyArray<Known>,
): boolean => {
  if (!ALIAS.test(entry.alias)) return false;
  let parsed: Model.Ref;
  try {
    parsed = Model.Ref.parse(entry.ref);
  } catch {
    return false;
  }
  const foundModel = catalogue.find(
    (one) => one.providerID === parsed.providerID && one.id === parsed.id,
  );
  return !(foundModel?.enabled && foundModel.status !== "deprecated" && foundModel.tools);
};

const isProfileStructurallyValid = (
  entry: SettledProfile,
  models: Tables["models"],
  catalogue: ReadonlyArray<Model.Info>,
  spectreAgents: ReadonlyArray<string>,
): boolean => {
  if (!spectreAgents.includes(entry.agent ?? DEFAULT_AGENT)) return false;
  const pinned = entry.model ?? [];
  if (entry.effort === undefined && pinned.length === 0) return false;
  if (
    entry.effort !== undefined &&
    effortOf(entry.effort).kind !== "known" &&
    !catalogue.some((one) => one.variants.some((variant) => variant.id === entry.effort))
  ) {
    return false;
  }
  return (
    pinned.every((alias) => alias in models) &&
    modelNames(entry.crosscheck?.model).every((alias) => alias in models)
  );
};

const resolveSessionDefaults = (args: {
  readonly ctx: Plugin.Context;
  readonly call: ToolCall;
  readonly listedModels?: ReadonlyArray<Model.Info> | undefined;
  readonly modelRef: string | undefined;
  readonly tables: Tables;
  readonly baseProfiles?: Readonly<Record<string, SettledProfile>> | undefined;
  readonly sources: ReadonlyArray<string>;
  readonly warning: string;
  readonly input: {
    readonly setup?: "accepted" | "declined" | undefined;
    readonly task?: string | undefined;
    readonly profile?: string | undefined;
  };
}): Effect.Effect<{ readonly output: Page } | undefined, Tool.Error, never> =>
  Effect.gen(function* () {
    if (args.modelRef === undefined) return undefined;
    const models = args.listedModels ?? (yield* hostCatalogue(args.ctx)).models;
    const candidate = sessionCandidate(models, args.modelRef);
    if (candidate === undefined) return undefined;
    const modelLadder = ladder(candidate.model);
    const clamp = (effort: string | undefined) => clampEffort(modelLadder, effort);
    const profiles: Readonly<Record<string, SettledProfile>> = Object.fromEntries(
      Object.entries(args.baseProfiles ?? DEFAULT_PROFILES).map(([name, entry]) => [
        name,
        { ...entry, model: undefined, crosscheck: undefined, effort: clamp(entry.effort) },
      ]),
    );
    const defaultShown = sessionShown(profiles, candidate);
    if (needsMatchProblem(args.input, profiles))
      return failed([NO_MATCH_PROBLEM], [asRow(candidate, 1)], []);
    const { table, judgement } = yield* judgeAndEscalate({
      ctx: args.ctx,
      call: args.call,
      tables: { ...args.tables, crosscheck: [], profiles },
      shown: defaultShown,
      kept: [candidate],
      input: args.input,
      clamp,
    });
    return {
      output: {
        status: "resolved" as const,
        profiles:
          args.input.profile === undefined
            ? table
            : table.filter((one) => one.name === args.input.profile),
        models: [asRow(candidate, 1)],
        crosscheck: [],
        sources: [...args.sources],
        asked: args.input.profile === undefined ? [] : [args.input.profile],
        judge: judgement,
        metrics: mechanicalShellMetrics(),
        warnings: [args.warning],
      },
    };
  });

const resolveConfiguredFallback = (args: {
  readonly ctx: Plugin.Context;
  readonly call: ToolCall;
  readonly modelRef: string | undefined;
  readonly input: {
    readonly setup?: "accepted" | "declined" | undefined;
    readonly task?: string | undefined;
    readonly profile?: string | undefined;
  };
  readonly found: {
    readonly tables: Tables;
    readonly sources: ReadonlyArray<string>;
    readonly problems: ReadonlyArray<string>;
    readonly configuredProfiles: boolean;
  };
  readonly listed: {
    readonly models: ReadonlyArray<Model.Info>;
    readonly problem: string | undefined;
  };
  readonly ordered: {
    readonly ranked: ReadonlyArray<{ readonly alias: string; readonly ref: string }>;
    readonly problems: ReadonlyArray<string>;
  };
  readonly crosscheckProblems: ReadonlyArray<string>;
  readonly normalizedCatalogue: ReadonlyArray<Known>;
  readonly keptCount: number;
}): Effect.Effect<{ readonly output: Page } | undefined, Tool.Error, never> => {
  const { found, listed, ordered } = args;
  const profileEntries = found.configuredProfiles ? Object.values(found.tables.profiles) : [];
  const eligible =
    args.input.setup === undefined &&
    args.keptCount === 0 &&
    found.problems.length === 0 &&
    listed.problem === undefined &&
    ordered.problems.length === 0 &&
    args.crosscheckProblems.length === 0 &&
    ordered.ranked.every((entry) =>
      isAllowlistEntryFallbackEligible(entry, args.normalizedCatalogue),
    ) &&
    profileEntries.every((entry) =>
      isProfileStructurallyValid(entry, found.tables.models, listed.models, agentIds),
    );
  if (!eligible) return Effect.succeed(undefined);
  return resolveSessionDefaults({
    ctx: args.ctx,
    call: args.call,
    listedModels: listed.models,
    modelRef: args.modelRef,
    tables: found.tables,
    baseProfiles:
      Object.keys(found.tables.profiles).length > 0 ? found.tables.profiles : DEFAULT_PROFILES,
    sources: found.sources,
    warning: fallbackWarning(found, ordered),
    input: args.input,
  });
};

type SetupInput = {
  readonly setup?: "accepted" | "declined" | undefined;
  readonly task?: string | undefined;
  readonly profile?: string | undefined;
};

type SetupOutcome =
  | { readonly kind: "done"; readonly result: { output: Page } }
  | {
      readonly kind: "next";
      readonly found: Loaded;
      readonly directory: string;
      readonly path: string;
      readonly modelRef: string | undefined;
    };

const runSetup = (args: {
  readonly ctx: Plugin.Context;
  readonly input: SetupInput;
  readonly call: ToolCall;
}): Effect.Effect<SetupOutcome, Tool.Error, Process> =>
  Effect.gen(function* () {
    const state = yield* sessionState(args.ctx, args.call.sessionID);
    const { directory } = state;
    if (directory === undefined)
      return {
        kind: "done",
        result: failed([
          `the session ${args.call.sessionID} could not be read, so the directory that holds its ${FILE_NAME} is unknown`,
        ]),
      } as const;
    const facts = yield* configFacts(args.ctx, directory);
    const path = yield* writePath(directory, facts);

    if (args.input.setup !== undefined) {
      yield* args.ctx.permission.assert({
        sessionID: args.call.sessionID,
        agent: args.call.agent,
        action: "edit",
        resources: [path],
        source: { type: "tool", messageID: args.call.messageID, id: args.call.id },
      });
      const before = yield* load(directory, facts);
      if (before.sources.length > 0)
        return {
          kind: "done",
          result: failed([
            `${args.input.setup}: routing is already configured by ${before.sources.join(", ")}. Remove that file to set up again.`,
          ]),
        } as const;
      const refused = yield* answer(args.input.setup, path);
      if (refused !== undefined) return { kind: "done", result: failed([refused]) } as const;
    }

    const found = yield* load(directory, facts);

    const unconfigured =
      (yield* inheritedConfigPath(directory, facts)) === undefined &&
      found.tables.setup === undefined &&
      Object.keys(found.tables.models).length === 0 &&
      !found.configuredProfiles;
    if (unconfigured && args.input.setup === undefined) {
      const fallback = yield* resolveSessionDefaults({
        ctx: args.ctx,
        call: args.call,
        modelRef: state.modelRef,
        tables: found.tables,
        sources: [],
        warning: `No ${FILE_NAME} found in ${directory} — using defaults from current session model.`,
        input: args.input,
      });
      if (fallback !== undefined) return { kind: "done", result: fallback } as const;
      const set = yield* starter();
      if (set.problem !== undefined)
        return { kind: "done", result: failed([set.problem]) } as const;
      if (set.file === undefined)
        return {
          kind: "done",
          result: failed([`${path}: the starter set could not be read`]),
        } as const;
      return {
        kind: "done",
        result: {
          output: {
            status: "setup",
            ...(set.file.provider === undefined ? {} : { provider: set.file.provider }),
            models: rows(set.file.models, set.file.priority),
            profiles: starterProfiles(set.file.profiles),
            source: path,
          },
        },
      } as const;
    }

    return { kind: "next", found, directory, path, modelRef: state.modelRef } as const;
  });

type ValidatedOutcome =
  | { readonly kind: "done"; readonly result: { output: Page } }
  | {
      readonly kind: "next";
      readonly found: Loaded;
      readonly kept: ReadonlyArray<Candidate>;
      readonly shown: ReadonlyArray<typeof ProfileRow.Type>;
      readonly modelRows: ReadonlyArray<RowValue>;
      readonly crosscheckRows: ReadonlyArray<RowValue>;
      readonly missingLines: ReadonlyArray<string>;
    };

const validatedTables = (args: {
  readonly ctx: Plugin.Context;
  readonly call: ToolCall;
  readonly input: SetupInput;
  readonly found: Loaded;
  readonly modelRef: string | undefined;
}): Effect.Effect<ValidatedOutcome, Tool.Error, Process> =>
  Effect.gen(function* () {
    if (args.found.tables.setup !== undefined)
      return {
        kind: "done",
        result: {
          output: {
            status: "declined",
            source: args.found.tables.setup.from,
          },
        },
      } as const;

    const listed = yield* hostCatalogue(args.ctx);
    const ordered = priorityOf(args.found.tables.models, args.found.tables.priority);
    const allowed = ordered.ranked.map((one) => ({
      alias: one.alias,
      ref: one.ref,
      pinned: undefined,
    }));
    const crosscheckOrder = crosscheckOf(
      args.found.tables.models,
      args.found.tables.crosscheck,
      ordered.ranked.map((one) => one.alias),
    );
    const normalizedCatalogue = listed.models.map(known);
    const kept = candidates(allowed, normalizedCatalogue);

    const configuredFallback = yield* resolveConfiguredFallback({
      ctx: args.ctx,
      call: args.call,
      modelRef: args.modelRef,
      input: args.input,
      found: args.found,
      listed,
      ordered,
      crosscheckProblems: crosscheckOrder.problems,
      normalizedCatalogue,
      keptCount: kept.kept.length,
    });
    if (configuredFallback !== undefined)
      return { kind: "done", result: configuredFallback } as const;

    const validAliases = new Set(kept.kept.map((one) => one.alias));
    const knownTables = {
      ...args.found.tables,
      models: Object.fromEntries(
        Object.entries(args.found.tables.models).filter(([alias]) => validAliases.has(alias)),
      ),
      ...(args.found.tables.priority === undefined
        ? {}
        : {
            priority: args.found.tables.priority.filter(
              (alias) => validAliases.has(alias) || !Object.hasOwn(args.found.tables.models, alias),
            ),
          }),
      ...(args.found.tables.crosscheck === undefined
        ? {}
        : { crosscheck: args.found.tables.crosscheck.filter((alias) => validAliases.has(alias)) }),
    };
    const checked = check(
      args.found.configuredProfiles ? knownTables : { ...knownTables, profiles: {} },
      listed.models,
      DEFAULT_AGENT,
      agentIds,
    );
    const rankOf = new Map(ordered.ranked.map((one) => [one.alias, one.priority]));

    const modelRows = kept.kept.map((one) => asRow(one, rankOf.get(one.alias) ?? 0));
    const byAlias = new Map(kept.kept.map((one) => [one.alias, one]));
    const crosscheckRows = crosscheckOrder.listed.flatMap((alias) => {
      const one = byAlias.get(alias);
      return one === undefined ? [] : [asRow(one, rankOf.get(alias) ?? 0)];
    });

    const modelsValid =
      args.found.problems.length === 0 &&
      listed.problem === undefined &&
      ordered.problems.length === 0 &&
      kept.kept.length > 0;
    const crosscheckValid = modelsValid && crosscheckOrder.problems.length === 0;
    const failedWithOrder = (lines: ReadonlyArray<string>): { output: Page } =>
      failed(
        lines,
        modelsValid ? modelRows : undefined,
        crosscheckValid ? crosscheckRows : undefined,
      );

    const missingLines = kept.missing.map((one) => `models.${one.alias}: ${one.reason}`);
    const lines = [...args.found.problems];
    if (listed.problem !== undefined) lines.push(listed.problem);
    lines.push(...crosscheckOrder.problems, ...checked.problems);
    if (allowed.length === 0) lines.push(`${FILE_NAME}: models is empty, so no model routes`);
    if (kept.kept.length === 0) lines.push(...missingLines);
    const deduped = [...new Set(lines)];
    if (deduped.length > 0) return { kind: "done", result: failedWithOrder(deduped) } as const;

    const shown: Array<typeof ProfileRow.Type> = [];
    const profileProblems: Array<string> = [];
    for (const [name, entry] of Object.entries(args.found.tables.profiles)) {
      const one = resolve(name, entry, kept.kept, DEFAULT_AGENT, args.found.tables.crosscheck);
      if (one.problem !== undefined) {
        profileProblems.push(one.problem);
        continue;
      }
      if (one.resolution === undefined) continue;
      shown.push(toProfileRow(name, entry.match, entry.effort, one.resolution));
    }
    if (args.found.configuredProfiles || shown.length === 0) lines.push(...profileProblems);
    if (lines.length > 0) return { kind: "done", result: failedWithOrder(lines) } as const;

    return {
      kind: "next",
      found: args.found,
      kept: kept.kept,
      shown,
      modelRows,
      crosscheckRows,
      missingLines,
    } as const;
  });

const runResolve = (ctx: Plugin.Context) =>
  Effect.fn("spectre.routing.resolve")(function* (input: RoutingInput, call: ToolCall) {
    if (input.profile === undefined && input.task === undefined && input.setup === undefined)
      return yield* Effect.fail(
        new Tool.Error({
          message:
            "No task or profile was given. Pass task with the prompt being delegated, or pass profile naming a configured profile. Every prompt to an agent is a task.",
        }),
      );
    const setup = yield* runSetup({ ctx, input, call });
    if (setup.kind === "done") return setup.result.output;

    const validated = yield* validatedTables({
      ctx,
      call,
      input,
      found: setup.found,
      modelRef: setup.modelRef,
    });
    if (validated.kind === "done") return validated.result.output;

    if (needsMatchProblem(input, validated.found.tables.profiles))
      return failed([NO_MATCH_PROBLEM], validated.modelRows, validated.crosscheckRows).output;

    const { table, judgement } = yield* judgeAndEscalate({
      ctx,
      call,
      tables: validated.found.tables,
      shown: validated.shown,
      kept: validated.kept,
      input,
    });

    const warnings = [...new Set([...validated.missingLines, ...validated.found.notices])];

    return {
      status: "resolved",
      profiles:
        input.profile === undefined ? table : table.filter((one) => one.name === input.profile),
      models: validated.modelRows,
      crosscheck: validated.crosscheckRows,
      sources: [...validated.found.sources],
      asked: input.profile === undefined ? [] : [input.profile],
      judge: judgement,
      metrics: mechanicalShellMetrics(),
      ...(warnings.length === 0 ? {} : { warnings }),
    } satisfies Page;
  });

const layerFor = (ctx: Plugin.Context) =>
  Layer.succeed(Routing)({
    resolve: (input, call) => runResolve(ctx)(input, call),
    tables: (directory, facts) => load(directory, facts),
    dictionaryPath: (directory) =>
      Effect.gen(function* () {
        const facts = yield* configFacts(ctx, directory);
        const configured = yield* load(directory, facts);
        return configured.tables.dictionary?.path;
      }),
    catalogue: () =>
      typeof ctx.model?.list !== "function"
        ? Effect.succeed({
            models: [] as ReadonlyArray<Model.Info>,
            problem: "the model catalogue could not be read, so no model was checked",
          })
        : hostCatalogue(ctx),
  });

export const appLayer = (ctx: Plugin.Context) => Layer.mergeAll(layerFor(ctx), Process.layer);
