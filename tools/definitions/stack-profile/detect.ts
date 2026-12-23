import { join } from "node:path";
import { Effect, Schema } from "effect";

export const MANIFEST_BYTES = 256 * 1024;
export const MAX_ROWS = 20;
export const MAX_EVIDENCE = 10;

export interface Manifest {
  readonly dependencies?: Record<string, unknown>;
  readonly devDependencies?: Record<string, unknown>;
  readonly peerDependencies?: Record<string, unknown>;
  readonly optionalDependencies?: Record<string, unknown>;
}

export const Evidence = Schema.Struct({
  file: Schema.String.annotate({
    description: "Project-relative file, or `package.json` for a manifest entry.",
  }),
  line: Schema.optionalKey(Schema.Number).annotate({
    description: "1-based line when the evidence is a source hit.",
  }),
  detail: Schema.String.annotate({
    description: "What the file proved, such as the declared range or the installed version.",
  }),
});

export const Version = Schema.Struct({
  declared: Schema.optionalKey(Schema.String).annotate({
    description: "Dependency range declared in the workspace manifest.",
  }),
  installed: Schema.optionalKey(Schema.String).annotate({
    description: "Version read from `node_modules`; omitted when no install was found.",
  }),
});

export const RowSchema = Schema.Struct({
  language: Schema.String.annotate({
    description: "Base language of the row, such as `TypeScript`.",
  }),
  framework: Schema.optionalKey(Schema.String).annotate({
    description: "Stack or framework layered on the language, such as `Effect` or `SolidJS`.",
  }),
  version: Version,
  confidence: Schema.Literals(["detected", "inferred"]).annotate({
    description:
      "`detected` when a manifest proves the stack and the supplied paths are in its language, or when no paths were supplied; `inferred` when only a path extension suggests the stack.",
  }),
  skill: Schema.optionalKey(Schema.String).annotate({
    description: "Registered stack skill id to load, when the mapping is registered.",
  }),
  principles: Schema.Array(Schema.String).annotate({
    description: "Registered principle ids to apply to this stack.",
  }),
  oracle: Schema.String.annotate({
    description: "Where to read the version or types that define correct API use.",
  }),
  evidence: Schema.Array(Evidence).annotate({
    description: "At most 10 files or lines that justify the row.",
  }),
});

export type EvidenceItem = typeof Evidence.Type;
export type Row = typeof RowSchema.Type;

export type ReportProblem = (problem: string) => void;

export interface StackContext {
  readonly workspace: string;
  readonly manifest: Manifest | undefined;
  readonly paths: ReadonlyArray<string>;
  readonly tsPaths: ReadonlyArray<string>;
  readonly bloodPaths: ReadonlyArray<string>;
  readonly noPaths: boolean;
  readonly registered: ReadonlySet<string>;
  readonly reportProblem: ReportProblem;
}

export type ReadResult<T> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly detail: string }
  | { readonly status: "oversized"; readonly detail: string }
  | { readonly status: "unreadable"; readonly detail: string };

export const statFile = (path: string) =>
  Effect.gen(function* () {
    const attempted = yield* Effect.result(
      Effect.tryPromise({
        try: () => Bun.file(path).stat(),
        catch: (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))),
      }),
    );
    return attempted._tag === "Success" ? attempted.success : attempted.failure;
  });

const readBody = (path: string, limit: number, label: string): Effect.Effect<ReadResult<string>> =>
  Effect.gen(function* () {
    const file = Bun.file(path);
    const stat = yield* statFile(path);
    if (stat instanceof Error) {
      const code = "code" in stat ? (stat as { code?: unknown }).code : undefined;
      if (code === "ENOENT") return { status: "missing" };
      return { status: "unreadable", detail: stat.message };
    }
    if (!stat.isFile()) return { status: "unreadable", detail: `${label} is not a file` };
    if (stat.size > limit) {
      return { status: "oversized", detail: `${label} is ${stat.size} bytes (cap ${limit})` };
    }
    const bodyAttempt = yield* Effect.result(
      Effect.tryPromise({
        try: () => file.text(),
        catch: (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))),
      }),
    );
    const body = bodyAttempt._tag === "Success" ? bodyAttempt.success : bodyAttempt.failure;
    if (body instanceof Error) return { status: "unreadable", detail: body.message };
    return { status: "ok", value: body };
  });

export const readText = (
  path: string,
  limit: number,
  label: string = path,
): Effect.Effect<ReadResult<string>> => readBody(path, limit, label);

