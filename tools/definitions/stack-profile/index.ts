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
  line: Schema.optional(Schema.Number).annotate({
    description: "1-based line when the evidence is a source hit.",
  }),
  detail: Schema.String.annotate({
    description: "What the file proved, such as the declared range or the installed version.",
  }),
});

const Version = Schema.Struct({
  declared: Schema.optional(Schema.String).annotate({
    description: "Dependency range declared in the workspace manifest.",
  }),
  installed: Schema.optional(Schema.String).annotate({
    description: "Version read from `node_modules`; omitted when no install was found.",
  }),
});

const RowSchema = Schema.Struct({
  language: Schema.String.annotate({
    description: "Base language of the row, such as `TypeScript`.",
  }),
  framework: Schema.optional(Schema.String).annotate({
    description: "Stack or framework layered on the language, such as `Effect` or `SolidJS`.",
  }),
  version: Version,
  confidence: Schema.Literals(["detected", "inferred"]).annotate({
    description:
      "`detected` when a manifest proves the stack and the supplied paths are in its language, or when no paths were supplied; `inferred` when only a path extension suggests the stack.",
  }),
  skill: Schema.optional(Schema.String).annotate({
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
  paths: Schema.optional(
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

const DESCRIPTION = `Resolve the workspace stack to candidate stack skills, principles, and oracles.
Reads package manifests, tsconfig.json, installed package metadata, and supplied paths to return one advisory row per detected stack. Each row names a skill, principle ids, an oracle, version ranges, and bounded evidence; unknown paths and unreadable manifests are reported instead of guessed. It never loads a skill and never claims a version it did not read.`;

interface SuppliedPath {
  readonly raw: string;
  readonly path: string;
}

const loadManifest = async (
  workspace: string,
  problems: string[],
): Promise<Manifest | undefined> => {
  const result = await readJson<Manifest>(
    join(workspace, "package.json"),
    MANIFEST_BYTES,
    "package.json",
  );
  if (result.status === "ok") return result.value;
  if (result.status === "missing") return undefined;
  problems.push(result.detail);
  return undefined;
};

const suppliedPaths = async (
  workspace: string,
  raw: ReadonlyArray<string>,
  problems: string[],
  unknown: string[],
): Promise<SuppliedPath[]> => {
  const found: SuppliedPath[] = [];
  for (const entry of raw) {
    const absolute = resolve(workspace, entry);
    const rel = relative(workspace, absolute);
    const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
    if (outside) {
      unknown.push(entry);
      continue;
    }
    const stat = await Bun.file(absolute)
      .stat()
      .catch((cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))));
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
};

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

export const stackProfile = (directory: AbsolutePath): Tool.Info<typeof Input, typeof Output> => ({
  name: "stackProfile",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input) =>
    Effect.promise(async () => {
      const workspace = resolve(directory);
      const problems: string[] = [];
      const unknown: string[] = [];
      const manifest = await loadManifest(workspace, problems);
      const requested = input.paths ?? [];
      const supplied = await suppliedPaths(workspace, requested, problems, unknown);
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

      const rows: Row[] = [];
      for (const detector of DETECTORS) {
        const row = await detector(context);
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

      return { output };
    }),
});
