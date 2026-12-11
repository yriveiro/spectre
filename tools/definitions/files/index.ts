import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { assertPermission } from "#tools/guard";

/**
 * A Code Mode runtime has no filesystem of its own (`packages/codemode/README.md`
 * at `v2.5.1`), and this install runs the confined mode where `Bun` and `path`
 * are absent. So a script that needs twenty JSON files otherwise spends twenty
 * shell turns. This tool is that read, bounded and composable.
 */

const MAX_PATHS = 20;
const MAX_BYTES = 1_048_576;
const DEFAULT_BYTES = 65_536;
const MAX_MATCHES = 500;

const READABLE = new Set([
  ".csv",
  ".json",
  ".jsonl",
  ".log",
  ".md",
  ".mdx",
  ".toml",
  ".tsv",
  ".txt",
  ".yaml",
  ".yml",
]);

const Input = Schema.Struct({
  paths: Schema.Array(Schema.String).annotate({
    description:
      "Project-relative file paths or glob patterns such as `**/*.json`, at most 20. An absolute path must stay inside the project. Only data and prose extensions are read.",
  }),
  maxBytes: Schema.optional(Schema.Int).annotate({
    description:
      "Total byte budget across the returned files. Default 65536, at most 1048576. A file larger than what remains is clipped and marked truncated.",
  }),
});

const ReadFile = Schema.Struct({
  path: Schema.String,
  text: Schema.String,
  bytes: Schema.Int,
  truncated: Schema.Boolean,
});

const SkippedFile = Schema.Struct({
  path: Schema.String,
  reason: Schema.Literals([
    "outside-project",
    "extension",
    "missing",
    "directory",
    "budget",
    "unreadable",
  ]),
});

const Read = Schema.Struct({
  status: Schema.Literal("ok"),
  files: Schema.Array(ReadFile),
  skipped: Schema.Array(SkippedFile),
  bytes: Schema.Int,
  truncated: Schema.Boolean,
});

const Refused = Schema.Struct({
  status: Schema.Literal("refused"),
  problems: Schema.String,
});

export const Output = Schema.Union([Read, Refused]);

const DESCRIPTION = `Read several project files in one call and return their text under a byte budget.
Use it inside Code Mode to snapshot JSON, Markdown, or log files before a script joins them, instead of one shell turn per file. Paths are relative to the project directory and a glob such as \`**/*.json\` expands. A path outside the project is skipped. Code files are skipped too, because the read tool and \`spectre_search\` own code exploration. The budget defaults to 65536 bytes across the call, so one call cannot dump a large tree into context.`;

type SkipReason = (typeof SkippedFile.Type)["reason"];

const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot);
};

const globbish = (entry: string): boolean => /[*?[\]{}]/.test(entry);

/** Whether `target` is lexically at or under `root`. */
const within = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** Whether an entry resolves, lexically, outside the project directory. */
const leaves = (directory: string, entry: string): boolean => {
  const root = resolve(directory);
  return !within(root, resolve(root, entry));
};

const realOf = async (path: string): Promise<string | undefined> =>
  realpath(path).catch(() => undefined);

const relPath = (directory: string, target: string): string => {
  const rel = relative(directory, target);
  return rel === "" ? "." : rel.split("\\").join("/");
};

const expand = async (directory: string, entry: string): Promise<Array<string> | undefined> => {
  if (isAbsolute(entry) || leaves(directory, entry)) return undefined;
  const matches: Array<string> = [];
  for await (const match of new Bun.Glob(entry).scan({ cwd: directory, dot: true })) {
    if (matches.length >= MAX_MATCHES) break;
    const normal = match.split("\\").join("/");
    if (normal.split("/").includes("node_modules")) continue;
    if (!READABLE.has(extensionOf(normal))) continue;
    matches.push(resolve(directory, normal));
  }
  return matches.toSorted((left, right) => left.localeCompare(right));
};

const validate = (input: typeof Input.Type): string | undefined => {
  if (input.paths.length === 0) return "Provide at least one path.";
  if (input.paths.length > MAX_PATHS) {
    return `Provide at most ${MAX_PATHS} paths, got ${input.paths.length}.`;
  }
  const budget = input.maxBytes ?? DEFAULT_BYTES;
  if (budget <= 0 || budget > MAX_BYTES) {
    return `maxBytes must be between 1 and ${MAX_BYTES}, got ${budget}.`;
  }
  return undefined;
};

