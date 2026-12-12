import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import { Papercuts, PapercutsInput, PapercutsOutput, providePapercuts } from "./service";
import type { PapercutsStoreOptions } from "./store";

export { TargetKindSchema } from "./fold";
export {
  appLayer as papercutsAppLayer,
  Papercuts as PapercutsService,
  PapercutsInput,
  PapercutsOutput,
  papercutsLayer,
} from "./service";
export {
  type PapercutRollup,
  PapercutRollupSchema,
  type PapercutsRollupOptions,
  type PapercutsStoreOptions,
  summarizeOpenPapercuts,
} from "./store";

export const DESCRIPTION = `Log cross-project Spectre friction reports (papercuts), query known workarounds, and resolve grouped defects.
Use action=query before retrying when a Spectre skill, tool, flag, agent, hook, or doc misbehaves to check known workarounds across repositories. Use action=log to file structured tried/expected/actual friction reports with exact deduplication, and action=resolve to close or reopen grouped papercuts after a fix lands.`;

export const papercuts = (
  ctx: Plugin.Context,
  clock: () => number = Date.now,
  options: PapercutsStoreOptions = {},
  context?: Context.Context<Papercuts>,
): Tool.Info<typeof PapercutsInput, typeof PapercutsOutput> => ({
  name: "papercuts",
  description: DESCRIPTION,
  options: {
    namespace: "spectre",
    codemode: true,
    permission: "papercuts",
  },
  input: PapercutsInput,
  output: PapercutsOutput,
  execute: (input, toolContext) =>
    providePapercuts(
      ctx,
      clock,
      options,
      context,
      Effect.gen(function* () {
        const svc = yield* Papercuts;
        return yield* svc.execute(input, toolContext);
      }),
    ),
});
