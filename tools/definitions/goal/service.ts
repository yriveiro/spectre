import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Goal } from "@opencode/schema/goal";
import type { Session } from "@opencode/schema/session";
import { Cause, Context, Effect, Layer, Schema } from "effect";
import { assertPermission } from "#tools/guard";
import { Process } from "#tools/process";
import { degradeOr, provideWith } from "#tools/result";
import { compose, type GoalView, ledgerPath, parseContract, refusal } from "./contract";
import { ensureHeader } from "./ledger";
import { place as readPlace } from "./read";

/**
 * The tool is the only boundary between a Spectre run and the host's `/goal`
 * loop. The host owns the loop, the reviewer, the round budget and the pause
 * rules. This tool owns the four facts the host cannot know: where the session
 * stands, what "done" means, which command settles it, and where the ledger is.
 *
 * `arm` composes, calls the built-in command, and reads the state back. The read
 * back is what makes it a boundary rather than a forwarder: a later command
 * transform shadows by name (`packages/core/src/command.ts` uses `editor.set`),
 * so a call that only forwards would report `armed` while nothing ran.
 */

const GoalStatus = Schema.Literals(["active", "paused", "complete"]);

const GoalViewSchema = Schema.Struct({
  id: Schema.String,
  objective: Schema.String,
  status: GoalStatus,
  reason: Schema.optionalKey(Schema.String),
  rounds: Schema.Number,
  maxRounds: Schema.Number,
  stalls: Schema.optionalKey(Schema.Number),
  updatedAt: Schema.Number,
});

const Arm = Schema.Struct({
  action: Schema.Literals(["arm"]).annotate({
    description:
      "Arm the built-in /goal loop for this session. Call it once, at the start of a run.",
  }),
  objective: Schema.String.annotate({
    description: "One imperative sentence: the outcome the run must reach, in the user's words.",
  }),
  predicate: Schema.String.annotate({
    description: "The exit condition, as a statement that can come out false.",
  }),
  check: Schema.String.annotate({
    description:
      "The one command or tools.spectre.* call that settles the predicate. One line, no &, < or >.",
  }),
  evidence: Schema.optionalKey(
    Schema.String.annotate({
      description: "Optional extra evidence the run must show, one line.",
    }),
  ),
  playbook: Schema.optionalKey(
    Schema.Literals(["playbook-autonomous-run", "playbook-babysit"]).annotate({
      description:
        "The procedure the objective names. Defaults to playbook-autonomous-run; a babysit passes playbook-babysit.",
    }),
  ),
});

const Status = Schema.Struct({
  action: Schema.Literals(["status"]).annotate({
    description:
      "Read the live goal and the ledger path. Call it on resume and before the final report; it never changes state.",
  }),
});

export const Input = Schema.Union([Arm, Status]);

const Armed = Schema.Struct({
  status: Schema.Literals(["armed"]),
  goal: GoalViewSchema,
  ledger: Schema.String,
  problems: Schema.optionalKey(Schema.String),
});

const Read = Schema.Struct({
  status: Schema.Literals(["read"]),
  goal: Schema.NullOr(GoalViewSchema),
  remaining: Schema.NullOr(Schema.Number),
  ledger: Schema.String,
  ledgerExists: Schema.Boolean,
});

const Rejected = Schema.Struct({
  status: Schema.Literals(["rejected"]),
  problems: Schema.String,
});

const Failed = Schema.Struct({
  status: Schema.Literals(["failed"]),
  problems: Schema.String,
});

export const Output = Schema.Union([Armed, Read, Rejected, Failed]);

const viewOf = (state: Goal.State): GoalView => ({
  id: state.id,
  objective: state.objective,
  status: state.status,
  ...(state.reason === undefined ? {} : { reason: state.reason }),
  rounds: state.rounds,
  maxRounds: state.maxRounds,
  ...(state.stalls === undefined ? {} : { stalls: state.stalls }),
  updatedAt: state.updatedAt,
});

type GoalRead =
  | { readonly kind: "read"; readonly goal: Goal.State | null }
  | { readonly kind: "failed"; readonly why: string };

const readGoal = (ctx: Plugin.Context, sessionID: Session.ID): Effect.Effect<GoalRead> =>
  // The plugin's RPC client is bound to this location, so the session's own
  // location is the default. Passing one is not in the plugin client's type.
  Effect.result(ctx.rpc(Goal.Definition).get({ sessionID })).pipe(
    Effect.map((result) =>
      result._tag === "Success"
        ? { kind: "read" as const, goal: result.success }
        : { kind: "failed" as const, why: String(result.failure) },
    ),
  );

type SessionRead =
  | { readonly kind: "read"; readonly session: Session.Info }
  | { readonly kind: "failed"; readonly why: string };

const readSession = (ctx: Plugin.Context, sessionID: Session.ID): Effect.Effect<SessionRead> =>
  Effect.result(ctx.session.get({ sessionID })).pipe(
    Effect.map((result) =>
      result._tag === "Success"
        ? { kind: "read" as const, session: result.success }
        : { kind: "failed" as const, why: String(result.failure) },
    ),
  );

const rejected = (problems: string): typeof Rejected.Type => ({ status: "rejected", problems });
const failed = (problems: string): typeof Failed.Type => ({ status: "failed", problems });

const armed = (goal: GoalView, ledger: string, problems?: string): typeof Armed.Type => ({
  status: "armed",
  goal,
  ledger,
  ...(problems === undefined ? {} : { problems }),
});

