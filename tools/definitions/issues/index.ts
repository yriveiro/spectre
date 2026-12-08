import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { assertPermission } from "#tools/guard";
import { DESCRIPTION, Input, Output } from "./fields";
import { fileIssues } from "./file";
import { resolveRepo } from "./repo";

export const issues = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => ({
  name: "issues",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: true, permission: "issues" },
  execute: (input, context) =>
    Effect.gen(function* () {
      const action = input.action ?? "file";

      let cwd: string = ctx.location.directory;
      const explicit = input.cwd?.trim();
      if (explicit !== undefined && explicit !== "") {
        cwd = explicit;
      } else if (context?.sessionID !== undefined && typeof ctx.session?.get === "function") {
        const info = yield* Effect.result(ctx.session.get({ sessionID: context.sessionID }));
        if (info._tag === "Success" && info.success.location.directory !== "") {
          cwd = info.success.location.directory;
        }
      }

      const repo = yield* Effect.promise(() => resolveRepo(cwd, input.repo));
      if (!repo.ok) return yield* new Tool.Error({ message: repo.problems });
      if (action !== "dry-run") yield* assertPermission(ctx, context, "issues", [repo.repo]);

      const filed = yield* Effect.promise(() =>
        fileIssues(cwd, { ...input, repo: repo.repo, action }),
      );
      if (!filed.ok) return yield* new Tool.Error({ message: filed.problems });

      return {
        output: filed.output,
        content: [
          `${filed.output.status}: ${filed.output.created.length} created, ${filed.output.skipped.length} skipped`,
          ...filed.output.created.map((one) => `${one.url} (${one.key})`),
          ...(filed.output.problems === undefined ? [] : [filed.output.problems]),
        ].join("\n"),
      };
    }),
});
