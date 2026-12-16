import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import type { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import { type ProfileChoice, rememberChoice } from "./attachment";
import { Input, Output, type Page } from "./contract";
import { appLayer, Routing } from "./service";

const DESCRIPTION = `Resolve subagent model selection from spectre.json profiles, effort rungs, allowlist priority, and task judging.
Pass task to route a prompt through the session LLM judge, or profile to skip the judge with one configured profile. Returns each profile's resolved provider/model#rung ref, agent, cost, and crosscheck model. A resolved answer attaches a pending choice for the selected profile: the primary ref and optional crosscheck ref can each be claimed once by a matching subagent spawn. Also handles initial routing setup ("accepted" or "declined") and reports config validation problems before spawning subagents.`;

const choiceFor = (
  input: { readonly profile?: string | undefined },
  output: Page,
): ProfileChoice | undefined => {
  if (output.status !== "resolved") return undefined;
  const selected =
    input.profile ?? (output.judge.status === "used" ? output.judge.profile : undefined);
  if (selected === undefined) return undefined;
  const row = output.profiles.find((one) => one.name === selected);
  if (row === undefined) return undefined;
  return {
    profile: row.name,
    agent: row.agent,
    ref: row.model.ref,
    crosscheck: row.crosscheck?.ref,
  };
};

export const routing = (
  ctx: Plugin.Context,
  context?: Context.Context<Routing | Process>,
): Tool.Info<typeof Input, typeof Output> => {
  const layer = appLayer(ctx);
  return {
    name: "routing",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: {
      namespace: "spectre",
      codemode: true,
      permission: "edit",
    },
    execute: (input, toolContext) =>
      provideWith(
        layer,
        context,
        Effect.gen(function* () {
          const service = yield* Routing;
          const result = yield* Effect.result(service.resolve(input, toolContext));
          if (result._tag === "Failure") {
            rememberChoice(toolContext.sessionID, undefined);
            return yield* Effect.fail(result.failure);
          }
          rememberChoice(toolContext.sessionID, choiceFor(input, result.success));
          return { output: result.success };
        }),
      ),
  };
};

export type {
  ClaimChoiceResult,
  ProfileAttachment,
  ProfileChoice,
} from "./attachment";
export {
  claimChoice,
  PROFILE_ATTACHMENT_KEY,
  profileAttachmentsOf,
  rememberChoice,
} from "./attachment";
export { candidates, isFree, known, ladder } from "./catalogue";
export type { Page } from "./contract";
export type {
  DriftKind,
  DriftSignal,
  DriftVerdict,
  EscalationReason,
  MutableContextMessage,
  RecommendedNext,
  TurnDriftState,
  WorkerReport,
} from "./delegation";
export {
  advanceDrift,
  classifyShellMechanical,
  DELEGATION_KEY,
  DRIFT_THRESHOLDS,
  ESCALATION_SENTINEL,
  emptyDriftState,
  parseWorkerReport,
  shapeEscalationMessages,
} from "./delegation";
export { clampEffort, effortOf, fit, KNOWN_ORDER, ladderOf, rungs } from "./effort";
export { attachRoutingGuard, SUBAGENT_MODEL_DESCRIPTION } from "./guard";
export { configFacts, hostCatalogue, sessionState } from "./host";
export type { Decide, JevSettings, SessionGenerate } from "./jev";
export {
  DEFAULT_TIMEOUT_MS,
  jevJudge,
  judgeRef,
  NONE_CRITERION,
  NONE_LABEL,
  QUESTION_INSTRUCTIONS,
  SESSION_INSTRUCTIONS,
  sessionJudge,
  sessionPrompt,
} from "./jev";
export type { Description, Judge, Verdict } from "./judge";
export { surface } from "./judge";
export { load, loadProject } from "./load";
export {
  configWatchPaths,
  FILE_NAME,
  type HostFacts,
  inheritedConfigPath,
  LEGACY_NAME,
  writePath,
} from "./locate";
export type { CrosscheckOrder, Ordered, Ranked } from "./order";
export { crosscheckOf, priorityOf } from "./order";
export type { Choice } from "./policy";
export { decide, oneStepUp, PLAY_SAFE } from "./policy";
export { resolve as resolveProfile } from "./resolve";
export { appLayer as routingAppLayer } from "./service";
export type {
  Allowed,
  Candidate,
  Crosscheck,
  Excluded,
  JudgeConfig,
  Known,
  Pick,
  ProfileEntry,
  Resolution,
  SettledProfile as Profile,
  Tables,
} from "./types";
export {
  DEFAULT_AGENT,
  DEFAULT_PROFILES,
  defaultAgentFor,
  formatRef,
  isDefaultProfile,
  modelNames,
} from "./types";
export { proposeAlias, serialise, writeConfig } from "./write";
