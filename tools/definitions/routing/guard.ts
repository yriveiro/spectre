import { type Model, type Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect, Layer } from "effect";
import type { Process } from "#tools/process";
import { orUndefined } from "#tools/result";
import { memoIn } from "#tools/scoped";
import { agentIds } from "../../../agents";
import {
  type ClaimChoiceResult,
  claimChoice,
  PROFILE_ATTACHMENT_KEY,
  type ProfileAttachment,
  profileAttachmentsOf,
} from "./attachment";
import { known } from "./catalogue";
import {
  advanceDrift,
  classifyShellMechanical,
  DELEGATION_KEY,
  type DriftSignal,
  emptyDriftState,
  type MutableContextMessage,
  shapeEscalationMessages,
  type TurnDriftState,
} from "./delegation";
import { configFacts } from "./host";
import * as shellMetrics from "./metrics";
import { appLayer, Routing, type RoutingInterface } from "./service";
import type { Known, Tables } from "./types";
export const SUBAGENT_MODEL_DESCRIPTION =
  "Pass the exact model.ref returned by tools.spectre.routing in execute on new spawns; each new spawn must claim an attached routed profile matching agent and model exactly. Omit model when resuming an existing sessionID to keep the child's profile attachment, or pass a newly routed model.ref when switching deliberately.";

const isResumeInput = (sessionID: unknown): boolean =>
  typeof sessionID === "string"
    ? sessionID.trim() !== ""
    : sessionID !== undefined && sessionID !== null;

const matchesAllowedEntry = (rawModel: string, allowedEntry: string): boolean => {
  const hash = allowedEntry.indexOf("#");
  if (hash !== -1) return rawModel === allowedEntry;
  return rawModel.split("#")[0] === allowedEntry;
};

const CROSS_FAMILY_REVIEW_RE =
  /\b(crosscheck|cross-check|second opinion|interrogate|adversarial review)\b/i;

const YUBIKEY_OTP_RE = /^c{2,12}[cbdefghijklnrtuv]{10,60}$/i;

export const YUBIKEY_OTP_NOTE =
  "[spectre:yubikey-otp-ignored] Accidental YubiKey OTP input detected; reply with 'Ignored accidental YubiKey touch.' and take no action.";

const findSpendableKnown = (
  catalogue: ReadonlyArray<Known>,
  modelRef: string,
): Known | undefined => {
  const [base, variant] = modelRef.split("#", 2);
  const hit = catalogue.find((row) => `${row.providerID}/${row.id}` === base);
  if (hit === undefined || !hit.enabled || hit.status === "deprecated" || !hit.tools) {
    return undefined;
  }
  return variant === undefined || hit.rungs.includes(variant) ? hit : undefined;
};

const anySpendableInCatalogue = (
  allowedModels: ReadonlyArray<string>,
  models: ReadonlyArray<Model.Info>,
): boolean => {
  const catalogue = models.map(known);
  return allowedModels.some((entry) => findSpendableKnown(catalogue, entry) !== undefined);
};

const pickDifferentFamilyModel = (
  modelsTable: Readonly<Record<string, string>>,
  crosscheckOrder: ReadonlyArray<string> | undefined,
  catalogue: ReadonlyArray<Known>,
  parentFamily: string,
): { readonly alias: string; readonly entry: string; readonly family: string } | undefined => {
  const spendable: Array<{
    readonly alias: string;
    readonly entry: string;
    readonly family: string;
  }> = [];
  for (const [alias, entry] of Object.entries(modelsTable)) {
    const found = findSpendableKnown(catalogue, entry);
    if (found?.family !== undefined) {
      spendable.push({ alias, entry, family: found.family });
    }
  }
  if (new Set(spendable.map((one) => one.family)).size < 2) return undefined;

  for (const alias of crosscheckOrder ?? []) {
    const match = spendable.find((one) => one.alias === alias && one.family !== parentFamily);
    if (match !== undefined) return match;
  }
  return spendable.find((one) => one.family !== parentFamily);
};