const arm = (ctx: Plugin.Context, sessionID: Session.ID, input: typeof Arm.Type) =>
  Effect.gen(function* () {
    const session = yield* readSession(ctx, sessionID);
    if (session.kind === "failed") return failed(`This session could not be read: ${session.why}`);
    if (session.session.parentID !== undefined)
      return rejected("A child session cannot arm a goal. Arm it from the root session.");

    const place = yield* readPlace(ctx, session.session.location.directory);
    if (place.kind !== "feature") return rejected(refusal(place));

    const parsed = parseContract(input);
    if (!parsed.ok) return rejected(parsed.problems.join("\n"));

    const composed = compose(parsed.value, place);
    if (!composed.ok) return rejected(composed.problems.join("\n"));

    const current = yield* readGoal(ctx, sessionID);
    if (current.kind === "failed")
      return failed(`The goal state could not be read, so nothing was armed: ${current.why}`);

    const existing = current.goal;
    if (existing?.status === "active") {
      if (existing.objective !== composed.value)
        return rejected(
          `A different goal is active: ${existing.objective}\nRun /goal clear first, then arm this objective.`,
        );
      const recorded = yield* ensureHeader(existing, parsed.value, place, sessionID);
      return armed(
        viewOf(existing),
        ledgerPath(place.directory),
        recorded.status === "failed"
          ? `The goal is already armed, but the ledger header could not be written: ${recorded.why}`
          : undefined,
      );
    }

    if (existing?.status === "paused")
      return rejected(
        `A paused goal is set: ${existing.objective}\nRun /goal resume to continue it, or /goal clear to abandon it.`,
      );

    const command = yield* Effect.result(
      ctx.session.command({ sessionID, name: "goal", text: composed.value }),
    );
    if (command._tag === "Failure") {
      // The host writes the goal before it reads the session title and sends the
      // kickoff. A failure after that write leaves the loop running, so read the
      // state before reporting a failure the caller would retry.
      const afterFailure = yield* readGoal(ctx, sessionID);
      const live = afterFailure.kind === "read" ? afterFailure.goal : null;
      if (live?.status === "active" && live.objective === composed.value) {
        const recorded = yield* ensureHeader(live, parsed.value, place, sessionID);
        const problems = [
          `The /goal command reported an error after the goal was written: ${String(command.failure)}. The loop is running.`,
          ...(recorded.status === "failed"
            ? [`The ledger header could not be written: ${recorded.why}`]
            : []),
        ];
        return armed(viewOf(live), ledgerPath(place.directory), problems.join(" "));
      }
      return failed(`The /goal command failed: ${String(command.failure)}`);
    }

    const after = yield* readGoal(ctx, sessionID);
    if (after.kind === "failed")
      return failed(`The /goal command ran, but the state could not be read back: ${after.why}`);
    const armedGoal = after.goal;
    if (
      armedGoal === null ||
      armedGoal.status !== "active" ||
      armedGoal.objective !== composed.value
    )
      return failed(
        "The /goal command ran but the active goal did not read back with the composed objective. The goal command may be shadowed by another plugin, or the host refused the objective. Run /goal to inspect the session.",
      );

    const recorded = yield* ensureHeader(armedGoal, parsed.value, place, sessionID);
    return armed(
      viewOf(armedGoal),
      ledgerPath(place.directory),
      recorded.status === "failed"
        ? `The goal is armed, but the ledger header could not be written: ${recorded.why}`
        : undefined,
    );
  });

const status = (ctx: Plugin.Context, sessionID: Session.ID) =>
  Effect.gen(function* () {
    const session = yield* readSession(ctx, sessionID);
    if (session.kind === "failed") return failed(`This session could not be read: ${session.why}`);

    const current = yield* readGoal(ctx, sessionID);
    if (current.kind === "failed")
      return failed(`The goal state could not be read: ${current.why}`);

    const place = yield* readPlace(ctx, session.session.location.directory);
    const ledger = ledgerPath(
      place.kind === "feature" ? place.directory : session.session.location.directory,
    );
    const ledgerExists = yield* Effect.tryPromise({
      try: () => Bun.file(ledger).exists(),
      catch: (cause) => cause,
    });

    return {
      status: "read" as const,
      goal: current.goal === null ? null : viewOf(current.goal),
      remaining: current.goal === null ? null : current.goal.maxRounds - current.goal.rounds,
      ledger,
      ledgerExists,
    };
  });

const executeGoal = (ctx: Plugin.Context) =>
  Effect.fn("spectre.goal.execute")(function* (input: typeof Input.Type, context: Tool.Context) {
    const sessionID = context?.sessionID;
    if (sessionID === undefined)
      return { output: failed("This call carries no session, so no goal can be armed or read.") };

    if (input.action === "arm") yield* assertPermission(ctx, context, "goal", [sessionID]);

    const output = yield* degradeOr(
      Effect.gen(function* () {
        return input.action === "arm"
          ? yield* arm(ctx, sessionID, input)
          : yield* status(ctx, sessionID);
      }),
      (cause) => Effect.succeed(failed(`The goal tool failed: ${String(Cause.squash(cause))}`)),
    );
    return { output };
  });

interface GoalInterface {
  readonly execute: (
    input: typeof Input.Type,
    context: Tool.Context,
  ) => Effect.Effect<{ output: typeof Output.Type }, Tool.Error, Process>;
}

export class GoalService extends Context.Service<GoalService, GoalInterface>()("spectre/Goal") {}

const layerFor = (ctx: Plugin.Context) =>
  Layer.succeed(GoalService)({
    execute: (input, context) => executeGoal(ctx)(input, context),
  });

export const appLayer = (ctx: Plugin.Context) => Layer.mergeAll(layerFor(ctx), Process.layer);

export const provideGoal = <A, E>(
  ctx: Plugin.Context,
  context: Context.Context<GoalService | Process> | undefined,
  program: Effect.Effect<A, E, GoalService | Process>,
): Effect.Effect<A, E, never> => provideWith(appLayer(ctx), context, program);
