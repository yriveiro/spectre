import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer } from "effect";
import { assertPermission } from "#tools/guard";
import { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import type {
  CloseFields,
  CommentFields,
  EditFields,
  Fields,
  FileOutput,
  Input,
  LabelFields,
  Output,
  ProjectFields,
  SearchFields,
  ViewFields,
  ViewOutput,
} from "./fields";
import { fileIssues } from "./file";
import { resolveTarget } from "./forge";
import { closeIssue, commentIssue, editIssue, viewIssue } from "./lifecycle";
import { setProjectField } from "./project";
import { listLabels, searchIssues } from "./read";
import { resolveRepo } from "./repo";

type Result = Tool.Result<typeof Output>;

const fileContent = (output: FileOutput): string =>
  [
    `${output.status}: ${output.created.length} created, ${output.skipped.length} skipped`,
    ...output.created.map((one) => `${one.url} (${one.key})`),
    ...(output.problems === undefined ? [] : [output.problems]),
  ].join("\n");

const viewResult = (output: ViewOutput): Result => ({
  output,
  content: [
    `viewed: #${output.number} [${output.state}] ${output.title} ${output.url}`,
    ...(output.labels.length === 0 ? [] : [`labels: ${output.labels.join(", ")}`]),
    output.body,
  ].join("\n"),
});

const resolveCwd = Effect.fn("spectre.issues.cwd")(function* (
  ctx: Plugin.Context,
  context: Tool.Context,
  explicitInput: string | undefined,
) {
  let cwd: string = ctx.location.directory;
  const explicit = explicitInput?.trim();
  if (explicit !== undefined && explicit !== "") {
    cwd = explicit;
  } else if (context?.sessionID !== undefined && typeof ctx.session?.get === "function") {
    const info = yield* Effect.result(ctx.session.get({ sessionID: context.sessionID }));
    if (info._tag === "Success" && info.success.location.directory !== "") {
      cwd = info.success.location.directory;
    }
  }
  return cwd;
});

const searchAction = Effect.fn("spectre.issues.searchAction")(function* (
  cwd: string,
  input: SearchFields,
) {
  const found = yield* searchIssues(cwd, input);
  if (!found.ok) return yield* new Tool.Error({ message: found.problems });
  const rows = found.output.rows.map(
    (row) => `#${row.number} [${row.state}] ${row.title} ${row.url}`,
  );
  return {
    output: found.output,
    content: [
      `searched: ${found.output.rows.length} issue(s) in ${found.output.repo}`,
      ...rows,
    ].join("\n"),
  } satisfies Result;
});

const labelsAction = Effect.fn("spectre.issues.labelsAction")(function* (
  cwd: string,
  input: LabelFields,
) {
  const listed = yield* listLabels(cwd, input);
  if (!listed.ok) return yield* new Tool.Error({ message: listed.problems });
  return {
    output: listed.output,
    content: [
      `listed: ${listed.output.labels.length} label(s) in ${listed.output.repo}`,
      ...listed.output.labels.map((label) => label.name),
    ].join("\n"),
  } satisfies Result;
});

const fileAction = Effect.fn("spectre.issues.fileAction")(function* (
  ctx: Plugin.Context,
  context: Tool.Context,
  cwd: string,
  input: Fields,
) {
  const repo = yield* resolveRepo(cwd, input.repo);
  if (!repo.ok) return yield* new Tool.Error({ message: repo.problems });
  if (input.action !== "dry-run") yield* assertPermission(ctx, context, "issues-file", [repo.repo]);

  const filed = yield* fileIssues(cwd, { ...input, repo: repo.repo });
  if (!filed.ok) return yield* new Tool.Error({ message: filed.problems });
  return { output: filed.output, content: fileContent(filed.output) } satisfies Result;
});

const editResult = Effect.fn("spectre.issues.editResult")(function* (
  cwd: string,
  repo: string,
  input: EditFields,
) {
  const edited = yield* editIssue(cwd, repo, input);
  if (!edited.ok) return yield* new Tool.Error({ message: edited.problems });
  return {
    output: edited.output,
    content: `${edited.output.status}: #${edited.output.number} in ${edited.output.repo}`,
  } satisfies Result;
});

const commentResult = Effect.fn("spectre.issues.commentResult")(function* (
  cwd: string,
  repo: string,
  input: CommentFields,
) {
  const commented = yield* commentIssue(cwd, repo, input);
  if (!commented.ok) return yield* new Tool.Error({ message: commented.problems });
  const url = commented.output.url;
  return {
    output: commented.output,
    content: `commented: #${commented.output.number}${url === undefined ? "" : ` ${url}`}`,
  } satisfies Result;
});

const closeResult = Effect.fn("spectre.issues.closeResult")(function* (
  cwd: string,
  repo: string,
  input: CloseFields,
) {
  const closed = yield* closeIssue(cwd, repo, input);
  if (!closed.ok) return yield* new Tool.Error({ message: closed.problems });
  return {
    output: closed.output,
    content: `${closed.output.changed ? "closed" : "already closed"}: #${closed.output.number} in ${closed.output.repo}`,
  } satisfies Result;
});

const projectResult = Effect.fn("spectre.issues.projectResult")(function* (
  cwd: string,
  repo: string,
  input: ProjectFields,
) {
  const updated = yield* setProjectField(cwd, repo, input);
  if (!updated.ok) return yield* new Tool.Error({ message: updated.problems });
  return {
    output: updated.output,
    content: `${updated.output.status}: #${updated.output.number} ${updated.output.field}=${updated.output.value} on project #${updated.output.project} in ${updated.output.repo}`,
  } satisfies Result;
});

const githubAction = Effect.fn("spectre.issues.githubAction")(function* (
  ctx: Plugin.Context,
  context: Tool.Context,
  cwd: string,
  input: ViewFields | EditFields | CommentFields | CloseFields | ProjectFields,
) {
  const target = yield* resolveTarget(cwd, input.repo);
  if (!target.ok) return yield* new Tool.Error({ message: target.problems });
  if (target.target.forge !== "github") {
    return yield* new Tool.Error({
      message: `\`${input.action}\` needs GitHub; origin is a GitLab repository`,
    });
  }
  const repo = target.target.repo;

  if (input.action === "view") {
    const viewed = yield* viewIssue(cwd, repo, input.number);
    if (!viewed.ok) return yield* new Tool.Error({ message: viewed.problems });
    return viewResult(viewed.output);
  }

  yield* assertPermission(ctx, context, "issues", [repo]);
  if (input.action === "edit") return yield* editResult(cwd, repo, input);
  if (input.action === "comment") return yield* commentResult(cwd, repo, input);
  if (input.action === "close") return yield* closeResult(cwd, repo, input);
  return yield* projectResult(cwd, repo, input);
});

const isFileAction = (input: typeof Input.Type): input is Fields =>
  input.action === undefined || input.action === "file" || input.action === "dry-run";

const executeIssues = (ctx: Plugin.Context) =>
  Effect.fn("spectre.issues.execute")(function* (input: typeof Input.Type, context: Tool.Context) {
    const cwd = yield* resolveCwd(ctx, context, input.cwd);
    if (input.action === "search") return yield* searchAction(cwd, input);
    if (input.action === "labels") return yield* labelsAction(cwd, input);
    if (isFileAction(input)) return yield* fileAction(ctx, context, cwd, input);
    return yield* githubAction(ctx, context, cwd, input);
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
