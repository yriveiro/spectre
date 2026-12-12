import { join } from "node:path";
import { Effect } from "effect";

export const MANIFEST_BYTES = 256 * 1024;
export const MAX_ROWS = 20;
export const MAX_EVIDENCE = 10;

export interface Manifest {
  readonly dependencies?: Record<string, unknown>;
  readonly devDependencies?: Record<string, unknown>;
  readonly peerDependencies?: Record<string, unknown>;
  readonly optionalDependencies?: Record<string, unknown>;
}

export interface EvidenceItem {
  file: string;
  line?: number;
  detail: string;
}

export interface Version {
  declared?: string;
  installed?: string;
}

export interface Row {
  language: string;
  framework?: string;
  version: Version;
  confidence: "detected" | "inferred";
  skill?: string;
  principles: string[];
  oracle: string;
  evidence: EvidenceItem[];
}

export interface StackContext {
  readonly workspace: string;
  readonly manifest: Manifest | undefined;
  readonly paths: ReadonlyArray<string>;
  readonly tsPaths: ReadonlyArray<string>;
  readonly noPaths: boolean;
  readonly registered: ReadonlySet<string>;
  readonly problems: string[];
}

export type ReadResult<T> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly detail: string }
  | { readonly status: "oversized"; readonly detail: string }
  | { readonly status: "unreadable"; readonly detail: string };

export const readJson = <T>(
  path: string,
  limit: number,
  label: string = path,
): Effect.Effect<ReadResult<T>> =>
  Effect.gen(function* () {
    const file = Bun.file(path);
    const statAttempt = yield* Effect.result(
      Effect.tryPromise({
        try: () => file.stat(),
        catch: (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))),
      }),
    );
    const stat = statAttempt._tag === "Success" ? statAttempt.success : statAttempt.failure;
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
    try {
      return { status: "ok", value: JSON.parse(body) as T };
    } catch {
      return { status: "invalid", detail: `${label} is not valid JSON` };
    }
  });

/**
 * A bounded existence check for a fixed workspace file. A missing file is
 * silent; a directory or an unreadable entry is a problem, because both look
 * like a missing file to `Bun.file(path).exists()`.
 */
export const fileExists = Effect.fn("spectre.stackProfile.fileExists")(function* (
  path: string,
  label: string,
  problems: string[],
) {
  const statAttempt = yield* Effect.result(
    Effect.tryPromise({
      try: () => Bun.file(path).stat(),
      catch: (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))),
    }),
  );
  const stat = statAttempt._tag === "Success" ? statAttempt.success : statAttempt.failure;
  if (stat instanceof Error) {
    const code = "code" in stat ? (stat as { code?: unknown }).code : undefined;
    if (code !== "ENOENT") problems.push(`Cannot read ${label}: ${stat.message}`);
    return false;
  }
  if (!stat.isFile()) {
    problems.push(`${label} is not a file`);
    return false;
  }
  return true;
});

export const dependencyVersion = (
  manifest: Manifest | undefined,
  name: string,
  problems: string[],
): string | undefined => {
  const value =
    manifest?.dependencies?.[name] ??
    manifest?.devDependencies?.[name] ??
    manifest?.peerDependencies?.[name] ??
    manifest?.optionalDependencies?.[name];
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  problems.push(`package.json ${name} is not a string version`);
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
  problems: string[],
) {
  const label = `node_modules/${name}/package.json`;
  const result = yield* readJson<{ version?: unknown }>(
    join(workspace, "node_modules", name, "package.json"),
    MANIFEST_BYTES,
    label,
  );
  if (result.status === "missing") return undefined;
  if (result.status !== "ok") {
    problems.push(result.detail);
    return undefined;
  }
  if (typeof result.value.version === "string") return result.value.version;
  problems.push(`${label} has no string version`);
  return undefined;
});

export const isTypeScriptPath = (path: string): boolean =>
  path.endsWith(".ts") || path.endsWith(".tsx");

export const mappedId = (
  id: string,
  registered: ReadonlySet<string>,
  problems: string[],
): string | undefined => mappedIds([id], registered, problems)[0];

export const mappedIds = (
  ids: ReadonlyArray<string>,
  registered: ReadonlySet<string>,
  problems: string[],
): string[] =>
  ids.filter((id) => {
    if (registered.has(id)) return true;
    problems.push(`mapped id not registered: ${id}`);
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
  const skill = mappedId(input.skillId, context.registered, context.problems);
  return {
    language: "TypeScript",
    framework: input.framework,
    version: {
      ...(input.declared === undefined ? {} : { declared: input.declared }),
      ...(input.installed === undefined ? {} : { installed: input.installed }),
    },
    confidence: input.confidence ?? confidenceOf(context, true),
    ...(skill === undefined ? {} : { skill }),
    principles: mappedIds(input.principles, context.registered, context.problems),
    oracle: input.oracle,
    evidence: input.evidence.slice(0, MAX_EVIDENCE),
  };
};
