import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Cause, Context, Effect, Layer, Option } from "effect";
import { assertPermission } from "#tools/guard";
import type { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import { type BrainService, brainAppLayer, snapshot } from "../brain";
import { NocturnaService, nocturnaAppLayer } from "../nocturna";
import type { PapercutsService } from "../papercuts";
import { board } from "./board";
import { composeBrain } from "./brain";
import { bytesOf } from "./check";
import { diagram, page, report } from "./compose";
import {
  type Composed,
  type DiffInput,
  emptyContentProblem,
  type Input as InputType,
  type Output,
  type RenderableContent,
  refused,
  type SessionContent,
} from "./content";
import { type BundleResult, bundle, type D3Resolver } from "./d3";
import { load, write } from "./evidence";
import { nocturnaBoard } from "./nocturna";
import { applyPatchOps, CANVAS_STATE_FILE, decodeCanvasState, encodeCanvasState } from "./patch";
import { pr as composePr } from "./pr";
import { create, preflight, readArtifact, update } from "./publish";
import type { Read, Input as ReadInput } from "./read";
import { read as readDiff, totalsOf } from "./read";
import { composeSession } from "./session";
import { buildSessionDag, readSessionTree } from "./session-graph";

type CanvasResult = { readonly output: typeof Output.Type };

const subjectOf = (
  input: DiffInput,
):
  | { readonly ok: true; readonly input: ReadInput }
  | { readonly ok: false; readonly problem: string } => {
  if (input.pr !== undefined) return { ok: true, input: { pr: input.pr } };
  if (input.url !== undefined) return { ok: true, input: { url: input.url } };
  if (input.base === undefined && input.head === undefined)
    return {
      ok: false,
      problem:
        "a diff needs one of `pr`, `url`, or `base` with `head`; none is inferred from the branch",
    };
  if (input.base === undefined || input.head === undefined)
    return { ok: false, problem: "a local diff needs both `base` and `head`; neither is inferred" };
  return { ok: true, input: { base: input.base, head: input.head } };
};

const problemOf = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = error.message;
    if (typeof message === "string") return message;
  }
  return String(error);
};

const attempt = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.result(program), (one) =>
    one._tag === "Success"
      ? { ok: true as const, value: one.success }
      : { ok: false as const, problem: problemOf(one.failure) },
  );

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

const buildSessionContent = (
  ctx: Plugin.Context,
  sessionID: Tool.Context["sessionID"],
  content: SessionContent,
  now: number,
  d3: D3Resolver,
): Effect.Effect<Composed> =>
  Effect.gen(function* () {
    const tree = yield* readSessionTree(
      ctx,
      content.sessionID ?? sessionID,
      content.includeChildren ?? true,
    );
    if (!tree.ok) return tree;
    const built = yield* attempt(
      composeSession(
        buildSessionDag(tree.value, () => now),
        d3,
      ),
    );
    return built.ok ? built.value : built;
  });

const buildContent = (
  ctx: Plugin.Context,
  sessionID: Tool.Context["sessionID"],
  content: RenderableContent,
  now: number,
  d3: D3Resolver,
): Effect.Effect<Composed, never, Process | BrainService> =>
  Effect.gen(function* () {
    const project = ctx.location.project.directory;
    switch (content.kind) {
      case "pr": {
        const evidence = yield* load(project, content.token);
        if (evidence === undefined)
          return {
            ok: false as const,
            problem: `no evidence for token ${content.token}; run \`diff\` again and use the token it returns`,
          };
        return composePr(evidence, content.review);
      }
      case "page": {
        const built = yield* attempt(page(content, d3));
        return built.ok ? built.value : { ok: false as const, problem: built.problem };
      }
      case "report":
        return report(content);
      case "diagram":
        return diagram(content);
      case "board": {
        const built = yield* attempt(board(project, content));
        return built.ok ? built.value : { ok: false as const, problem: built.problem };
      }
      case "brain": {
        const brainDirectory = yield* resolveBrainDirectory(ctx, sessionID);
        const snap = yield* attempt(snapshot(brainDirectory));
        if (!snap.ok) return { ok: false as const, problem: snap.problem };
        const built = yield* attempt(composeBrain(snap.value, content, d3));
        return built.ok ? built.value : { ok: false as const, problem: built.problem };
      }
      case "session":
        return yield* buildSessionContent(ctx, sessionID, content, now, d3);
      default: {
        const _exhaustive: never = content;
        return _exhaustive;
      }
    }
  });

