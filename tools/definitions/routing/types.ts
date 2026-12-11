import type { Model } from "@opencode/plugin/effect";
import { Schema } from "effect";

/**
 * The config file, and the tables it decodes into.
 *
 * A profile states a requirement, not a spend. `effort` is the requirement,
 * `model` is a pin that overrides it, and `match` is the routing surface. The
 * schema describes the file and enforces its documented numeric bounds; the
 * policy lives in `check.ts`, which reports what the schema cannot express.
 */

/** One model, or several in order of preference. */
const ModelNames = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

/** The second opinion: the effort it is asked for, and an optional pin. */
const Crosscheck = Schema.Struct({
  effort: Schema.optional(Schema.String),
  /** A pin. It wins over the crosscheck list and the different-family rule. */
  model: Schema.optional(ModelNames),
});
export type Crosscheck = typeof Crosscheck.Type;

const Profile = Schema.Struct({
  /** The thinking this task needs. A name from the catalogue, not a closed set. */
  effort: Schema.optional(Schema.String),
  /** A pin. It wins over `effort`. */
  model: Schema.optional(ModelNames),
  /** The second opinion, stated as a requirement. */
  crosscheck: Schema.optional(Crosscheck),
  /** The routing surface: the moment, with the nouns a prompt would carry. */
  match: Schema.optional(Schema.String),
  /** The rationale, for the human. The resolver never reads it. */
  why: Schema.optional(Schema.String),
  agent: Schema.optional(Schema.String),
  /** Absent means enabled; false keeps the profile in the file without routing to it. */
  enabled: Schema.optional(Schema.Boolean),
});
export type ProfileEntry = typeof Profile.Type;

/** A pin as a list, whether the file wrote one name or several. */
export const modelNames = (
  model: string | ReadonlyArray<string> | undefined,
): ReadonlyArray<string> => {
  if (model === undefined) return [];
  return typeof model === "string" ? [model] : model;
};

const Judge = Schema.Struct({
  /** Which arm answers. Only the System One arm ships, and it asks a model. */
  kind: Schema.optional(Schema.Literals(["jev"])),
  model: Schema.optional(Schema.String),
  /** The budget for one question, in milliseconds. */
  timeout: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  /**
   * The probability below which the judge is treated as unsure. A profile the
   * judge names with less confidence than this is spent one step higher.
   */
  threshold: Schema.optional(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
});
export type JudgeConfig = typeof Judge.Type;

/**
 * A path to the reader's own copy of the ASD-STE100 dictionary, as JSON.
 *
 * It is a path and not the words themselves. The standard restricts reproduction
 * of its dictionary to eight categories of organisation, so nothing in this
 * repository carries the word list. A `null` removes a path an earlier config
 * file set, which is why it is a union with null rather than a bare string.
 */
const Dictionary = Schema.Union([Schema.String, Schema.Null]);

/**
 * Decoded with `onExcessProperty: "error"`, so a key nobody here knows is a
 * problem that names itself.
 */
export const Config = Schema.Struct({
  $schema: Schema.optional(Schema.String),
  /**
   * The stored answer to the setup question. `declined` says this repository
   * routes on no model, so the question does not come again. An accepted answer
   * writes the starter set itself, so it needs no marker.
   */
  setup: Schema.optional(Schema.Literals(["declined"])),
  /** The default provider the page opens with, and the starter set. */
  provider: Schema.optional(Schema.String),
  models: Schema.optional(Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Null]))),
  /**
   * The allowlist in priority order, highest first. The resolver reads this
   * list, never the order the `models` object happens to have in the file.
   */
  priority: Schema.optional(Schema.Array(Schema.String)),
  /**
   * The models that may serve as a crosscheck, in fallback order. Every name
   * is an alias in `models`. A model that is absent is off; an empty list
   * means no second opinion is available.
   */
  crosscheck: Schema.optional(Schema.Array(Schema.String)),
  profiles: Schema.optional(Schema.Record(Schema.String, Schema.Union([Profile, Schema.Null]))),
  /**
   * The judge, when the file asks for one. `null` says no, and it removes a
   * judge's setting that an earlier file made.
   */
  judge: Schema.optional(Schema.Union([Judge, Schema.Null])),
  dictionary: Schema.optional(Dictionary),
});

