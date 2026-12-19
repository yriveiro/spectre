import { type Plugin, Tool } from "@opencode/plugin/effect";
import { type Context, Effect } from "effect";
import { assertPermission } from "#tools/guard";
import { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import { executeGhStack, Input, Output } from "./service";

const DESCRIPTION = `Run gh-stack extension commands through a typed tool.
Actions inspect, init, add, checkout, navigate, sync, rebase, and push use fixed argv arrays with no shell string or raw arguments. inspect validates view --json. Mutating actions check clean-tree preconditions, map exit codes, and return unavailable when the extension is absent.`;

type PhaseData = {
  readonly cwd: string;
  readonly input: typeof Input.Type;
};

const resolveCwd = (
  ctx: Plugin.Context,
  input: typeof Input.Type,
  context: Tool.Context,
): Effect.Effect<string> =>
  Effect.gen(function* () {
    const explicit = input.cwd?.trim();
    if (explicit !== undefined && explicit !== "") return explicit;
    if (context?.sessionID !== undefined && typeof ctx.session?.get === "function") {
      const info = yield* Effect.result(ctx.session.get({ sessionID: context.sessionID }));
      if (info._tag === "Success" && info.success.location.directory !== "")
        return info.success.location.directory;
    }
    return ctx.location.directory;
  });

export const ghStack = (
  ctx: Plugin.Context,
  context?: Context.Context<Process>,
): Tool.Info<typeof Input, typeof Output> => {
  const provide = <A, E>(program: Effect.Effect<A, E, Process>) =>
    provideWith(Process.layer, context, program);

  return {
    name: "ghStack",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: { namespace: "spectre", codemode: true, permission: "worktree" },
    execute: Tool.durable<typeof Input.Type, typeof Output, PhaseData>({
      start: (input, toolContext) =>
        Effect.gen(function* () {
          const cwd = yield* resolveCwd(ctx, input, toolContext);
          if (input.action !== "inspect") {
            yield* assertPermission(ctx, toolContext, "worktree", [cwd]);
            if (input.action === "sync" || input.action === "push")
              yield* assertPermission(ctx, toolContext, "pr", [cwd]);
          }
          return { cwd, input } satisfies PhaseData;
        }),
      wait: (data) =>
        provide(executeGhStack(data.cwd, data.input)).pipe(Effect.map((output) => ({ output }))),
      cancel: () => Effect.void,
    }),
  };
};