const checkCrossFamilyReview = (
  routingSvc: RoutingInterface,
  args: {
    readonly agent: string;
    readonly description: unknown;
    readonly rawModel: string;
    readonly parentModel: { readonly providerID: string; readonly id: string } | undefined;
    readonly modelsTable: Readonly<Record<string, string>>;
    readonly crosscheckOrder: ReadonlyArray<string> | undefined;
  },
): Effect.Effect<void, Tool.Error> =>
  Effect.gen(function* () {
    if (args.agent !== "spectre" || args.parentModel === undefined) return;
    if (typeof args.description !== "string" || !CROSS_FAMILY_REVIEW_RE.test(args.description)) {
      return;
    }
    const listed = yield* routingSvc.catalogue();
    if (listed.problem !== undefined) return;

    const catalogue = listed.models.map(known);
    const parentRef = `${args.parentModel.providerID}/${args.parentModel.id}`;
    const parentFamily = findSpendableKnown(catalogue, parentRef)?.family;
    const childFamily = findSpendableKnown(catalogue, args.rawModel)?.family;
    if (parentFamily === undefined || childFamily === undefined || childFamily !== parentFamily) {
      return;
    }

    const alt = pickDifferentFamilyModel(
      args.modelsTable,
      args.crosscheckOrder,
      catalogue,
      parentFamily,
    );
    if (alt === undefined) return;

    yield* Effect.fail(
      new Tool.Error({
        message: `Cross-family review required: "${args.rawModel}" shares family "${childFamily}" with the active session model. Use a different-family crosscheck model from spectre.json such as "${alt.entry}" (alias "${alt.alias}", family "${alt.family}").`,
      }),
    );
  });

const listSpendableCheck = (
  routingSvc: RoutingInterface,
  allowedModels: ReadonlyArray<string>,
): Effect.Effect<boolean> =>
  routingSvc
    .catalogue()
    .pipe(
      Effect.map((listed) =>
        listed.problem !== undefined ? true : anySpendableInCatalogue(allowedModels, listed.models),
      ),
    );

const foreignAgentError = (agent: unknown): Tool.Error =>
  new Tool.Error({
    message: `Agent "${typeof agent === "string" ? agent : String(agent)}" is not a Spectre agent. Call tools.spectre.routing in execute and pass agent: profile.agent. Spectre agents: ${agentIds.join(", ")}.`,
  });

const checkSubagentAgent = (agent: unknown): Effect.Effect<void, Tool.Error> =>
  typeof agent === "string" && agentIds.some((id) => id === agent)
    ? Effect.void
    : Effect.fail(foreignAgentError(agent));

type SessionID = Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"];

type SubagentInput = {
  readonly agent?: unknown;
  readonly sessionID?: unknown;
  readonly model?: unknown;
  readonly description?: unknown;
};

type SubagentCallEvent = {
  readonly tool: string;
  readonly id: string;
  readonly agent: string;
  readonly sessionID: SessionID;
  readonly input: unknown;
};

type StagedAttachment = {
  readonly mode: "new" | "resume";
  readonly attachment: ProfileAttachment;
};

const stagedByContext = new WeakMap<Plugin.Context, Map<string, StagedAttachment>>();

const ATTACHMENT_REQUIREMENT =
  "Every subagent spawn must carry an attached routed profile: call tools.spectre.routing in execute and pass agent: profile.agent with model: profile.model.ref or profile.crosscheck.ref exactly.";

const attachmentError = (state: string): Tool.Error =>
  new Tool.Error({ message: `Forbidden profile attachment: ${state}. ${ATTACHMENT_REQUIREMENT}` });

const claimError = (
  sessionID: string,
  agent: string,
  modelRef: string,
  claim: Exclude<ClaimChoiceResult, { readonly status: "claimed" }>,
): Tool.Error =>
  attachmentError(
    claim.status === "missing"
      ? `no pending routed choice exists for session "${sessionID}" matching agent "${agent}" and model "${modelRef}"`
      : claim.detail,
  );

const modelText = (input: SubagentInput): string =>
  typeof input.model === "string" ? input.model.trim() : "";

const claimAttachment = (
  sessionID: string,
  agent: string,
  rawModel: string,
): Effect.Effect<ProfileAttachment, Tool.Error> =>
  Effect.gen(function* () {
    const claim = claimChoice(sessionID, agent, rawModel);
    if (claim.status === "claimed") return claim.attachment;
    return yield* Effect.fail(claimError(sessionID, agent, rawModel, claim));
  });

