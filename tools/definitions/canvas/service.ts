import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Cause, Context, Effect, Layer, Option } from "effect";
import { assertPermission } from "#tools/guard";
import type { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import { type BrainService, brainAppLayer, snapshot } from "../brain";
import { NocturnaService, nocturnaAppLayer } from "../nocturna";
import {
  type ArtifactError,
  ArtifactUnavailable,
  create as artifactCreate,
  update as artifactUpdate,
  preflight,
  readArtifact,
} from "./artifact";
import { type AssetAttachment, Assets, type AssetsShape, assetsLayer } from "./assets";
import {
  commandFromInput,
  type DiffTarget,
  type Input as InputType,
  type NormalizedContent,
  normalizeContent,
  type Output,
  type PatchPlan,
  refused,
  type StoredDocument,
} from "./contract";
import { load as loadEvidence, write as writeEvidence } from "./diff/evidence";
import { type Read, type Input as ReadInput, read as readDiff, totalsOf } from "./diff/read";
import { type Plan, renderPlan } from "./document";
import { applyPatch, CANVAS_STATE_FILE, decodeCanvasState, encodeCanvasState } from "./patch";
import { diagnostic, fail, type Outcome, type Problem, problem, succeed } from "./problem";
import { boardPlan } from "./producers/board";
import { brainPlan } from "./producers/brain";
import { nocturnaBoard } from "./producers/nocturna";
import { prPlan } from "./producers/pr";
import { sessionPlan } from "./producers/session";
import { buildSessionDag, readSessionTree } from "./producers/session-graph";
import { authoredPlan } from "./render/documents";
import { bytesOf } from "./render/html";
import { layoutPlan } from "./render/layout";
import { verifyPlan } from "./verify";

type CanvasResult = { readonly output: Output };

const artifactDiagnostic = (error: ArtifactError) =>
  diagnostic(
    error instanceof ArtifactUnavailable ? "canvas/artifact-unavailable" : "canvas/artifact-failed",
    error.message,
  );

const problemOutput = (failure: Problem): CanvasResult => ({ output: refused(failure) });

const errorMessage = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = error.message;
    if (typeof message === "string") return message;
  }
  return String(error);
};

const resolveBrainDirectory = (
  ctx: Plugin.Context,
  sessionID: Tool.Context["sessionID"],
): Effect.Effect<string> =>
  Effect.gen(function* () {
    const fallback = ctx.location.directory ?? ctx.location.project.directory;
    if (typeof ctx.session?.get !== "function") return fallback;
    const found = yield* Effect.result(ctx.session.get({ sessionID }));
    if (found._tag === "Failure") return fallback;
    return found.success?.location?.directory ?? fallback;
  });

const executeDiff = (
  ctx: Plugin.Context,
  target: DiffTarget,
): Effect.Effect<{ readonly output: Output }, never, Process> =>
  Effect.gen(function* () {
    const project = ctx.location.project.directory;
    const cwd = ctx.location.directory;
    const readInput: ReadInput =
      target.kind === "pull-request"
        ? { pr: target.number }
        : target.kind === "url"
          ? { url: target.url }
          : { base: target.base, head: target.head };

    const read: Read = yield* readDiff(cwd, readInput);
    if (read.status === "refused")
      return problemOutput(
        problem(
          diagnostic("diff/refused", read.problem, {
            repair:
              "pass one explicit target: a pull request number, a GitHub PR URL, or local base and head refs",
          }),
        ),
      );

    const wrote = yield* Effect.result(writeEvidence(project, read));
    if (wrote._tag === "Failure")
      return problemOutput(
        problem(
          diagnostic("canvas/evidence-invalid", wrote.failure.message, {
            repair: "remove the unreadable cache entry and run diff again",
          }),
        ),
      );

    const evidence = wrote.success;
    return {
      output: {
        status: "read" as const,
        token: evidence.token,
        subject: read.subject,
        totals: totalsOf(read.files),
        cross: read.cross,
        files: evidence.rows,
        warnings: read.problems,
      } satisfies Output,
    };
  });

const PERMISSION_SIGNALS = new Set<unknown>([
  "Permission.DeclinedError",
  "Permission.CorrectedError",
]);

const isPermissionSignal = (cause: Cause.Cause<unknown>): boolean =>
  cause.reasons.some((reason) => {
    const item = Cause.isDieReason(reason)
      ? reason.defect
      : Cause.isFailReason(reason)
        ? reason.error
        : undefined;
    const candidate = item instanceof Tool.Error ? item.error : item;
    return (
      typeof candidate === "object" &&
      candidate !== null &&
      "_tag" in candidate &&
      PERMISSION_SIGNALS.has(candidate._tag)
    );
  });