/** Every absolute target an entry names, or the reason the entry names none. */
const classify = async (directory: string, entry: string): Promise<Array<string> | SkipReason> => {
  if (!globbish(entry)) {
    return leaves(directory, entry) ? "outside-project" : [resolve(directory, entry)];
  }
  const matches = await expand(directory, entry);
  if (matches === undefined) return "outside-project";
  return matches.length === 0 ? "missing" : matches;
};

/** The byte size of a readable file, or the reason it is not read. */
const inspect = async (path: string, target: string): Promise<{ size: number } | SkipReason> => {
  const stat = await Bun.file(target)
    .stat()
    .catch(() => undefined);
  if (stat === undefined) return "missing";
  if (stat.isDirectory()) return "directory";
  if (!READABLE.has(extensionOf(path))) return "extension";
  return { size: stat.size };
};

const slice = async (target: string, take: number): Promise<string | undefined> =>
  Bun.file(target)
    .slice(0, take)
    .text()
    .catch(() => undefined);

type State = {
  readonly read: Array<typeof ReadFile.Type>;
  readonly skipped: Array<typeof SkippedFile.Type>;
  remaining: number;
  total: number;
};

type Plan = {
  readonly skipped: Array<typeof SkippedFile.Type>;
  readonly targets: Array<string>;
};

/** Resolve every entry into a read target or a skip reason, without reading a file. */
const plan = async (directory: string, entries: ReadonlyArray<string>): Promise<Plan> => {
  const root = resolve(directory);
  const rootReal = (await realOf(root)) ?? root;
  const seen = new Set<string>();
  const skipped: Array<typeof SkippedFile.Type> = [];
  const targets: Array<string> = [];

  for (const entry of entries) {
    const classified = await classify(directory, entry);
    if (typeof classified === "string") {
      skipped.push({ path: entry, reason: classified });
      continue;
    }

    for (const target of classified) {
      if (seen.has(target)) continue;
      seen.add(target);

      const real = await realOf(target);
      const inside = real === undefined ? within(root, target) : within(rootReal, real);
      if (!inside) {
        skipped.push({ path: relPath(directory, target), reason: "outside-project" });
        continue;
      }
      targets.push(target);
    }
  }

  return { skipped, targets };
};

/** Read one target into the state, recording the reason when it is not read. */
const take = async (directory: string, target: string, state: State): Promise<void> => {
  const path = relPath(directory, target);

  if (state.remaining <= 0) {
    state.skipped.push({ path, reason: "budget" });
    return;
  }

  const ready = await inspect(path, target);
  if (typeof ready === "string") {
    state.skipped.push({ path, reason: ready });
    return;
  }

  const bytes = Math.min(ready.size, state.remaining);
  const text = await slice(target, bytes);
  if (text === undefined) {
    state.skipped.push({ path, reason: "unreadable" });
    return;
  }

  state.read.push({ path, text, bytes, truncated: ready.size > bytes });
  state.remaining -= bytes;
  state.total += bytes;
};

export const files = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => ({
  name: "files",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input, context) =>
    Effect.gen(function* () {
      const directory = ctx.location.directory;
      const problems = validate(input);
      if (problems !== undefined) return { output: { status: "refused" as const, problems } };

      const state: State = {
        read: [],
        skipped: [],
        remaining: input.maxBytes ?? DEFAULT_BYTES,
        total: 0,
      };

      const planned = yield* Effect.promise(() => plan(directory, input.paths));
      state.skipped.push(...planned.skipped);

      if (planned.targets.length > 0)
        yield* assertPermission(ctx, context, "read", planned.targets);

      yield* Effect.promise(async () => {
        for (const target of planned.targets) await take(directory, target, state);
      });

      return {
        output: {
          status: "ok" as const,
          files: state.read,
          skipped: state.skipped,
          bytes: state.total,
          truncated:
            state.read.some((file) => file.truncated) ||
            state.skipped.some((shot) => shot.reason === "budget"),
        },
      };
    }),
});
