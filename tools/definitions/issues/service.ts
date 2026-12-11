import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer } from "effect";
import { assertPermission } from "#tools/guard";
import { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import type { Fields, FileOutput, Input, Output } from "./fields";
import { fileIssues } from "./file";
import { listLabels, searchIssues } from "./read";
import { resolveRepo } from "./repo";

type Result = Tool.Result<typeof Output>;

type ReadAction = "search" | "labels";

const readReport = Effect.fn("spectre.issues.report")(function* (
  action: ReadAction,
  cwd: string,
  input: Fields,
) {
  if (action === "search") {
    const found = yield* searchIssues(cwd, input);
    if (!found.ok) return found;
    return {
      ok: true as const,
      output: found.output,
      content: [
        `searched: ${found.output.rows.length} issue(s) in ${found.output.repo}`,
        ...found.output.rows.map((row) => `#${row.number} [${row.state}] ${row.title} ${row.url}`),
      ].join("\n"),
    };
  }

  const listed = yield* listLabels(cwd, input);
  if (!listed.ok) return listed;
  return {
    ok: true as const,
    output: listed.output,
    content: [
      `listed: ${listed.output.labels.length} label(s) in ${listed.output.repo}`,
      ...listed.output.labels.map((label) => label.name),
    ].join("\n"),
  };
});

const fileContent = (output: FileOutput): string =>
  [
    `${output.status}: ${output.created.length} created, ${output.skipped.length} skipped`,
    ...output.created.map((one) => `${one.url} (${one.key})`),
    ...(output.problems === undefined ? [] : [output.problems]),
  ].join("\n");

const executeIssues = (ctx: Plugin.Context) =>
  Effect.fn("spectre.issues.execute")(function* (input: typeof Input.Type, context: Tool.Context) {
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
      const report = yield* readReport(action, cwd, input);
      if (!report.ok) return yield* new Tool.Error({ message: report.problems });
      return { output: report.output, content: report.content } satisfies Result;
    }

    const repo = yield* resolveRepo(cwd, input.repo);
    if (!repo.ok) return yield* new Tool.Error({ message: repo.problems });
    if (action !== "dry-run") yield* assertPermission(ctx, context, "issues", [repo.repo]);

    const filed = yield* fileIssues(cwd, { ...input, repo: repo.repo, action });
    if (!filed.ok) return yield* new Tool.Error({ message: filed.problems });

    return { output: filed.output, content: fileContent(filed.output) } satisfies Result;
  });

interface IssuesInterface {
  readonly execute: (
    input: typeof Input.Type,
    context: Tool.Context,
  ) => Effect.Effect<Result, Tool.Error>;
}

export class Issues extends Context.Service<Issues, IssuesInterface>()("spectre/Issues") {}

const layerFor = (ctx: Plugin.Context) =>
  Layer.effect(
    Issues,
    Effect.gen(function* () {
      const process = yield* Process;
      return {
        execute: (input: typeof Input.Type, context: Tool.Context) =>
          executeIssues(ctx)(input, context).pipe(Effect.provideService(Process, process)),
      } satisfies IssuesInterface;
    }),
  );

export const issuesLayer = (ctx: Plugin.Context) => layerFor(ctx);

export const appLayer = (ctx: Plugin.Context) =>
  layerFor(ctx).pipe(Layer.provideMerge(Process.layer));

export const provideIssues = <A, E>(
  ctx: Plugin.Context,
  context: Context.Context<Issues> | undefined,
  program: Effect.Effect<A, E, Issues>,
): Effect.Effect<A, E, never> => provideWith(appLayer(ctx), context, program);