const inspectPermissionError = (
  error: Tool.Error,
): { readonly kind: "declined" } | { readonly kind: "refused"; readonly problem: string } => {
  const inner = error.error;
  if (typeof inner === "object" && inner !== null && "_tag" in inner) {
    if (inner._tag === "Permission.DeclinedError") return { kind: "declined" };
    if (inner._tag === "Permission.CorrectedError") {
      const raw =
        "feedback" in inner && typeof inner.feedback === "string" ? inner.feedback : error.message;
      const trimmed = raw.trim();
      if (trimmed !== "") return { kind: "refused", problem: trimmed };
    }
  }
  return { kind: "refused", problem: "Nocturna telemetry requires read permission." };
};

const assertReadPermissionWithCause = (
  ctx: Plugin.Context,
  context: Tool.Context,
): Effect.Effect<Outcome<true>, Tool.Error> => {
  const assert = ctx.permission?.assert;
  if (typeof assert !== "function") {
    return Effect.succeed(
      fail(diagnostic("canvas/nocturna", "Nocturna telemetry requires read permission.")),
    );
  }
  return assert({
    sessionID: context.sessionID,
    ...(context.agent === undefined ? {} : { agent: context.agent }),
    action: "read",
    resources: ["*"],
    ...(context.messageID !== undefined && context.id !== undefined
      ? { source: { type: "tool" as const, messageID: context.messageID, id: context.id } }
      : {}),
  }).pipe(
    Effect.matchCauseEffect({
      onFailure: (cause) => {
        if (Cause.hasDies(cause) || Cause.hasInterrupts(cause)) return Effect.failCause(cause);
        const failure = Option.getOrUndefined(Cause.findErrorOption(cause));
        if (!(failure instanceof Tool.Error)) return Effect.failCause(cause);
        const inspected = inspectPermissionError(failure);
        if (inspected.kind === "declined") return Effect.failCause(cause);
        return Effect.succeed(fail(diagnostic("canvas/nocturna", inspected.problem)));
      },
      onSuccess: () => Effect.succeed(succeed(true as const)),
    }),
  );
};

const nocturnaOptions = (content: {
  readonly days?: number;
  readonly limit?: number;
  readonly includeAnalyzed?: boolean;
}) => ({
  ...(content.days === undefined ? {} : { days: content.days }),
  ...(content.limit === undefined ? {} : { limit: content.limit }),
  ...(content.includeAnalyzed === undefined ? {} : { includeAnalyzed: content.includeAnalyzed }),
});

const resolveContent = (
  ctx: Plugin.Context,
  context: Tool.Context,
  content: NormalizedContent,
  now: number,
): Effect.Effect<Outcome<NormalizedContent>, Tool.Error, NocturnaService> =>
  Effect.gen(function* () {
    if (content.kind !== "nocturna") return succeed(content);
    const permitted = yield* assertReadPermissionWithCause(ctx, context);
    if (permitted._tag === "Failure") return permitted;
    const nocturna = yield* NocturnaService;
    return yield* nocturna.collect(nocturnaOptions(content), context, now).pipe(
      Effect.matchCauseEffect({
        onFailure: (cause) =>
          Cause.hasInterrupts(cause) || isPermissionSignal(cause)
            ? Effect.failCause(cause)
            : Effect.logWarning("Nocturna telemetry collection failed", {
                cause: Cause.pretty(cause),
              }).pipe(
                Effect.as(
                  fail(diagnostic("canvas/nocturna", "Nocturna telemetry could not be collected.")),
                ),
              ),
        onSuccess: ({ output }) => {
          const board = nocturnaBoard(output);
          return Effect.succeed(normalizeContent(board as never));
        },
      }),
    );
  });

type Delivery = { readonly action: "publish" } | { readonly action: "update"; readonly id: string };

const deliver = (
  ctx: Plugin.Context,
  context: Tool.Context,
  delivery: Delivery,
  plan: Plan,
  stored: StoredDocument | undefined,
  assets: AssetsShape,
): Effect.Effect<CanvasResult, Tool.Error> =>
  Effect.gen(function* () {
    const html = renderPlan(plan);
    const files: Readonly<Record<string, string>> = { "index.html": html };
    const attached: Outcome<AssetAttachment> = yield* assets.attach(plan, files);
    if (attached._tag === "Failure") return problemOutput(attached.failure);

    const verified = verifyPlan(plan, attached.success.files, {
      notices: attached.success.notices,
      attached: attached.success.attached,
    });
    if (verified._tag === "Failure") return problemOutput(verified.failure);

    const filesWithState: Readonly<Record<string, string>> =
      stored === undefined
        ? verified.success.files
        : { ...verified.success.files, [CANVAS_STATE_FILE]: encodeCanvasState(stored) };

    const publication =
      delivery.action === "publish"
        ? yield* Effect.result(
            artifactCreate({
              ctx,
              context,
              title: String(verified.success.title),
              files: filesWithState,
            }),
          )
        : yield* Effect.result(
            artifactUpdate({
              ctx,
              context,
              id: delivery.id,
              title: String(verified.success.title),
              files: filesWithState,
            }),
          );

    if (publication._tag === "Failure")
      return problemOutput(problem(artifactDiagnostic(publication.failure)));

    return {
      output: {
        status: "published" as const,
        id: publication.success.id,
        url: publication.success.url,
        provider: publication.success.provider,
        title: publication.success.title,
        bytes: bytesOf(filesWithState),
        warnings: verified.success.warnings.map((one) => one.message),
      } satisfies Output,
    };
  });