export const readJson = <T>(
  path: string,
  limit: number,
  label: string = path,
): Effect.Effect<ReadResult<T>> =>
  Effect.gen(function* () {
    const body = yield* readBody(path, limit, label);
    if (body.status !== "ok") return body;
    const parsed = yield* Effect.result(
      Effect.try({ try: () => JSON.parse(body.value) as T, catch: (cause) => cause }),
    );
    if (parsed._tag === "Failure")
      return { status: "invalid", detail: `${label} is not valid JSON` };
    return { status: "ok", value: parsed.success };
  });

/**
 * A bounded existence check for a fixed workspace file. A missing file is
 * silent; a directory or an unreadable entry is a problem, because both look
 * like a missing file to `Bun.file(path).exists()`.
 */
export const fileExists = Effect.fn("spectre.stackProfile.fileExists")(function* (
  path: string,
  label: string,
  reportProblem: ReportProblem,
) {
  const stat = yield* statFile(path);
  if (stat instanceof Error) {
    const code = "code" in stat ? (stat as { code?: unknown }).code : undefined;
    if (code !== "ENOENT") reportProblem(`Cannot read ${label}: ${stat.message}`);
    return false;
  }
  if (!stat.isFile()) {
    reportProblem(`${label} is not a file`);
    return false;
  }
  return true;
});

export const dependencyVersion = (
  manifest: Manifest | undefined,
  name: string,
  reportProblem: ReportProblem,
): string | undefined => {
  const value =
    manifest?.dependencies?.[name] ??
    manifest?.devDependencies?.[name] ??
    manifest?.peerDependencies?.[name] ??
    manifest?.optionalDependencies?.[name];
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  reportProblem(`package.json ${name} is not a string version`);
  return undefined;
};

export const dependencyNames = (manifest: Manifest | undefined): ReadonlyArray<string> => {
  const names = new Set<string>();
  for (const map of [
    manifest?.dependencies,
    manifest?.devDependencies,
    manifest?.peerDependencies,
    manifest?.optionalDependencies,
  ]) {
    for (const name of Object.keys(map ?? {})) names.add(name);
  }
  return [...names];
};

export const installedVersion = Effect.fn("spectre.stackProfile.installedVersion")(function* (
  workspace: string,
  name: string,
  reportProblem: ReportProblem,
) {
  const label = `node_modules/${name}/package.json`;
  const result = yield* readJson<{ version?: unknown }>(
    join(workspace, "node_modules", name, "package.json"),
    MANIFEST_BYTES,
    label,
  );
  if (result.status === "missing") return undefined;
  if (result.status !== "ok") {
    reportProblem(result.detail);
    return undefined;
  }
  if (typeof result.value.version === "string") return result.value.version;
  reportProblem(`${label} has no string version`);
  return undefined;
});

export const isTypeScriptPath = (path: string): boolean =>
  path.endsWith(".ts") || path.endsWith(".tsx");

export const isBloodPath = (path: string): boolean => path.endsWith(".blood");

export const mappedId = (
  id: string,
  registered: ReadonlySet<string>,
  reportProblem: ReportProblem,
): string | undefined => mappedIds([id], registered, reportProblem)[0];

export const mappedIds = (
  ids: ReadonlyArray<string>,
  registered: ReadonlySet<string>,
  reportProblem: ReportProblem,
): string[] =>
  ids.filter((id) => {
    if (registered.has(id)) return true;
    reportProblem(`mapped id not registered: ${id}`);
    return false;
  });

export const confidenceOf = (context: StackContext, manifestProved: boolean): Row["confidence"] => {
  if (!manifestProved) return "inferred";
  if (context.noPaths) return "detected";
  return context.tsPaths.length > 0 ? "detected" : "inferred";
};

export const frameworkRow = (
  context: StackContext,
  input: {
    readonly framework: string;
    readonly skillId: string;
    readonly principles: ReadonlyArray<string>;
    readonly oracle: string;
    readonly declared?: string;
    readonly installed?: string;
    readonly evidence: ReadonlyArray<EvidenceItem>;
    readonly confidence?: Row["confidence"];
  },
): Row => {
  const skill = mappedId(input.skillId, context.registered, context.reportProblem);
  return {
    language: "TypeScript",
    framework: input.framework,
    version: {
      ...(input.declared === undefined ? {} : { declared: input.declared }),
      ...(input.installed === undefined ? {} : { installed: input.installed }),
    },
    confidence: input.confidence ?? confidenceOf(context, true),
    ...(skill === undefined ? {} : { skill }),
    principles: mappedIds(input.principles, context.registered, context.reportProblem),
    oracle: input.oracle,
    evidence: input.evidence.slice(0, MAX_EVIDENCE),
  };
};
