import type { Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import { History, Input, Output } from "./service";

export { appLayer as historyAppLayer, historyLayer, Input, Output } from "./service";

const DESCRIPTION = `Read a file's git commit history, line blame, diff pickaxe origin, and authorship to explain why code exists.
Returns commits with full message bodies, file creation commit (introducedBy), single-line blame, revert counts, and contributor ownership share. Filter commit messages with contains, or search diffs with matches (git pickaxe) to find which commit introduced or removed an unexplained line.`;

export const historyTool = (
  context: Context.Context<History>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "history",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input) =>
    Effect.gen(function* () {
      const svc = yield* History;
      return yield* svc.execute(input);
    }).pipe(Effect.provideContext(context)),
});