const prepareTarget = (
  ctx: Plugin.Context,
  context: Tool.Context,
  action: "publish" | "update",
  content: NormalizedContent,
  id: string | undefined,
): Effect.Effect<Outcome<true>, Tool.Error> =>
  Effect.gen(function* () {
    const checked = yield* Effect.result(preflight(ctx, action));
    if (checked._tag === "Failure")
      return fail(diagnostic("canvas/artifact-unavailable", checked.failure.message));
    if (action === "update" && content.kind === "session") {
      if (id === undefined)
        return fail(
          diagnostic("canvas/id", "update id must be an artifact id that starts with `art_`"),
        );
      const existing = yield* Effect.result(readArtifact({ ctx, context, id }));
      if (existing._tag === "Failure") return fail(artifactDiagnostic(existing.failure));
      if (existing.success.provider !== "local")
        return fail(
          diagnostic(
            "canvas/session-update-provider",
            "Session DAGs can only update local artifacts.",
          ),
        );
    }
    return succeed(true as const);
  });

const planForStored = (
  ctx: Plugin.Context,
  _context: Tool.Context,
  doc: StoredDocument,
  _now: number,
): Effect.Effect<Outcome<Plan>, never, Process | BrainService> =>
  Effect.gen(function* () {
    const project = ctx.location.project.directory;
    switch (doc.kind) {
      case "page":
      case "report":
      case "diagram": {
        const planned = authoredPlan(doc);
        if (planned._tag === "Failure") return planned;
        return succeed(planned.success);
      }
      case "board": {
        const planned = yield* boardPlan(project, doc);
        return planned;
      }
      case "layout":
        return layoutPlan(doc);
      case "pr": {
        const evidence = yield* loadEvidence(project, String(doc.token));
        if (evidence === undefined)
          return fail(
            diagnostic(
              "canvas/evidence-missing",
              `no evidence for token ${String(doc.token)}; run \`diff\` again and use the token it returns`,
              { repair: "call diff, then publish with the token it returns" },
            ),
          );
        const planned = prPlan(evidence, doc.review);
        if (planned._tag === "Failure") return planned;
        return succeed(planned.success);
      }
      default: {
        const _exhaustive: never = doc;
        return _exhaustive;
      }
    }
  });

const executePublishOrUpdate = (
  ctx: Plugin.Context,
  context: Tool.Context,
  command:
    | { readonly action: "publish"; readonly content: NormalizedContent }
    | {
        readonly action: "update";
        readonly id: string;
        readonly content: NormalizedContent;
      },
  now: number,
  assets: AssetsShape,
): Effect.Effect<CanvasResult, Tool.Error, Process | BrainService | NocturnaService> =>
  Effect.gen(function* () {
    const id = command.action === "update" ? command.id : undefined;
    const ready = yield* prepareTarget(ctx, context, command.action, command.content, id);
    if (ready._tag === "Failure") return problemOutput(ready.failure);

    yield* assertPermission(ctx, context, "canvas", [ctx.location.project.directory]);

    const resolved = yield* resolveContent(ctx, context, command.content, now);
    if (resolved._tag === "Failure") return problemOutput(resolved.failure);
    const content = resolved.success;
    const project = ctx.location.project.directory;

    let planned: Outcome<Plan>;
    let stored: StoredDocument | undefined;

    switch (content.kind) {
      case "page":
      case "report":
      case "diagram":
        stored = content;
        planned = authoredPlan(content);
        break;
      case "board":
        stored = content;
        planned = yield* boardPlan(project, content);
        break;
      case "layout":
        stored = content;
        planned = layoutPlan(content);
        break;
      case "pr": {
        stored = content;
        const evidence = yield* loadEvidence(project, String(content.token));
        if (evidence === undefined)
          planned = fail(
            diagnostic(
              "canvas/evidence-missing",
              `no evidence for token ${String(content.token)}; run \`diff\` again and use the token it returns`,
            ),
          );
        else {
          const result = prPlan(evidence, content.review);
          planned = result._tag === "Failure" ? result : succeed(result.success);
        }
        break;
      }
      case "brain": {
        const brainDirectory = yield* resolveBrainDirectory(ctx, context.sessionID);
        const snap = yield* Effect.result(snapshot(brainDirectory));
        if (snap._tag === "Failure") {
          planned = fail(diagnostic("canvas/brain-unavailable", errorMessage(snap.failure)));
        } else {
          const result = brainPlan(snap.success, content);
          planned = result;
        }
        break;
      }
      case "session": {
        const tree = yield* readSessionTree(
          ctx,
          content.sessionID ?? context.sessionID,
          content.includeChildren ?? true,
        );
        if (tree._tag === "Failure") planned = tree;
        else {
          const payload = buildSessionDag(tree.success, () => now);
          planned = succeed(sessionPlan(payload));
        }
        break;
      }
      case "nocturna":
        planned = fail(
          diagnostic("canvas/nocturna", "Nocturna content was not resolved to a board"),
        );
        break;
      default: {
        const _exhaustive: never = content;
        planned = _exhaustive;
      }
    }

    if (planned._tag === "Failure") return problemOutput(planned.failure);
    return yield* deliver(
      ctx,
      context,
      command.action === "publish" ? { action: "publish" } : { action: "update", id: command.id },
      planned.success,
      stored,
      assets,
    );
  });