const checkResumeAttachment = (
  ctx: Plugin.Context,
  staged: Map<string, StagedAttachment>,
  event: SubagentCallEvent,
  input: SubagentInput,
  agent: string,
): Effect.Effect<void, Tool.Error> =>
  Effect.gen(function* () {
    const childID = typeof input.sessionID === "string" ? input.sessionID : String(input.sessionID);
    const child =
      typeof ctx.session?.get === "function"
        ? yield* orUndefined(ctx.session.get({ sessionID: childID as SessionID }))
        : undefined;
    const current = profileAttachmentsOf(child?.metadata)[0];
    if (current === undefined) {
      return yield* Effect.fail(
        attachmentError(
          `resume of child session "${childID}" has no valid attached routed profile`,
        ),
      );
    }
    const rawModel = modelText(input);
    const switched = agent !== current.agent;
    if (switched && rawModel === "") {
      return yield* Effect.fail(
        attachmentError(
          `resume of child session "${childID}" switches agent from "${current.agent}" to "${agent}" without a model ref`,
        ),
      );
    }
    if (!switched && (rawModel === "" || rawModel === current.ref)) return;
    const attachment = yield* claimAttachment(event.sessionID, agent, rawModel);
    setBounded(staged, event.id, { mode: "resume", attachment });
  });

const checkSpawnModel = (
  ctx: Plugin.Context,
  routingSvc: RoutingInterface,
  event: SubagentCallEvent,
  input: SubagentInput,
  rawModel: string,
): Effect.Effect<void, Tool.Error, Process> =>
  Effect.gen(function* () {
    const session =
      typeof ctx.session?.get === "function"
        ? yield* orUndefined(ctx.session.get({ sessionID: event.sessionID }))
        : undefined;
    const directory = session?.location.directory ?? ctx.location.directory;
    const facts = yield* configFacts(ctx, directory);
    const configured = yield* routingSvc.tables(directory, facts);
    const allowedModels = Object.values(configured.tables.models);
    if (routingUnavailable({ configured, allowedModels })) return;
    if (allowedModels.some((entry) => matchesAllowedEntry(rawModel, entry))) {
      yield* checkCrossFamilyReview(routingSvc, {
        agent: event.agent,
        description: input.description,
        rawModel,
        parentModel: session?.model,
        modelsTable: configured.tables.models,
        crosscheckOrder: configured.tables.crosscheck,
      });
      return;
    }
    const hasSpendable = yield* listSpendableCheck(routingSvc, allowedModels);
    if (!hasSpendable) return;
    return yield* Effect.fail(
      new Tool.Error({
        message: `Model "${rawModel}" is not in spectre.json models allowlist (${allowedModels.join(", ")}). Call tools.spectre.routing in execute and pass profile.model.ref.`,
      }),
    );
  });

const checkSubagentCall = (
  ctx: Plugin.Context,
  event: SubagentCallEvent,
): Effect.Effect<void, Tool.Error, Routing | Process> =>
  Effect.gen(function* () {
    const routingSvc = yield* Routing;
    if (event.tool !== "subagent") return;
    if (!agentIds.some((id) => id === event.agent)) return;
    const input: SubagentInput =
      typeof event.input === "object" && event.input !== null && !Array.isArray(event.input)
        ? (event.input as SubagentInput)
        : {};
    yield* checkSubagentAgent(input.agent);
    const agent = typeof input.agent === "string" ? input.agent : "";
    const staged = memoIn(stagedByContext, ctx, () => new Map<string, StagedAttachment>());
    if (isResumeInput(input.sessionID)) {
      yield* checkResumeAttachment(ctx, staged, event, input, agent);
      return;
    }
    const rawModel = modelText(input);
    if (typeof input.model !== "string" || rawModel === "") {
      return yield* Effect.fail(
        attachmentError(`new subagent spawn for agent "${agent}" has no model ref`),
      );
    }
    yield* checkSpawnModel(ctx, routingSvc, event, input, rawModel);
    const attachment = yield* claimAttachment(event.sessionID, agent, rawModel);
    setBounded(staged, event.id, { mode: "new", attachment });
  });

const MAX_SESSION_CACHE = 256;

interface CachedSession {
  readonly isRoot: boolean;
  readonly directory: string;
}

