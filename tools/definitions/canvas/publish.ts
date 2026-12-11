import { Artifact, type Plugin, type Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";

/**
 * The only module that reaches the host's artifact tools. It resolves them from
 * the live registry at call time, so a flag change is respected without a
 * restart, and it maps every outcome to a value the canvas tool can report.
 * Every call goes through `context.tool.call`, so the host applies its tool checks and permission rules.
 *
 * `unavailable` is the flag-off path and `failed` is a host or provider error.
 * They stay separate because the fix differs: one is configuration, the other
 * is a bug or a provider problem.
 */
export type Publication =
  | {
      readonly status: "published";
      readonly id: string;
      readonly url: string;
      readonly provider: string;
      readonly title: string;
    }
  | { readonly status: "unavailable"; readonly problem: string }
  | { readonly status: "failed"; readonly problem: string };

export type ReadArtifact =
  | {
      readonly status: "read";
      readonly id: string;
      readonly title: string;
      readonly provider: string;
      readonly files: Readonly<Record<string, string>>;
    }
  | { readonly status: "unavailable"; readonly problem: string }
  | { readonly status: "failed"; readonly problem: string };

const unavailableProblem =
  "artifacts are off, so nothing was published. " +
  "The artifact tools are registered only when `experimental.artifacts` is true in opencode.json, " +
  "or when OPENCODE_FLAGS=artifacts. `diff` still works, and the page can be published after the flag is on.";

type RegistryTool = Tool.Info & { readonly id: string };

const findArtifactTool = (
  ctx: Plugin.Context,
  name: "artifact_create" | "artifact_update" | "artifact_read",
): Effect.Effect<RegistryTool | undefined> =>
  Effect.map(ctx.tool.list(), (tools) =>
    tools.find((tool) => tool.name === name && tool.options?.namespace === "opencode"),
  );

const hasMessage = (value: unknown): value is { readonly message: string } => {
  if (typeof value !== "object" || value === null) return false;
  if (!("message" in value)) return false;
  return typeof value.message === "string";
};

const messageOf = (error: unknown): string => (hasMessage(error) ? error.message : String(error));

/**
 * The raw `execute` returns the core `Artifact.Info` as its output. A decode
 * failure is `failed`, not a success with missing fields, and an empty `url`
 * is `failed`: the canvas tool reports an id and a URL it can stand behind, or
 * it reports nothing. The title is the host's, not the requested one.
 */
const toPublished = (output: unknown): Publication => {
  const decoded = Schema.decodeUnknownOption(Artifact.Info)(output);
  if (decoded._tag === "None") {
    return {
      status: "failed",
      problem: "the artifact tool returned an output that is not an Artifact.Info.",
    };
  }
  const info = decoded.value;
  if (info.url.length === 0) {
    return { status: "failed", problem: "the artifact tool returned an empty url." };
  }
  return {
    status: "published",
    id: info.id,
    url: info.url,
    provider: info.provider,
    title: info.title,
  };
};

type RunOutcome =
  | { readonly ok: true; readonly value: Publication }
  | { readonly ok: false; readonly problem: string };

/** A host `Tool.Error` keeps its message in `failed`. */
const run = Effect.fn("Canvas.artifact.run")(function* (
  name: string,
  input: Record<string, unknown>,
  context: Tool.Context,
) {
  const called = yield* Effect.result(context.tool.call(name, input));
  const outcome: RunOutcome =
    called._tag === "Success"
      ? { ok: true, value: toPublished(called.success.output) }
      : { ok: false, problem: messageOf(called.failure) };
  if (!outcome.ok) return { status: "failed", problem: outcome.problem } satisfies Publication;
  return outcome.value;
});

export type CreateInput = {
  readonly ctx: Plugin.Context;
  readonly context: Tool.Context;
  readonly title: string;
  readonly files: Readonly<Record<string, string>>;
};

export type UpdateInput = CreateInput & { readonly id: string };

export const preflight = Effect.fn("Canvas.artifact.preflight")(function* (
  ctx: Plugin.Context,
  action: "publish" | "update",
) {
  const required = action === "publish" ? "artifact_create" : "artifact_update";
  const tool = yield* findArtifactTool(ctx, required);
  if (tool === undefined) {
    return { ok: false as const, problem: unavailableProblem };
  }
  return { ok: true as const };
});

export const create = Effect.fn("Canvas.artifact.create")(function* (input: CreateInput) {
  const tool = yield* findArtifactTool(input.ctx, "artifact_create");
  if (tool === undefined)
    return { status: "unavailable", problem: unavailableProblem } satisfies Publication;
  return yield* run(
    tool.name,
    { title: input.title, files: input.files, entry: "index.html", provider: "local" },
    input.context,
  );
});

export const update = Effect.fn("Canvas.artifact.update")(function* (input: UpdateInput) {
  const tool = yield* findArtifactTool(input.ctx, "artifact_update");
  if (tool === undefined)
    return { status: "unavailable", problem: unavailableProblem } satisfies Publication;
  return yield* run(
    tool.name,
    { id: input.id, title: input.title, files: input.files, entry: "index.html" },
    input.context,
  );
});

const ReadContent = Schema.Struct({
  info: Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    provider: Schema.String,
  }),
  files: Schema.Record(Schema.String, Schema.String),
});

const toReadArtifact = (output: unknown): ReadArtifact => {
  const decoded = Schema.decodeUnknownOption(ReadContent)(output);
  if (decoded._tag === "None") {
    return {
      status: "failed",
      problem: "the artifact_read tool returned an output that is not an Artifact.Content.",
    };
  }
  return {
    status: "read",
    id: decoded.value.info.id,
    title: decoded.value.info.title,
    provider: decoded.value.info.provider,
    files: decoded.value.files,
  };
};

export const readArtifact = Effect.fn("Canvas.artifact.read")(function* (input: {
  readonly ctx: Plugin.Context;
  readonly context: Tool.Context;
  readonly id: string;
}) {
  const tool = yield* findArtifactTool(input.ctx, "artifact_read");
  if (tool === undefined)
    return { status: "unavailable", problem: unavailableProblem } satisfies ReadArtifact;
  const called = yield* Effect.result(input.context.tool.call(tool.name, { id: input.id }));
  const outcome:
    | { readonly ok: true; readonly value: ReadArtifact }
    | { readonly ok: false; readonly problem: string } =
    called._tag === "Success"
      ? { ok: true, value: toReadArtifact(called.success.output) }
      : { ok: false as const, problem: messageOf(called.failure) };
  if (!outcome.ok) return { status: "failed", problem: outcome.problem } satisfies ReadArtifact;
  return outcome.value;
});