const executePatch = (
  ctx: Plugin.Context,
  context: Tool.Context,
  id: string,
  patch: PatchPlan,
  now: number,
  assets: AssetsShape,
): Effect.Effect<CanvasResult, Tool.Error, Process | BrainService> =>
  Effect.gen(function* () {
    yield* assertPermission(ctx, context, "canvas", [ctx.location.project.directory]);

    const read = yield* Effect.result(readArtifact({ ctx, context, id }));
    if (read._tag === "Failure") return problemOutput(problem(artifactDiagnostic(read.failure)));

    const decoded = decodeCanvasState(read.success.files);
    if (decoded._tag === "Failure") return problemOutput(decoded.failure);

    const patched = applyPatch(decoded.success, patch);
    if (patched._tag === "Failure") return problemOutput(patched.failure);

    const doc = patched.success;
    const planned = yield* planForStored(ctx, context, doc, now);
    if (planned._tag === "Failure") return problemOutput(planned.failure);

    return yield* deliver(ctx, context, { action: "update", id }, planned.success, doc, assets);
  });

const executeCanvas = (ctx: Plugin.Context, clock: () => number, assets: AssetsShape) =>
  Effect.fn("spectre.canvas.execute")(function* (input: InputType, context: Tool.Context) {
    const command = commandFromInput(input);
    if (command._tag === "Failure") return problemOutput(command.failure);

    const now = clock();
    switch (command.success.action) {
      case "diff":
        return yield* executeDiff(ctx, command.success.target);
      case "publish":
        return yield* executePublishOrUpdate(
          ctx,
          context,
          { action: "publish", content: command.success.content },
          now,
          assets,
        );
      case "update":
        return yield* executePublishOrUpdate(
          ctx,
          context,
          { action: "update", id: String(command.success.id), content: command.success.content },
          now,
          assets,
        );
      case "patch":
        return yield* executePatch(
          ctx,
          context,
          String(command.success.id),
          command.success.patch,
          now,
          assets,
        );
      default: {
        const _exhaustive: never = command.success;
        return _exhaustive;
      }
    }
  });

interface CanvasInterface {
  readonly execute: (
    input: InputType,
    context: Tool.Context,
  ) => Effect.Effect<CanvasResult, Tool.Error, Process | BrainService | NocturnaService>;
}

export class Canvas extends Context.Service<Canvas, CanvasInterface>()("spectre/Canvas") {}

const layerFor = (ctx: Plugin.Context, clock: () => number) =>
  Layer.effect(
    Canvas,
    Effect.gen(function* () {
      const assets = yield* Assets;
      return {
        execute: (input: InputType, context: Tool.Context) =>
          executeCanvas(ctx, clock, assets)(input, context),
      };
    }),
  ).pipe(Layer.provide(assetsLayer));

const fallbackLayer = (ctx: Plugin.Context) =>
  Layer.mergeAll(layerFor(ctx, Date.now), brainAppLayer(ctx), nocturnaAppLayer(ctx));

export const canvasLayer = (ctx: Plugin.Context, clock: () => number = Date.now) =>
  layerFor(ctx, clock);

export const provideCanvas = <A, E>(
  ctx: Plugin.Context,
  context: Context.Context<Canvas | BrainService | Process | NocturnaService> | undefined,
  program: Effect.Effect<A, E, Canvas | BrainService | Process | NocturnaService>,
): Effect.Effect<A, E, never> => provideWith(fallbackLayer(ctx), context, program);