const setBounded = <V>(map: Map<string, V>, key: string, value: V): void => {
  if (!map.has(key) && map.size >= MAX_SESSION_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
};

const readStringField = (input: unknown, keys: ReadonlyArray<string>): string | undefined => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return undefined;
};

const classifyToolAfter = (tool: string, input: unknown): DriftSignal | undefined => {
  if (tool === "subagent") return { kind: "subagent-called" };
  if (tool === "read") {
    const path = readStringField(input, ["path", "filePath"]);
    return path === undefined ? undefined : { kind: "read-code", path };
  }
  if (tool === "ripgrep" || tool === "glob") {
    const pattern = readStringField(input, ["pattern"]) ?? "";
    const scope = readStringField(input, ["path", "include"]) ?? ".";
    return { kind: "read-code", path: `${tool}:${scope}:${pattern}` };
  }
  if (tool === "edit" || tool === "write") {
    const path = readStringField(input, ["path", "filePath"]);
    return path === undefined ? undefined : { kind: "mutate-file", path };
  }
  if (tool === "shell") {
    const command = readStringField(input, ["command"]);
    return command !== undefined && classifyShellMechanical(command)
      ? { kind: "shell-mechanical" }
      : undefined;
  }
  return undefined;
};

const resolveSessionScope = (
  ctx: Plugin.Context,
  sessionCache: Map<string, CachedSession>,
  sessionID: Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"],
): Effect.Effect<CachedSession | undefined> =>
  Effect.gen(function* () {
    const existing = sessionCache.get(sessionID);
    if (existing !== undefined) return existing;
    if (typeof ctx.session?.get !== "function") return undefined;
    const session = yield* orUndefined(ctx.session.get({ sessionID }));
    if (session === undefined) return undefined;
    const cached: CachedSession = {
      isRoot: session.parentID === undefined,
      directory: session.location?.directory ?? ctx.location.directory,
    };
    setBounded(sessionCache, sessionID, cached);
    return cached;
  });

const applyContextHook = (event: {
  readonly agent: string;
  readonly tools: Record<string, { readonly input: unknown }>;
  readonly messages?: ReadonlyArray<MutableContextMessage>;
}): void => {
  if (event.agent !== "spectre") return;
  const subagent = event.tools.subagent;
  const input =
    subagent !== undefined && typeof subagent.input === "object" && subagent.input !== null
      ? (subagent.input as { properties?: { model?: { description?: string } } })
      : undefined;
  if (input?.properties?.model !== undefined) {
    input.properties.model.description = SUBAGENT_MODEL_DESCRIPTION;
  }
  shapeEscalationMessages(event.messages);
};

const resetSessionDrift = (
  ctx: Plugin.Context,
  driftStates: Map<string, TurnDriftState>,
  sessionID: Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"],
): Effect.Effect<void> => {
  const prev = driftStates.get(sessionID);
  if (prev === undefined) return Effect.void;
  const { state, verdict } = advanceDrift(prev, { kind: "prompt-reset" });
  setBounded(driftStates, sessionID, state);
  const remove = ctx.session?.instructions?.entry?.remove;
  if (verdict.action !== "clear" || typeof remove !== "function") return Effect.void;
  return Effect.ignore(remove({ sessionID, key: DELEGATION_KEY }));
};

const syncDriftAfterTool = (
  ctx: Plugin.Context,
  driftStates: Map<string, TurnDriftState>,
  sessionCache: Map<string, CachedSession>,
  event: {
    readonly tool: string;
    readonly agent: string;
    readonly status: "completed" | "error";
    readonly id: string;
    readonly sessionID: Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"];
    readonly input: unknown;
    readonly result?: unknown;
  },
): Effect.Effect<void, never, Routing | Process> =>
  Effect.gen(function* () {
    yield* applyStagedAttachment(ctx, event);
    if (event.agent !== "spectre" || event.status !== "completed") return;
    const entry = ctx.session?.instructions?.entry;
    if (typeof entry?.put !== "function") return;
    const signal = classifyToolAfter(event.tool, event.input);
    if (signal === undefined) return;
    const cached = yield* resolveSessionScope(ctx, sessionCache, event.sessionID);
    if (cached === undefined || !cached.isRoot) return;
    const routingSvc = yield* Routing;

    const prev = driftStates.get(event.sessionID) ?? emptyDriftState();
    const { state, verdict } = advanceDrift(prev, signal);
    setBounded(driftStates, event.sessionID, state);

    if (verdict.action === "put") {
      const configured = yield* routingSvc.tables(cached.directory);
      if (configured.tables.setup !== undefined) return;
      yield* Effect.ignore(
        entry.put({ sessionID: event.sessionID, key: DELEGATION_KEY, value: verdict.text }),
      );
      return;
    }
    if (verdict.action === "clear" && typeof entry.remove === "function") {
      yield* Effect.ignore(entry.remove({ sessionID: event.sessionID, key: DELEGATION_KEY }));
    }
  });

