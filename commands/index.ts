import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { babysit } from "./definitions/babysit";
import { brain } from "./definitions/brain";
import { drive } from "./definitions/drive";
import { effectAlign } from "./definitions/effect-align";
import { pr } from "./definitions/pr";
import { sessionDag } from "./definitions/session-dag";
import { wt } from "./definitions/wt";
import type { CommandContext } from "./definition";

const definitions = [pr, effectAlign, wt, drive, babysit, brain, sessionDag];

export const update = (ctx: Pick<Plugin.Context, "command"> & CommandContext) =>
  Effect.gen(function* () {
    const commands = definitions.map((definition) => definition(ctx));

    yield* ctx.command.transform((editor) => {
      for (const command of commands) editor.add(command);
    });

    // The name off the built command, not off the factory. `one.name` was the factory's
    // function name, which read correctly for `/pr` because it happened to be spelled like
    // its command and wrong for `/effect-align` the moment the two diverged.
    yield* Effect.logInfo("Registered commands", {
      commands: commands.map((command) => `/${command.name}`),
    });
  });