export type File = typeof Config.Type;

/** A profile as the tables hold it: one model list, and the requirement beside it. */
export type Profile = {
  /** The thinking this task needs. */
  readonly effort?: string | undefined;
  /** A pinned model, as a list so the shape matches the file. */
  readonly model?: ReadonlyArray<string> | undefined;
  /** The second opinion, stated as a requirement. */
  readonly crosscheck?: Crosscheck | undefined;
  /** The routing surface. */
  readonly match?: string | undefined;
  /** The rationale, for the human. */
  readonly why?: string | undefined;
  /** The agent the run happens under. */
  readonly agent?: string | undefined;
  /** Absent means enabled; false keeps the profile in the file without routing to it. */
  readonly enabled?: boolean | undefined;
};

export type Tables = {
  /** The configured default provider, or absent. */
  readonly provider: string | undefined;
  /** The judge the config asks for, or absent. */
  readonly judge: JudgeConfig | undefined;
  /**
   * The stored answer to the setup question, and the file that carries it. A
   * later file with no answer clears an earlier one, so a project config
   * overrides a decline written in the global file.
   */
  readonly setup?: { readonly from: string } | undefined;
  readonly models: Readonly<Record<string, string>>;
  /** The allowlist in priority order, or absent when the file states none. */
  readonly priority: ReadonlyArray<string> | undefined;
  /** The models that may serve as a crosscheck, in fallback order. */
  readonly crosscheck: ReadonlyArray<string> | undefined;
  readonly profiles: Readonly<Record<string, Profile>>;
  /** The configured path, resolved against the config file that set it, or absent. */
  readonly dictionary?: { readonly path: string; readonly from: string };
};

/** A candidate the allowlist names, before the catalogue is consulted. */
export type Allowed = {
  readonly alias: string;
  readonly ref: string;
  /** The variant the allowlist pinned, when it pinned one. */
  readonly pinned: string | undefined;
};

/** A model of the catalogue, read once and reduced to what a decision needs. */
export type Known = {
  readonly providerID: string;
  readonly id: string;
  readonly name: string;
  readonly family: string | undefined;
  /** The effort rungs the catalogue gives this model, in ladder order. */
  readonly rungs: ReadonlyArray<string>;
  readonly costInput: number;
  readonly costOutput: number;
  readonly enabled: boolean;
  readonly status: string;
  readonly tools: boolean;
};

/** A candidate: an alias, the model it names, and the rungs it can be asked for. */
export type Candidate = {
  readonly alias: string;
  readonly ref: string;
  readonly model: Known;
  /** The rung the allowlist pinned, when it pinned one. */
  readonly pinned: string | undefined;
};

/** The model one profile is spent on. */
export type Pick = {
  readonly alias: string;
  readonly ref: string;
  /** The rung asked for, when the model has one. */
  readonly rung: string | undefined;
  readonly pinned: boolean;
  /** True when the ladder had no rung at the requirement and stepped up. */
  readonly steppedUp: boolean;
  /** The rung below the one used, when there is one. */
  readonly below: string | undefined;
  readonly family: string | undefined;
  readonly rungs: ReadonlyArray<string>;
  readonly costInput: number;
  readonly costOutput: number;
};

/** A candidate that did not qualify, and how far it reaches. */
export type Excluded = {
  readonly alias: string;
  readonly ref: string;
  readonly reason: string;
  readonly rungs: ReadonlyArray<string>;
  /** The highest rung the model reaches, when it reaches one. */
  readonly reaches: string | undefined;
};

/** One profile, resolved. */
export type Resolution = {
  readonly profile: string;
  readonly agent: string;
  readonly primary: Pick;
  readonly crosscheck: Pick | undefined;
  /**
   * Why a declared crosscheck found no model, when it found none. A profile
   * that declares a second opinion and gets none says so, because a reader
   * cannot tell "no second opinion was asked for" from "the second opinion
   * could not be had" when both arrive as an absent field.
   */
  readonly crosscheckProblem: string | undefined;
  readonly excluded: ReadonlyArray<Excluded>;
};

