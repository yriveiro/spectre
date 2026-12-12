import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import { Comments, Input, Output, provideComments } from "./service";

export { appLayer as commentsAppLayer, Input, Output } from "./service";

const DESCRIPTION = `Scan source files and directories to inventory code comments, docblocks, and lint or type suppressions.
Lexically extracts //, /* */, and # comments without failing on mid-edit syntax, classifying eslint-disable, biome-ignore, prettier-ignore, @ts-ignore, @ts-expect-error, @ts-nocheck, noqa, ruff, pylint, rubocop, shellcheck, and nolint directives as suppressions with paged file and line hits.`;

export const comments = (
  ctx: Plugin.Context,
  context?: Context.Context<Comments>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "comments",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input, toolContext) =>
    provideComments(
      ctx,
      context,
      Effect.gen(function* () {
        const svc = yield* Comments;
        return yield* svc.execute(input, toolContext);
      }),
    ),
});
