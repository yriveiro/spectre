import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer, Schema } from "effect";
import { assertPermission } from "#tools/guard";
import { type JobData, jsonCodec, startJob } from "#tools/jobs";
import { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import { closePullRequest } from "./close";
import { type Fields, type Input, Input as InputSchema, type Output } from "./fields";
import { landPullRequests, landStatus } from "./land";
import { lint } from "./lint";
import { commitChanges, findingsText, openPullRequest, push, read, write } from "./read";
import { compose, composeCommit, type Draft } from "./render";
import { checkReviewers } from "./review";
import { stackPullRequests } from "./stack";

const Payload = Schema.Struct({
  cwd: Schema.String,
  input: InputSchema,
  ownerSessionID: Schema.optionalKey(Schema.String),
});
const payload = jsonCodec(Payload);

const publishBranch = Effect.fn("spectre.pr.publish")(function* (
  cwd: string,
  input: Fields,
  draft: Draft,
  committed: boolean | undefined,
) {
  const baseFail = {
    status: "failed" as const,
    ...(committed === undefined ? {} : { committed }),
    draft: false,
    directory: cwd,
  };

  const facts = yield* read(cwd, input.base);
  if (!facts.ok) return { ...baseFail, problems: facts.problems, pushed: false };

  const sent = yield* push(cwd, facts);
  if (sent.problems !== "") return { ...baseFail, problems: sent.problems, pushed: sent.pushed };

  const existing = yield* openPullRequest(cwd, facts.branch);
  if (existing.kind === "unreadable")
    return { ...baseFail, problems: existing.problems, pushed: sent.pushed };

  const wrote = yield* write(cwd, draft, facts.base, existing);
  if (!wrote.ok) return { ...baseFail, problems: wrote.problems, pushed: sent.pushed };

  return {
    status: existing.kind === "open" ? "updated" : "created",
    number: wrote.number,
    url: wrote.url,
    branch: facts.branch,
    base: facts.base,
    title: draft.title,
    body: draft.body,
    ...(committed === undefined ? {} : { committed }),
    pushed: sent.pushed,
    changed: wrote.changed,
    ...(wrote.problems === "" ? {} : { problems: wrote.problems }),
  } satisfies Output;
});

const runPipeline = Effect.fn("spectre.pr.run")(function* (
  ctx: Plugin.Context,
  ownerSessionID: string | undefined,
  cwd: string,
  input: Fields,
) {
  const draft = compose(input);
  const found = lint(input, draft);

  if (found.length > 0)
    return {
      status: "lint-failed",
      problems: findingsText(found),
      title: draft.title,
      body: draft.body,
    } satisfies Output;

  if (input.action === "compose") {
    return { status: "composed", title: draft.title, body: draft.body } satisfies Output;
  }

  const gate = yield* checkReviewers(ctx, ownerSessionID, input.reviewers);
  if (gate.kind !== "clear") {
    return {
      status: "failed",
      problems: gate.problems,
      committed: false,
      pushed: false,
      draft: false,
      directory: cwd,
    } satisfies Output;
  }

  let committed: boolean | undefined;
  if (input.commit !== undefined) {
    const res = yield* commitChanges(cwd, composeCommit(input, input.commit), input.commit.files);
    if (!res.ok) {
      return {
        status: "failed",
        problems: res.problems,
        committed: false,
        pushed: false,
        draft: false,
        directory: cwd,
      } satisfies Output;
    }
    committed = res.committed;
  }

  return yield* publishBranch(cwd, input, draft, committed);
});

const work = Effect.fn("spectre.pr.work")(function* (ctx: Plugin.Context, encoded: Schema.Json) {
  const decoded = yield* Effect.result(
    Effect.try({ try: () => payload.decode(encoded), catch: (cause) => cause }),
  );
  if (decoded._tag === "Failure") {
    const cause = decoded.failure;
    return {
      status: "failed" as const,
      problems: `the recorded job input could not be read: ${cause instanceof Error ? cause.message : String(cause)}`,
      pushed: false,
      draft: false,
    } satisfies Output;
  }
  const { cwd, input, ownerSessionID } = decoded.success;
  if (input.action === "close") return yield* closePullRequest(cwd, input);
  if (input.action === "stack") return yield* stackPullRequests(cwd, input);
  if (input.action === "land") return yield* landPullRequests(cwd, input);
  if (input.action === "land-status") return yield* landStatus(cwd, input);
  return yield* runPipeline(ctx, ownerSessionID, cwd, input);
});

type ProcessService = Context.Service.Shape<typeof Process>;

const beginWork = (ctx: Plugin.Context, process: ProcessService) =>
  Effect.fn("spectre.pr.begin")(function* (input: Input, context: Tool.Context) {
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
    if (input.action !== "compose") yield* assertPermission(ctx, context, "pr", [cwd]);
    return yield* startJob(
      payload.encode({
        cwd,
        input,
        ...(context?.sessionID === undefined ? {} : { ownerSessionID: context.sessionID }),
      }),
      (encoded) => work(ctx, encoded).pipe(Effect.provideService(Process, process)),
    );
  });

interface PrInterface {
  readonly begin: (
    input: Input,
    context: Tool.Context,
  ) => Effect.Effect<JobData<Schema.Json>, Tool.Error>;
  readonly work: (encoded: Schema.Json) => Effect.Effect<Output, never, Process>;
}

export class Pr extends Context.Service<Pr, PrInterface>()("spectre/Pr") {}

const layerFor = (ctx: Plugin.Context) =>
  Layer.effect(
    Pr,
    Effect.gen(function* () {
      const process = yield* Process;
      return {
        begin: (input: Input, context: Tool.Context) => beginWork(ctx, process)(input, context),
        work: (encoded: Schema.Json) => work(ctx, encoded),
      };
    }),
  );

export const prLayer = (ctx: Plugin.Context) => layerFor(ctx);

export const appLayer = (ctx: Plugin.Context) =>
  layerFor(ctx).pipe(Layer.provideMerge(Process.layer));

export const providePr = <A, E>(
  ctx: Plugin.Context,
  context: Context.Context<Pr | Process> | undefined,
  program: Effect.Effect<A, E, Pr | Process>,
): Effect.Effect<A, E, never> => provideWith(appLayer(ctx), context, program);