interface PromptFilterEvent {
  prompt?: { text?: unknown };
  text?: unknown;
  delivery?: unknown;
}

const setQueueDelivery = (event: PromptFilterEvent): void => {
  const descriptor = Object.getOwnPropertyDescriptor(event, "delivery");
  if (descriptor === undefined || descriptor.writable) {
    event.delivery = "queue";
  }
};

const filterYubiKeyOtpPrompt = (event: PromptFilterEvent): boolean => {
  const raw =
    typeof event.prompt?.text === "string"
      ? event.prompt.text
      : typeof event.text === "string"
        ? event.text
        : undefined;
  if (raw === undefined || !YUBIKEY_OTP_RE.test(raw.trim())) return false;
  if (event.prompt !== undefined && typeof event.prompt.text === "string") {
    event.prompt.text = YUBIKEY_OTP_NOTE;
  } else {
    event.text = YUBIKEY_OTP_NOTE;
  }
  setQueueDelivery(event);
  return true;
};

const metadataOf = (session: unknown): Record<string, unknown> => {
  if (typeof session !== "object" || session === null) return {};
  const metadata = (session as { readonly metadata?: unknown }).metadata;
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return {};
  return { ...(metadata as Record<string, unknown>) };
};

const childSessionIDOf = (result: unknown): string | undefined => {
  if (typeof result !== "object" || result === null || Array.isArray(result)) return undefined;
  const record = result as { readonly output?: unknown; readonly metadata?: unknown };
  if (
    typeof record.output === "object" &&
    record.output !== null &&
    !Array.isArray(record.output)
  ) {
    const sessionID = (record.output as Record<string, unknown>).sessionID;
    if (typeof sessionID === "string" && sessionID.trim() !== "") return sessionID;
  }
  if (
    typeof record.metadata === "object" &&
    record.metadata !== null &&
    !Array.isArray(record.metadata)
  ) {
    const sessionID = (record.metadata as Record<string, unknown>).sessionID;
    if (typeof sessionID === "string" && sessionID.trim() !== "") return sessionID;
  }
  return undefined;
};

const applyStagedAttachment = (
  ctx: Plugin.Context,
  event: {
    readonly tool: string;
    readonly status: "completed" | "error";
    readonly id: string;
    readonly result?: unknown;
  },
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const staged = memoIn(stagedByContext, ctx, () => new Map<string, StagedAttachment>());
    const entry = staged.get(event.id);
    if (entry === undefined) return;
    staged.delete(event.id);
    if (event.tool !== "subagent" || event.status !== "completed") return;
    const childID = childSessionIDOf(event.result);
    if (childID === undefined) return;
    if (typeof ctx.session?.get !== "function" || typeof ctx.session?.update !== "function") return;
    const child = yield* orUndefined(
      ctx.session.get({
        sessionID: childID as Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"],
      }),
    );
    if (child === undefined) return;
    const existing = metadataOf(child);
    const prior = profileAttachmentsOf(existing);
    const history: ReadonlyArray<ProfileAttachment> = entry.mode === "resume" ? prior : [];
    const metadata = {
      ...existing,
      [PROFILE_ATTACHMENT_KEY]: { current: entry.attachment, history },
    } as unknown as Parameters<Plugin.Context["session"]["update"]>[0]["metadata"];
    yield* orUndefined(
      ctx.session.update({
        sessionID: childID as Parameters<Plugin.Context["session"]["update"]>[0]["sessionID"],
        metadata,
      }),
    );
  }).pipe(Effect.catchDefect(() => Effect.void));