/**
 * `Model.Ref` parses but does not format, and the `subagent` tool takes a string.
 */
export const formatRef = (ref: Model.Ref): string =>
  ref.variant === undefined
    ? `${ref.providerID}/${ref.id}`
    : `${ref.providerID}/${ref.id}#${ref.variant}`;

export const DEFAULT_AGENT = "spectre";
export const OPERATOR_AGENT = "operator";

const OPERATOR_PROFILES = new Set(["mechanical", "search", "worker"]);

export const defaultAgentFor = (profile: string, fallback: string = DEFAULT_AGENT): string =>
  fallback === DEFAULT_AGENT && OPERATOR_PROFILES.has(profile) ? OPERATOR_AGENT : fallback;

export const DEFAULT_PROFILES: Readonly<Record<string, Profile>> = {
  mechanical: {
    effort: "low",
    agent: OPERATOR_AGENT,
    match:
      "Use when the task is one command to run and one output to read, and the deliverable is what it said: run the tests, read the log, report the failure. Not for finding where something lives.",
    why: "One command, one log, and a report. Nothing to decide, so the cheapest effort runs it; a wrong answer here shows up as a failed command rather than a wrong commit.",
  },
  search: {
    effort: "medium",
    agent: OPERATOR_AGENT,
    match:
      "Use when the task is to find where something lives, with grep for a symbol, a file to read, the call sites to name, or the blast radius to list. Not for a command to run.",
    why: "Find where something lives: grep, read, name the call sites. A missed symbol costs a second pass over the repo, so it leads above the floor and escalates to the other model.",
  },
  worker: {
    effort: "medium",
    agent: OPERATOR_AGENT,
    crosscheck: { effort: "medium" },
    match:
      "Use when the change is already decided and the task is to carry it out across several files: add the field, write the test, make the edits. Not for choosing between two defensible designs.",
    why: "A change that is already decided and has to be executed across several files. The model holds one plan while editing it, so it takes medium effort rather than the floor. A second family at the same effort gives a second opinion on the change.",
  },
  judgment: {
    effort: "high",
    crosscheck: { effort: "high" },
    match:
      "Use when two defensible options exist and one has to be chosen, and a wrong call is expensive to undo: which design, which of these two parsers, whether to keep the branch. Not for executing a change that is already decided.",
    why: "Two defensible options and one has to be chosen. High effort on one family, the same level on the other as the cross-check, because a wrong call is expensive to undo and a second opinion is the cheapest way to catch one. The second opinion comes from another family at the same effort.",
  },
  thinking: {
    effort: "xhigh",
    crosscheck: { effort: "xhigh" },
    match:
      "Use when one hard problem has one right answer and there is no diff to read the answer out of: prove the invariant, find the one bad input, derive the result. Not for work that spans a subsystem or for reviewing a diff.",
    why: "One hard problem where the answer has to be right and there is no diff to read the answer out of. The escalation goes to another family at the same effort, because a second family beats the same family asked twice.",
  },
  deep: {
    effort: "max",
    crosscheck: { effort: "max" },
    match:
      "Use when the work spans a subsystem or the whole design: an architecture decision, a cross-cutting change, a bug nobody has localized yet. Not for a single problem with a single answer.",
    why: "Architecture, a cross-cutting design, or a bug nobody has localized yet. The task that decides everything takes the top effort on every model rather than saving on the work that matters most.",
  },
  refactor: {
    effort: "high",
    crosscheck: { effort: "max" },
    match:
      "Use when the task is to restructure code that already works, across files, without changing behaviour: rename, move, extract, split. Not for a new behaviour.",
    why: "Restructure code that already works, across files, without changing behaviour. It needs thinking plus breadth of reading, so it takes the second-highest effort rather than the top, and keeps the other model's second-highest in reserve for the mechanical part of the move. The second opinion comes from another family at the top effort.",
  },
};

export const isDefaultProfile = (name: string): boolean => Object.hasOwn(DEFAULT_PROFILES, name);
