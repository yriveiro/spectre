import { type Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import type { Git } from "#tools/git";
import { assertPermission } from "#tools/guard";
import type { Process } from "#tools/process";
import { Action, Answered } from "./contract";
import { appLayer, Brain, type BrainInterface } from "./service";

export {
  Action,
  Answered,
  Asserted,
  BrainStatus,
  Demoted,
  Recalled,
  Rejected,
  Related,
  Superseded,
} from "./contract";
export { attach } from "./inject";
export { appLayer as brainAppLayer, Brain as BrainService } from "./service";
export {
  type BrainAnomaly,
  type BrainSnapshot,
  type LatentBridge,
  type NeuronNode,
  type SubjectStatus,
  snapshot,
} from "./snapshot";

export const DESCRIPTION = `Query and record persistent project memory for architecture decisions, gotchas, lessons, constraints, and features.
Stores immutable markdown notes under .spectre/brain/neurons and typed edges in synapses.ndjson. Use action=recall to search headlines and paths, action=status to inspect brain totals and anomalies, action=assert to record a verified claim with git co-change evidence, action=relate to link or contradict claims, action=supersede to replace outdated notes, and action=demote to mute untrusted claims. The write actions require a \`mnemonic\` session, and a session recalls and spawns it.`;

const dispatch = (trees: BrainInterface, input: typeof Action.Type) => {
  if (input.action === "assert") return trees.assert(input);
  if (input.action === "relate") return trees.relate(input);
  if (input.action === "supersede") return trees.supersede(input);
  if (input.action === "demote") return trees.demote(input);
  if (input.action === "status") return trees.status();
  return trees.recall(input);
};

export const brain = (
  ctx: Plugin.Context,
  context?: Context.Context<Brain | Git | Process>,
): Tool.Info<typeof Action, typeof Answered> => {
  const provide = <A, E>(program: Effect.Effect<A, E, Brain | Process>) =>
    context === undefined
      ? program.pipe(Effect.provide(appLayer(ctx)))
      : program.pipe(Effect.provideContext(context));

  return {
    name: "brain",
    description: DESCRIPTION,
    input: Action,
    output: Answered,
    options: { namespace: "spectre", codemode: true, permission: "read" },
    execute: (input, toolContext) =>
      provide(
        Effect.gen(function* () {
          const trees = yield* Brain;
          const write =
            input.action === "assert" ||
            input.action === "relate" ||
            input.action === "supersede" ||
            input.action === "demote";
          if (write)
            yield* assertPermission(ctx, toolContext, "brain", [".spectre/brain/synapses.ndjson"]);
          const output = yield* dispatch(trees, input);
          return { output };
        }),
      ).pipe(
        // A note the ledger could not read, or a write the filesystem refused. A
        // refusal about the request itself — a missing subject path, an edge with no
        // `why` — is a `rejected` answer and never reaches this channel.
        Effect.mapError((error) => new Tool.Error({ message: error.message, error })),
      ),
  };
};
