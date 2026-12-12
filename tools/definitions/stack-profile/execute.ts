import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Tool } from "@opencode/plugin/effect";
import type { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";
import { definitions } from "../../../skills/definitions";
import {
  isTypeScriptPath,
  MANIFEST_BYTES,
  MAX_EVIDENCE,
  MAX_ROWS,
  type Manifest,
  type Row,
  readJson,
  type StackContext,
} from "./detect";
import { DETECTORS } from "./stacks";

const Evidence = Schema.Struct({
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

const Version = Schema.Struct({
  declared: Schema.optionalKey(Schema.String).annotate({
    description: "Dependency range declared in the workspace manifest.",
  }),
  installed: Schema.optionalKey(Schema.String).annotate({
    description: "Version read from `node_modules`; omitted when no install was found.",
  }),
});

const RowSchema = Schema.Struct({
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

export const Input = Schema.Struct({
  paths: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description: "Workspace-relative or absolute paths that scope relevance.",
    }),
  ).annotate({
    description:
      "Paths the change touches. A `.ts` or `.tsx` path can infer TypeScript without a manifest; omit to profile manifests alone.",
  }),
});

export const Output = Schema.Struct({
  status: Schema.Literals(["profiled"]).annotate({
    description: "Always `profiled`; a partial read is reported in `problems`, not as a failure.",
  }),
  rows: Schema.Array(RowSchema).annotate({
    description: "Detected stacks, detected before inferred, capped at 20 rows.",
  }),
  unknown: Schema.Array(Schema.String).annotate({
    description: "Supplied paths that matched no row or fell outside the workspace.",
  }),
  problems: Schema.Array(Schema.String).annotate({
    description: "Unreadable or oversized manifests, failed detectors, and unmapped skill ids.",
  }),
});

interface SuppliedPath {
  readonly raw: string;
  readonly path: string;
}

const loadManifest = Effect.fn("spectre.stackProfile.loadManifest")(function* (
  workspace: string,
  problems: Array<string>,
) {
  const result = yield* readJson<Manifest>(
    join(workspace, "package.json"),
    MANIFEST_BYTES,
    "package.json",
  );
  if (result.status === "ok") return result.value;
  if (result.status === "missing") return undefined;
  problems.push(result.detail);
  return undefined;
});

const suppliedPaths = Effect.fn("spectre.stackProfile.suppliedPaths")(function* (
  workspace: string,
  raw: ReadonlyArray<string>,
  problems: Array<string>,
  unknown: Array<string>,
) {
  const found: Array<SuppliedPath> = [];
  for (const entry of raw) {
    const absolute = resolve(workspace, entry);
    const rel = relative(workspace, absolute);
    const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
    if (outside) {
      unknown.push(entry);
      continue;
    }
    const statAttempt = yield* Effect.result(
      Effect.tryPromise({
        try: () => Bun.file(absolute).stat(),
        catch: (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))),
      }),
    );
    const stat = statAttempt._tag === "Success" ? statAttempt.success : statAttempt.failure;
    if (stat instanceof Error) {
      problems.push(`Cannot read ${entry}: ${stat.message}`);
      unknown.push(entry);
      continue;
    }
    if (!stat.isFile()) {
      problems.push(`Not a file: ${entry}`);
      unknown.push(entry);
      continue;
    }
    found.push({ raw: entry, path: rel === "" ? "." : rel.split(sep).join("/") });
  }
  return found;
});

const dedupe = (rows: ReadonlyArray<Row>): Row[] => {
  const seen = new Set<string>();
  const found: Row[] = [];
  for (const row of rows) {
    const key = `${row.language}\u0000${row.framework ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(row);
  }
  return found.toSorted((left, right) => {
    const confidence =
      left.confidence === right.confidence ? 0 : left.confidence === "detected" ? -1 : 1;
    if (confidence !== 0) return confidence;
    const language = left.language.localeCompare(right.language);
    if (language !== 0) return language;
    return (left.framework ?? "").localeCompare(right.framework ?? "");
  });
};

type Result = Tool.Result<typeof Output>;

export const executeStackProfile = (directory: AbsolutePath) =>
  Effect.fn("spectre.stackProfile.execute")(function* (input: typeof Input.Type) {
    const workspace = resolve(directory);
    const problems: Array<string> = [];
    const unknown: Array<string> = [];
    const manifest = yield* loadManifest(workspace, problems);
    const requested = input.paths ?? [];
    const supplied = yield* suppliedPaths(workspace, requested, problems, unknown);
    const paths = supplied.map((entry) => entry.path);
    const context: StackContext = {
      workspace,
      manifest,
      paths,
      tsPaths: paths.filter(isTypeScriptPath),
      noPaths: requested.length === 0,
      registered: new Set(definitions.map((definition) => definition.id)),
      problems,
    };

    const rows: Array<Row> = [];
    for (const detector of DETECTORS) {
      const row = yield* detector(context);
      if (row !== undefined) rows.push(row);
    }

    for (const entry of supplied) {
      if (!isTypeScriptPath(entry.path)) unknown.push(entry.raw);
    }

    const output: typeof Output.Type = {
      status: "profiled",
      rows: dedupe(rows)
        .slice(0, MAX_ROWS)
        .map((row) => ({ ...row, evidence: row.evidence.slice(0, MAX_EVIDENCE) })),
      unknown: [...new Set(unknown)],
      problems: [...new Set(problems)],
    };

    return { output } satisfies Result;
  });
