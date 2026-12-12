import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import type { Process } from "#tools/process";
import { GoalService, Input, Output, provideGoal } from "./service";

export { appLayer as goalAppLayer, Input, Output } from "./service";

const DESCRIPTION = `Arm or inspect the session /goal autonomous loop contract, exit predicate, verification check, and run ledger.
Use action "arm" from a feature worktree in a root session to validate the objective, predicate, and single-line check command, activate the built-in /goal loop, verify read-back state, and initialize .spectre/run.md. Use action "status" on resume or completion to read live rounds and ledger state.`;

export const goal = (
  ctx: Plugin.Context,
  context?: Context.Context<GoalService | Process>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "goal",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: true, permission: "goal" },
  execute: (input, toolContext) =>
    provideGoal(
      ctx,
      context,
      Effect.gen(function* () {
        const svc = yield* GoalService;
        return yield* svc.execute(input, toolContext);
      }),
    ),
});
