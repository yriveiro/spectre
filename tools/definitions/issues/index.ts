import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { assertPermission } from "#tools/guard";
import {
  DESCRIPTION,
  type Fields,
  type FileOutput,
  Input,
  type LabelOutput,
  Output,
  type SearchOutput,
} from "./fields";
import { fileIssues } from "./file";
import { listLabels, searchIssues } from "./read";
import { resolveRepo } from "./repo";

type ReadAction = "search" | "labels";

type ReadReport =
  | {
      readonly ok: true;
      readonly output: SearchOutput | LabelOutput;
      readonly content: string;
    }
  | { readonly ok: false; readonly problems: string };

const readReport = async (action: ReadAction, cwd: string, input: Fields): Promise<ReadReport> => {
  if (action === "search") {
    const found = await searchIssues(cwd, input);
    if (!found.ok) return found;
    return {
      ok: true,
      output: found.output,
      content: [
        `searched: ${found.output.rows.length} issue(s) in ${found.output.repo}`,
        ...found.output.rows.map((row) => `#${row.number} [${row.state}] ${row.title} ${row.url}`),
      ].join("\n"),
    };
  }

  const listed = await listLabels(cwd, input);
  if (!listed.ok) return listed;
  return {
    ok: true,
    output: listed.output,
    content: [
      `listed: ${listed.output.labels.length} label(s) in ${listed.output.repo}`,
      ...listed.output.labels.map((label) => label.name),
    ].join("\n"),
  };
};

const fileContent = (output: FileOutput): string =>
  [
    `${output.status}: ${output.created.length} created, ${output.skipped.length} skipped`,
    ...output.created.map((one) => `${one.url} (${one.key})`),
    ...(output.problems === undefined ? [] : [output.problems]),
  ].join("\n");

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

      if (action === "search" || action === "labels") {
        const report = yield* Effect.promise(() => readReport(action, cwd, input));
        if (!report.ok) return yield* new Tool.Error({ message: report.problems });
        return { output: report.output, content: report.content };
      }

      const repo = yield* Effect.promise(() => resolveRepo(cwd, input.repo));
      if (!repo.ok) return yield* new Tool.Error({ message: repo.problems });
      if (action !== "dry-run") yield* assertPermission(ctx, context, "issues", [repo.repo]);

      const filed = yield* Effect.promise(() =>
        fileIssues(cwd, { ...input, repo: repo.repo, action }),
      );
      if (!filed.ok) return yield* new Tool.Error({ message: filed.problems });

      return { output: filed.output, content: fileContent(filed.output) };
    }),
});
