import type { Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import type { Process } from "#tools/process";
import { DESCRIPTION, Input, Output } from "./fields";
import { Issues, provideIssues } from "./service";

export { appLayer as issuesAppLayer } from "./service";

export const issues = (
  ctx: Plugin.Context,
  context?: Context.Context<Issues | Process>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "issues",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: true, permission: "issues" },
  execute: (input, toolContext) =>
    provideIssues(
      ctx,
      context,
      Effect.gen(function* () {
        const svc = yield* Issues;
        return yield* svc.execute(input, toolContext);
      }),
    ),
});