const executeDiff = (
  ctx: Plugin.Context,
  input: DiffInput,
): Effect.Effect<{ output: Output }, never, Process> =>
  Effect.gen(function* () {
    const project = ctx.location.project.directory;
    const cwd = ctx.location.directory;
    const subject = subjectOf(input);
    if (!subject.ok) return { output: refused(subject.problem) };

    const read: Read = yield* readDiff(cwd, subject.input);
    if (read.status === "refused") return { output: refused(read.problem) };

    const wrote = yield* attempt(write(project, read));
    if (!wrote.ok) return { output: refused(wrote.problem) };

    return {
      output: {
        status: "read" as const,
        token: wrote.value.token,
        subject: read.subject,
        totals: totalsOf(read.files),
        cross: read.cross,
        files: wrote.value.rows,
        warnings: read.problems,
      },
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

const assertNocturnaReadPermission = (
  ctx: Plugin.Context,
  context: Tool.Context,
): Effect.Effect<
  { readonly ok: true } | { readonly ok: false; readonly problem: string },
  Tool.Error
> => {
  const assertPermission = ctx.permission?.assert;
  if (typeof assertPermission !== "function") {
    return Effect.succeed({
      ok: false as const,
      problem: "Nocturna telemetry requires read permission.",
    });
  }
  return assertPermission({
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
        if (Cause.hasDies(cause) || Cause.hasInterrupts(cause)) {
          return Effect.failCause(cause);
        }
        const failure = Option.getOrUndefined(Cause.findErrorOption(cause));
        if (!(failure instanceof Tool.Error)) return Effect.failCause(cause);
        const inspected = inspectPermissionError(failure);
        if (inspected.kind === "declined") return Effect.failCause(cause);
        return Effect.succeed({ ok: false as const, problem: inspected.problem });
      },
      onSuccess: () => Effect.succeed({ ok: true as const }),
    }),
  );
};

const resolveTargetContent = (
  ctx: Plugin.Context,
  context: Tool.Context,
  input: Exclude<InputType, DiffInput>,
  now: number,
): Effect.Effect<
  | { readonly ok: true; readonly content: RenderableContent }
  | { readonly ok: false; readonly problem: string },
  Tool.Error,
  NocturnaService | PapercutsService
> =>
  Effect.gen(function* () {
    if (input.action !== "patch") {
      const { content } = input;
      if (content.kind !== "nocturna") return { ok: true as const, content };
      const permitted = yield* assertNocturnaReadPermission(ctx, context);
      if (!permitted.ok) return permitted;
      const nocturna = yield* NocturnaService;
      return yield* nocturna
        .collect(
          {
            days: content.days,
            limit: content.limit,
            includeAnalyzed: content.includeAnalyzed,
          },
          context,
          now,
        )
        .pipe(
          Effect.matchCauseEffect({
            onFailure: (cause) =>
              Cause.hasInterrupts(cause) || isPermissionSignal(cause)
                ? Effect.failCause(cause)
                : Effect.logWarning("Nocturna telemetry collection failed", {
                    cause: Cause.pretty(cause),
                  }).pipe(
                    Effect.as({
                      ok: false as const,
                      problem: "Nocturna telemetry could not be collected.",
                    }),
                  ),
            onSuccess: ({ output }) =>
              Effect.succeed({ ok: true as const, content: nocturnaBoard(output) }),
          }),
        );
    }
    const existing = yield* readArtifact({ ctx, context, id: input.id });
    if (existing.status !== "read") return { ok: false as const, problem: existing.problem };
    const decoded = decodeCanvasState(existing.files);
    if (!decoded.ok) return decoded;
    return applyPatchOps(decoded.content, input.ops);
  });

const prepareTarget = (
  ctx: Plugin.Context,
  context: Tool.Context,
  input: Extract<InputType, { action: "publish" | "update" }>,
) =>
  Effect.gen(function* () {
    const ready = yield* preflight(ctx, input.action);
    if (!ready.ok || input.action !== "update" || input.content.kind !== "session") return ready;

    const existing = yield* readArtifact({ ctx, context, id: input.id });
    if (existing.status !== "read") return { ok: false as const, problem: existing.problem };
    if (existing.provider !== "local") {
      return { ok: false as const, problem: "Session DAGs can only update local artifacts." };
    }
    return ready;
  });

const executeCanvas = (ctx: Plugin.Context, clock: () => number, d3: D3Resolver) =>
  Effect.fn("spectre.canvas.execute")(function* (input: InputType, context: Tool.Context) {
    if (input.action === "diff") return yield* executeDiff(ctx, input);
    if (input.action !== "publish" && !input.id.startsWith("art_"))
      return {
        output: refused(`${input.action} id must be an artifact id that starts with \`art_\``),
      };

    if (input.action === "publish" || input.action === "update") {
      const ready = yield* prepareTarget(ctx, context, input);
      if (!ready.ok) return { output: refused(ready.problem) };
    }

    yield* assertPermission(ctx, context, "canvas", [ctx.location.project.directory]);

    const now = clock();
    const resolved = yield* resolveTargetContent(ctx, context, input, now);
    if (!resolved.ok) return { output: refused(resolved.problem) };

    const empty = emptyContentProblem(resolved.content);
    if (empty !== undefined) return { output: refused(empty) };

    const built: Composed = yield* buildContent(ctx, context.sessionID, resolved.content, now, d3);
    if (!built.ok) return { output: refused(built.problem) };

    const filesWithState: Readonly<Record<string, string>> =
      resolved.content.kind === "brain" || resolved.content.kind === "session"
        ? built.files
        : {
            ...built.files,
            [CANVAS_STATE_FILE]: encodeCanvasState(resolved.content),
          };

    const publication =
      input.action === "publish"
        ? yield* create({ ctx, context, title: built.title, files: filesWithState })
        : yield* update({ ctx, context, id: input.id, title: built.title, files: filesWithState });

    if (publication.status !== "published") return { output: refused(publication.problem) };

    return {
      output: {
        status: "published" as const,
        id: publication.id,
        url: publication.url,
        provider: publication.provider,
        title: publication.title,
        bytes: bytesOf(filesWithState),
        warnings: [...built.warnings],
      },
    } satisfies CanvasResult;
  });

interface CanvasInterface {
  readonly execute: (
    input: InputType,
    context: Tool.Context,
  ) => Effect.Effect<
    CanvasResult,
    Tool.Error,
    Process | BrainService | NocturnaService | PapercutsService
  >;
}

export class Canvas extends Context.Service<Canvas, CanvasInterface>()("spectre/Canvas") {}

const layerFor = (ctx: Plugin.Context, clock: () => number) =>
  Layer.effect(
    Canvas,
    Effect.gen(function* () {
      let memo: BundleResult | undefined;
      const d3: D3Resolver = Effect.fn("spectre.canvas.d3.memo")(function* () {
        if (memo !== undefined) return memo;
        const resolved = yield* bundle();
        if (resolved.ok) memo = resolved;
        return resolved;
      });
      return {
        execute: (input: InputType, context: Tool.Context) =>
          executeCanvas(ctx, clock, d3)(input, context),
      };
    }),
  );

const fallbackLayer = (ctx: Plugin.Context) =>
  Layer.mergeAll(layerFor(ctx, Date.now), brainAppLayer(ctx), nocturnaAppLayer(ctx));

export const canvasLayer = (ctx: Plugin.Context, clock: () => number = Date.now) =>
  layerFor(ctx, clock);

export const provideCanvas = <A, E>(
  ctx: Plugin.Context,
  context:
    | Context.Context<Canvas | BrainService | Process | NocturnaService | PapercutsService>
    | undefined,
  program: Effect.Effect<
    A,
    E,
    Canvas | BrainService | Process | NocturnaService | PapercutsService
  >,
): Effect.Effect<A, E, never> => provideWith(fallbackLayer(ctx), context, program);
