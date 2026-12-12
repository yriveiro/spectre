import { Skill } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { snapshot } from "#tools/definitions/brain";
import { Process } from "#tools/process";
import { type CommandContext, promptCommand } from "../../definition";

const summarizeBrain = async (directory: string): Promise<string | undefined> => {
  const snap = await Effect.runPromise(
    snapshot(directory).pipe(
      Effect.provide(Process.layer),
      Effect.result,
      Effect.tap((one) =>
        one._tag === "Failure"
          ? Effect.logWarning("Brain summary unavailable", {
              cause: one.failure instanceof Error ? one.failure.message : String(one.failure),
            })
          : Effect.void,
      ),
      Effect.map((one) => (one._tag === "Success" ? one.success : undefined)),
    ),
  );
  if (snap === undefined) return undefined;
  return `Live .spectre/brain summary: ${snap.totals.active}/${snap.totals.total} active neurons, ${snap.totals.edges} synapses, ${snap.anomalies.length} curation alerts.`;
};

export const brain = (ctx: CommandContext) =>
  promptCommand(ctx, import.meta.dir, {
    name: "brain",
    description: "publish or update the canonical Brain connectome canvas for .spectre/brain",
    skills: [Skill.ID.make("canvas")],
    context: summarizeBrain,
  });