export const attachRoutingGuard = (
  ctx: Plugin.Context,
  context?: Context.Context<Routing | Process>,
) =>
  Effect.gen(function* () {
    const built = context ?? (yield* Layer.build(appLayer(ctx)));
    const driftStates = new Map<string, TurnDriftState>();
    const sessionCache = new Map<string, CachedSession>();
    const shellRefusals = new Map<string, Set<string>>();

    if (typeof ctx.session?.hook === "function") {
      yield* ctx.session.hook("context", (event) => {
        applyContextHook(event as Parameters<typeof applyContextHook>[0]);
        return Effect.void;
      });
      yield* ctx.session.hook("prompt", (event) => {
        if (filterYubiKeyOtpPrompt(event as unknown as PromptFilterEvent)) return Effect.void;
        return resetSessionDrift(ctx, driftStates, event.sessionID);
      });
    }

    if (typeof ctx.tool?.hook === "function") {
      yield* ctx.tool.hook("execute.before", (event) =>
        Effect.gen(function* () {
          if (event.tool === "subagent") {
            yield* checkSubagentCall(ctx, event);
            return;
          }
          yield* checkMechanicalShell(ctx, shellRefusals, sessionCache, event);
        }).pipe(Effect.provideContext(built)),
      );
      yield* ctx.tool.hook("execute.after", (event) =>
        syncDriftAfterTool(ctx, driftStates, sessionCache, event).pipe(
          Effect.provideContext(built),
        ),
      );
    }
  });

export const MECHANICAL_SHELL_REFUSAL =
  '[spectre:mechanical-shell] Mechanical shell commands belong to operator. Delegate with tools.spectre.routing({ profile: "mechanical" }) and a subagent brief (Scope/Invariants/Verification/Stop), resuming the same child sessionID for more detail; or repeat this exact command to run inline now.';

const MAX_SHELL_COMMANDS = 64;

const routingUnavailable = (args: {
  readonly configured: { readonly tables: Tables; readonly problems: ReadonlyArray<string> };
  readonly allowedModels: ReadonlyArray<string>;
}): boolean =>
  args.configured.tables.setup !== undefined ||
  args.configured.problems.length > 0 ||
  args.allowedModels.length === 0;

const rememberShellRefusal = (
  refusals: Map<string, Set<string>>,
  sessionID: string,
  command: string,
): void => {
  const next = new Set(refusals.get(sessionID) ?? []);
  if (next.size >= MAX_SHELL_COMMANDS) {
    const oldest = next.values().next().value;
    if (oldest !== undefined) next.delete(oldest);
  }
  next.add(command);
  setBounded(refusals, sessionID, next);
};

const checkMechanicalShell = (
  ctx: Plugin.Context,
  shellRefusals: Map<string, Set<string>>,
  sessionCache: Map<string, CachedSession>,
  event: {
    readonly tool: string;
    readonly agent: string;
    readonly sessionID: Parameters<Plugin.Context["session"]["get"]>[0]["sessionID"];
    readonly input: unknown;
  },
): Effect.Effect<void, Tool.Error, Routing | Process> =>
  Effect.gen(function* () {
    if (event.tool !== "shell") return;
    if (event.agent !== "spectre") return;
    const command = readStringField(event.input, ["command"]);
    if (command === undefined || !classifyShellMechanical(command)) return;
    const cached = yield* resolveSessionScope(ctx, sessionCache, event.sessionID);
    if (cached === undefined || !cached.isRoot) return;
    const routingSvc = yield* Routing;
    const facts = yield* configFacts(ctx, cached.directory);
    const configured = yield* routingSvc.tables(cached.directory, facts);
    const allowedModels = Object.values(configured.tables.models);
    if (routingUnavailable({ configured, allowedModels })) {
      return;
    }
    const seen = shellRefusals.get(event.sessionID);
    const bucket = shellMetrics.mechanicalShellBucketOf(command);
    if (seen?.has(command) === true) {
      shellMetrics.recordMechanicalShellAllowedAfterRefusal(bucket);
      return;
    }
    rememberShellRefusal(shellRefusals, event.sessionID, command);
    shellMetrics.recordMechanicalShellRefusal(bucket);
    yield* Effect.fail(new Tool.Error({ message: MECHANICAL_SHELL_REFUSAL }));
  });
