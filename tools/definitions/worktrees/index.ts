import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import type { Git } from "#tools/git";
import { assertPermission } from "#tools/guard";
import type { Process } from "#tools/process";
import {
  Action,
  type Data,
  decodeOutput,
  encodeOutput,
  Input,
  List,
  Opened,
  Output,
  Rejected,
  Remove,
  Row,
  Start,
  Unverified,
} from "./contract";
import { appLayer, Worktrees } from "./service";
import { count } from "./survey";

export { update as sessionReturn } from "./return";
export { Action, List, Opened, Output, Rejected, Remove, Row, Start, Unverified };

const DESCRIPTION = `List, open, and remove git worktrees for isolated feature branches, session directory moves, and safe cleanup.
Default action "list" classifies worktrees into hold-wip, hold-unpushed, safe, and review buckets. Action "start" creates or attaches a branch worktree off the trunk and moves this session into it, and "remove" escorts the session back to the trunk before deleting clean directories without force.`;

export const worktrees = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => {
  const layer = appLayer(ctx);
  const provide = <A, E>(program: Effect.Effect<A, E, Worktrees | Git | Process>) =>
    program.pipe(Effect.provide(layer));

  return {
    name: "worktrees",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: { namespace: "spectre", codemode: true, permission: "worktree" },
    execute: Tool.durable<typeof Input.Type, typeof Output, Data>({
      start: (input, context) =>
        provide(
          Effect.gen(function* () {
            const trees = yield* Worktrees;
            if (input.action === "start") {
              yield* assertPermission(ctx, context, "worktree", [input.name]);
              return yield* trees.begin(input, context?.sessionID);
            }
            if (input.action === "remove") {
              yield* assertPermission(ctx, context, "worktree", [input.directory]);
              const result = yield* trees.remove(input, context?.sessionID);
              return { kind: "remove" as const, result: encodeOutput(result) };
            }
            return { kind: "list" as const, repo: input.repo ?? ctx.location.directory };
          }),
        ),
      wait: (data) =>
        provide(
          Effect.gen(function* () {
            const trees = yield* Worktrees;
            if (data.kind === "answer") return { output: decodeOutput(data.output) };
            if (data.kind === "remove") return { output: decodeOutput(data.result) };
            if (data.kind === "list") {
              const report = yield* trees.audit(data.repo);
              return {
                output: {
                  worktrees: report.worktrees,
                  counts: count(report.worktrees),
                  ...(report.problems.length > 0 ? { problems: report.problems.join("\n") } : {}),
                },
              };
            }
            return { output: yield* trees.finish(data) };
          }),
        ),
      cancel: () => Effect.void,
    }),
  };
};
