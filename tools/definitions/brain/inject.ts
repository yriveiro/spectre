import type { Plugin } from "@opencode/plugin/effect";
import { InstructionEntry } from "@opencode/schema/instruction-entry";
import { AbsolutePath } from "@opencode/schema/schema";
import { type Context, Effect } from "effect";
import type { Git } from "#tools/git";
import type { Process } from "#tools/process";
import { renderIndex } from "./cortex";
import { Brain } from "./service";

const BRAIN_KEY = InstructionEntry.Key.make("spectre.brain");

export const attach = (ctx: Plugin.Context, context: Context.Context<Brain | Git | Process>) =>
  Effect.gen(function* () {
    yield* ctx.session.hook("prompt", (event) =>
      Effect.gen(function* () {
        const trees = yield* Brain;
        if (event.prompt.agents?.some((agent) => agent.name === "mnemonic") === true) return;
        const found = yield* Effect.result(ctx.session.get({ sessionID: event.sessionID }));
        if (found._tag === "Failure") return;
        const info = found.success;
        if (info.agent === "mnemonic" || info.agent === "nocturna") return;
        const entry = ctx.session.instructions?.entry;
        if (entry === undefined) return;
        const project = AbsolutePath.make(info.location?.directory ?? ctx.location.directory);
        const workerOnly = info.parentID !== undefined;
        const indexed = yield* Effect.result(trees.indexFor(project, event.prompt, workerOnly));
        if (indexed._tag === "Failure") return;
        const index = indexed.success;
        if (index === undefined) return;
        if ((yield* trees.seenKey(event.sessionID)) === index.key) return;
        yield* entry.put({
          sessionID: event.sessionID,
          key: BRAIN_KEY,
          value: renderIndex(index),
        });
        yield* trees.rememberSeen(event.sessionID, index.key);
      }).pipe(
        Effect.provideContext(context),
        Effect.catchCause((cause) =>
          Effect.logWarning("brain injection failed", { cause }).pipe(Effect.asVoid),
        ),
      ),
    );

    yield* Effect.logInfo("Registered brain injection", { trigger: "session.prompt" });
  });
