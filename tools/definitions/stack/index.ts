import type { Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import type { Process } from "#tools/process";
import { Input, Output, provideStack, Stack } from "./service";

export { appLayer as stackAppLayer } from "./service";

const DESCRIPTION = `Evaluate stacked pull requests to determine merge order, ready PRs, CI status, and the highest-priority blocker.
Inspects open PRs via gh and returns stack status "clear" (with bottom-up merge order in ready), "waiting" (checks pending), or "blocker", ranking merge-conflicts ahead of review-threads, failing-checks, and merge-gate across the PR stack.`;

export const stack = (
  directory: string,
  context?: Context.Context<Stack | Process>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "stack",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input) =>
    provideStack(
      directory,
      context,
      Effect.gen(function* () {
        const svc = yield* Stack;
        return yield* svc.execute(input);
      }),
    ),
});
