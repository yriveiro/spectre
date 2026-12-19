import { Artifact, type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";

/**
 * The one artifact gateway. Every artifact create, update, and read goes
 * through the host's local artifact tools via `context.tool.call`, addressed by
 * the live registry entry's id; the entry is always `index.html` and the
 * provider is always `local`.
 */

export const UNAVAILABLE_PROBLEM =
  "artifacts are off, so nothing was published. " +
  "The artifact tools are registered only when `experimental.artifacts` is true in opencode.json, " +
  "or when OPENCODE_FLAGS=artifacts. `diff` still works, and the page can be published after the flag is on.";

export class ArtifactUnavailable extends Schema.TaggedError<ArtifactUnavailable>()(
  "Canvas.ArtifactUnavailable",
  {
    message: Schema.String,
  },
) {}

export class ArtifactFailed extends Schema.TaggedError<ArtifactFailed>()("Canvas.ArtifactFailed", {
  message: Schema.String,
}) {}

export type ArtifactError = ArtifactUnavailable | ArtifactFailed;

export type Publication = {
  readonly status: "published";
  readonly id: string;
  readonly url: string;
  readonly provider: string;
  readonly title: string;
};

export type ReadArtifact = {
  readonly status: "read";
  readonly id: string;
  readonly title: string;
  readonly provider: string;
  readonly files: Readonly<Record<string, string>>;
};

type ArtifactToolName = "artifact_create" | "artifact_update" | "artifact_read";

type RegistryTool = Tool.Info & { readonly id: string };

type HostArtifactTool = {
  readonly name: ArtifactToolName;
  readonly callName: string;
};

const resolveArtifactTool = (
  tools: ReadonlyArray<RegistryTool>,
  name: ArtifactToolName,
): HostArtifactTool | undefined => {
  const found = tools.find((tool) => tool.name === name && tool.options?.namespace === "opencode");
  return found === undefined ? undefined : { name, callName: found.id };
};

const findArtifactTool = (
  ctx: Plugin.Context,
  name: ArtifactToolName,
): Effect.Effect<HostArtifactTool | undefined> =>
  Effect.map(ctx.tool.list(), (tools) => resolveArtifactTool(tools, name));

const hasMessage = (value: unknown): value is { readonly message: string } => {
  if (typeof value !== "object" || value === null) return false;
  if (!("message" in value)) return false;
  return typeof value.message === "string";
};

const messageOf = (error: unknown): string => (hasMessage(error) ? error.message : String(error));

const missingHostToolMessage = (callName: string) =>
  `No tool named "${callName}" is available to this call.`;

const isMissingHostTool = (error: unknown, callName: string): boolean =>
  error instanceof Tool.Error && error.message === missingHostToolMessage(callName);

const artifactFailure = (tool: HostArtifactTool, error: unknown): ArtifactError =>
  isMissingHostTool(error, tool.callName)
    ? new ArtifactUnavailable({ message: UNAVAILABLE_PROBLEM })
    : new ArtifactFailed({ message: messageOf(error) });

const toPublished = (output: unknown): Effect.Effect<Publication, ArtifactFailed> => {
  const decoded = Schema.decodeUnknownOption(Artifact.Info)(output);
  if (decoded._tag === "None") {
    return Effect.fail(
      new ArtifactFailed({
        message: "the artifact tool returned an output that is not an Artifact.Info.",
      }),
    );
  }
  const info = decoded.value;
  if (info.url.length === 0) {
    return Effect.fail(new ArtifactFailed({ message: "the artifact tool returned an empty url." }));
  }
  return Effect.succeed({
    status: "published",
    id: info.id,
    url: info.url,
    provider: info.provider,
    title: info.title,
  });
};

const callArtifactTool = (
  tool: HostArtifactTool,
  input: Record<string, unknown>,
  context: Tool.Context,
): Effect.Effect<unknown, ArtifactError> =>
  Effect.gen(function* () {
    const called = yield* Effect.result(context.tool.call(tool.callName, input));
    if (called._tag === "Failure") return yield* Effect.fail(artifactFailure(tool, called.failure));
    return called.success.output;
  });

const runArtifact = (
  tool: HostArtifactTool,
  input: Record<string, unknown>,
  context: Tool.Context,
): Effect.Effect<Publication, ArtifactError> =>
  Effect.gen(function* () {
    return yield* toPublished(yield* callArtifactTool(tool, input, context));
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
  if (tool === undefined)
    return yield* Effect.fail(new ArtifactUnavailable({ message: UNAVAILABLE_PROBLEM }));
});

export const create = Effect.fn("Canvas.artifact.create")(function* (input: CreateInput) {
  const tool = yield* findArtifactTool(input.ctx, "artifact_create");
  if (tool === undefined)
    return yield* Effect.fail(new ArtifactUnavailable({ message: UNAVAILABLE_PROBLEM }));
  return yield* runArtifact(
    tool,
    { title: input.title, files: input.files, entry: "index.html", provider: "local" },
    input.context,
  );
});

export const update = Effect.fn("Canvas.artifact.update")(function* (input: UpdateInput) {
  const tool = yield* findArtifactTool(input.ctx, "artifact_update");
  if (tool === undefined)
    return yield* Effect.fail(new ArtifactUnavailable({ message: UNAVAILABLE_PROBLEM }));
  return yield* runArtifact(
    tool,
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

const toReadArtifact = (output: unknown): Effect.Effect<ReadArtifact, ArtifactFailed> => {
  const decoded = Schema.decodeUnknownOption(ReadContent)(output);
  if (decoded._tag === "None") {
    return Effect.fail(
      new ArtifactFailed({
        message: "the artifact_read tool returned an output that is not an Artifact.Content.",
      }),
    );
  }
  return Effect.succeed({
    status: "read",
    id: decoded.value.info.id,
    title: decoded.value.info.title,
    provider: decoded.value.info.provider,
    files: decoded.value.files,
  });
};

export const readArtifact = Effect.fn("Canvas.artifact.read")(function* (input: {
  readonly ctx: Plugin.Context;
  readonly context: Tool.Context;
  readonly id: string;
}) {
  const tool = yield* findArtifactTool(input.ctx, "artifact_read");
  if (tool === undefined)
    return yield* Effect.fail(new ArtifactUnavailable({ message: UNAVAILABLE_PROBLEM }));
  const output = yield* callArtifactTool(tool, { id: input.id }, input.context);
  return yield* toReadArtifact(output);
});
