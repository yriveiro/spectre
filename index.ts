import { join } from "node:path";
import { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import * as agents from "./agents";
import * as commands from "./commands";
import * as skills from "./skills";
import * as tools from "./tools";
import { belowFloor } from "./version";

const readFloor = Effect.tryPromise(async () => {
  const manifest = (await Bun.file(join(import.meta.dir, "package.json")).json()) as {
    engines?: { opencode?: string };
  };
  return manifest.engines?.opencode;
}).pipe(Effect.catch(() => Effect.succeed(undefined)));

/**
 * Spectre's OpenCode plugin entrypoint.
 *
 * OpenCode resolves this module as the package's server entrypoint and calls
 * `effect` once per project instance. Everything Spectre contributes to
 * OpenCode — skills, agents, tools, commands — is
 * registered from inside that effect, through the domains on `ctx`.
 *
 * A duplicate id is not fatal: the first registration wins and the later one is
 * marked failed, so two copies load and the installed one silently takes the id.
 *
 * Nothing here decides anything from `spectre.json`. Model routing is a tool,
 * called when a model is about to be chosen, so a config mistake is reported to
 * whoever was about to route instead of stopping a session that had nothing to do
 * with it. `tools.spectre.prose` reads the dictionary path from the same file and
 * reports a bad one the same way: on the call that needed it, not at startup.
 *
 * @see https://opencode.ai/v2/docs/build/plugins/effect/
 */
export default Plugin.define({
  id: "yriveiro.spectre",
  effect: (ctx) =>
    Effect.gen(function* () {
      const floor = yield* readFloor;
      yield* Effect.logInfo("Effect plugin loaded", {
        version: ctx.app.version,
      });
      if (floor !== undefined && belowFloor(ctx.app.version, floor)) {
        yield* Effect.logWarning("OpenCode is below engines.opencode", {
          host: ctx.app.version,
          floor,
        });
      }
      yield* agents.update(ctx);
      yield* skills.update(ctx);
      yield* tools.update(ctx);
      yield* commands.update(ctx);
    }),
});
