import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Tool } from "@opencode/plugin/effect";
import type { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";
import { definitions } from "../../../skills/definitions";
import {
  isBloodPath,
  isTypeScriptPath,
  MANIFEST_BYTES,
  MAX_EVIDENCE,
  MAX_ROWS,
  type Manifest,
  type ReportProblem,
  type Row,
  RowSchema,
  readJson,
  type StackContext,
  statFile,
} from "./detect";
import { DETECTORS } from "./stacks";

export const Input = Schema.Struct({
  paths: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description: "Workspace-relative or absolute paths that scope relevance.",
    }),
  ).annotate({
    description:
      "Paths the change touches. A `.ts` or `.tsx` path can infer TypeScript, and a `.blood` path infers Blood, without a manifest; omit to profile manifests alone.",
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
  reportProblem: ReportProblem,
) {
  const result = yield* readJson<Manifest>(
    join(workspace, "package.json"),
    MANIFEST_BYTES,
    "package.json",
  );
  if (result.status === "ok") return result.value;
  if (result.status === "missing") return undefined;
  reportProblem(result.detail);
  return undefined;
});

const suppliedPaths = Effect.fn("spectre.stackProfile.suppliedPaths")(function* (
  workspace: string,
  raw: ReadonlyArray<string>,
  reportProblem: ReportProblem,
  reportUnknown: (path: string) => void,
) {
  const found: Array<SuppliedPath> = [];
  for (const entry of raw) {
    const absolute = resolve(workspace, entry);
    const rel = relative(workspace, absolute);
    const outside = rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
    if (outside) {
      reportUnknown(entry);
      continue;
    }
    const stat = yield* statFile(absolute);
    if (stat instanceof Error) {
      reportProblem(`Cannot read ${entry}: ${stat.message}`);
      reportUnknown(entry);
      continue;
    }
    if (!stat.isFile()) {
      reportProblem(`Not a file: ${entry}`);
      reportUnknown(entry);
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
    const reportProblem: ReportProblem = (problem) => {
      problems.push(problem);
    };
    const reportUnknown = (path: string) => {
      unknown.push(path);
    };
    const unknown: Array<string> = [];
    const manifest = yield* loadManifest(workspace, reportProblem);
    const requested = input.paths ?? [];
    const supplied = yield* suppliedPaths(workspace, requested, reportProblem, reportUnknown);
    const paths = supplied.map((entry) => entry.path);
    const context: StackContext = {
      workspace,
      manifest,
      paths,
      tsPaths: paths.filter(isTypeScriptPath),
      bloodPaths: paths.filter(isBloodPath),
      noPaths: requested.length === 0,
      registered: new Set(definitions.map((definition) => definition.id)),
      reportProblem,
    };

    const rows: Array<Row> = [];
    for (const detector of DETECTORS) {
      const row = yield* detector(context);
      if (row !== undefined) rows.push(row);
    }

    for (const entry of supplied) {
      if (!isTypeScriptPath(entry.path) && !isBloodPath(entry.path)) reportUnknown(entry.raw);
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
