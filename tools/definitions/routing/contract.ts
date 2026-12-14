import { Schema } from "effect";
import { MechanicalShellMetricsSchema } from "./metrics";
export const Input = Schema.Struct({
  profile: Schema.optionalKey(Schema.String).annotate({
    description: "One profile name, to get just that row. Omit it for the whole table.",
  }),
  task: Schema.optionalKey(Schema.String).annotate({
    description:
      "The task statement, when the caller wants the judge to choose the profile. Omit it and choose the profile yourself against the `match` lines.",
  }),
  setup: Schema.optionalKey(Schema.Literals(["accepted", "declined"])).annotate({
    description:
      "The answer to the setup question, once the user gives it. `accepted` writes the starter set and resolves it. `declined` writes the marker, so the question never comes again.",
  }),
});

export const Row = Schema.Struct({
  name: Schema.String,
  model: Schema.String,
  /** The one-based place in the explicit model priority. */
  priority: Schema.Number,
  /** The catalogue family, when the row came from the live catalogue. */
  family: Schema.optionalKey(Schema.String),
  /** The effort rungs the model declares, in catalogue order. */
  rungs: Schema.optionalKey(Schema.Array(Schema.String)),
  /** What the model costs, per million tokens. */
  cost: Schema.optionalKey(Schema.Struct({ input: Schema.Number, output: Schema.Number })),
});

export const Spent = Schema.Struct({
  ref: Schema.String,
  rung: Schema.optionalKey(Schema.String),
  /** True when the profile named this model with a `model` pin. */
  pinned: Schema.Boolean,
  steppedUp: Schema.Boolean,
  below: Schema.optionalKey(Schema.String),
  family: Schema.optionalKey(Schema.String),
  rungs: Schema.Array(Schema.String),
  cost: Schema.Struct({ input: Schema.Number, output: Schema.Number }),
});

export const NotThis = Schema.Struct({
  name: Schema.String,
  ref: Schema.String,
  reason: Schema.String,
  rungs: Schema.Array(Schema.String),
  reaches: Schema.optionalKey(Schema.String),
});

export const Profile = Schema.Struct({
  name: Schema.String,
  /** The routing surface: when this profile fits. */
  match: Schema.optionalKey(Schema.String),
  /** The requirement the user wrote. */
  effort: Schema.optionalKey(Schema.String),
  agent: Schema.String,
  model: Spent,
  crosscheck: Schema.optionalKey(Spent),
  crosscheckProblem: Schema.optionalKey(Schema.String),
  excluded: Schema.Array(NotThis),
});

/**
 * Which path chose the profile: the judge, or the caller reading the `match`
 * lines. A `skipped` answer carries the reason in words the session can say out
 * loud, because the session then chooses the profile itself.
 */
export const Judged = Schema.Union([
  Schema.Struct({
    status: Schema.Literals(["used"]),
    /** The profile the judge chose. It names no model. */
    profile: Schema.String,
    /** The probability the judge reported, when its arm reports one. */
    confidence: Schema.optionalKey(Schema.Number),
    /** True when the profile was spent one step above its own effort. */
    escalated: Schema.optionalKey(Schema.Boolean),
    /** The effort the profile was spent at, when it was raised. */
    effort: Schema.optionalKey(Schema.String),
    /**
     * The other profiles the judge gave a probability to, best first. They
     * are the second readings of the same task, and a session that disagrees
     * with the judge can see them.
     */
    alternatives: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          profile: Schema.String,
          probability: Schema.Number,
        }),
      ),
    ),
  }),
  Schema.Struct({
    status: Schema.Literals(["skipped"]),
    reason: Schema.String,
  }),
]);

const Resolved = Schema.Struct({
  status: Schema.Literals(["resolved"]),
  profiles: Schema.Array(Profile),
  models: Schema.Array(Row).annotate({
    description: "The spendable allowlist, in `priority` order.",
  }),
  crosscheck: Schema.Array(Row).annotate({
    description:
      "The models that may serve a crosscheck, in fallback order. Each row's `priority` is its place in the allowlist, not its place here.",
  }),
  sources: Schema.Array(Schema.String),
  asked: Schema.Array(Schema.String).annotate({
    description: "The names the caller asked for. Empty on a whole-table call.",
  }),
  judge: Judged.annotate({
    description: "The judge's answer, or why it was not asked. Present on every answer.",
  }),
  warnings: Schema.optionalKey(Schema.Array(Schema.String)),
  metrics: MechanicalShellMetricsSchema,
});
export const StarterProfile = Schema.Struct({
  name: Schema.String,
  effort: Schema.optionalKey(Schema.String),
});

const Setup = Schema.Struct({
  status: Schema.Literals(["setup"]),
  provider: Schema.optionalKey(Schema.String),
  models: Schema.Array(Row),
  profiles: Schema.Array(StarterProfile),
  source: Schema.String,
});

const Declined = Schema.Struct({
  status: Schema.Literals(["declined"]),
  source: Schema.String,
});

const Problems = Schema.Struct({
  status: Schema.Literals(["problems"]),
  /** Every problem, one per line, each naming the key that is wrong. */
  problems: Schema.String,
  /**
   * The allowlist order, when the models themselves are valid and a profile
   * or agent is the only problem. The order is still what the resolver reads.
   */
  models: Schema.optionalKey(Schema.Array(Row)),
  /** The crosscheck fallback order, when the crosscheck list is valid too. */
  crosscheck: Schema.optionalKey(Schema.Array(Row)),
});

export const Output = Schema.Union([Resolved, Setup, Declined, Problems]);

/** Exported so a test can name it: `Tool.Info.output` is optional on the type. */
export type Page = typeof Output.Type;
export type RoutingInput = typeof Input.Type;
export type RowValue = typeof Row.Type;
export type JudgedValue = typeof Judged.Type;
