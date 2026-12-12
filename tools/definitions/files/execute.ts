import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { assertPermission } from "#tools/guard";
import { statOrFail } from "#tools/paths";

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

export const Input = Schema.Struct({
  paths: Schema.Array(Schema.String).annotate({
    description:
      "Project-relative file paths or glob patterns such as `**/*.json`, at most 20. An absolute path must stay inside the project. Only data and prose extensions are read.",
  }),
  maxBytes: Schema.optionalKey(Schema.Int).annotate({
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

const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot);
};

const globbish = (entry: string): boolean => /[*?[\]{}]/.test(entry);

const within = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

const leaves = (directory: string, entry: string): boolean => {
  const root = resolve(directory);
  return !within(root, resolve(root, entry));
};

const realOf = Effect.fn("spectre.files.realpath")(function* (path: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({ try: () => realpath(path), catch: (cause) => cause }),
  );
  return found._tag === "Success" ? found.success : undefined;
});

const relPath = (directory: string, target: string): string => {
  const rel = relative(directory, target);
  return rel === "" ? "." : rel.split("\\").join("/");
};

const expand = Effect.fn("spectre.files.expand")(function* (directory: string, entry: string) {
  if (isAbsolute(entry) || leaves(directory, entry)) return undefined;
  const collected = yield* Effect.result(
    Effect.tryPromise({
      try: async () => {
        const matches: Array<string> = [];
        for await (const match of new Bun.Glob(entry).scan({ cwd: directory, dot: true })) {
          if (matches.length >= MAX_MATCHES) break;
          const normal = match.split("\\").join("/");
          if (normal.split("/").includes("node_modules")) continue;
          if (!READABLE.has(extensionOf(normal))) continue;
          matches.push(resolve(directory, normal));
        }
        return matches;
      },
      catch: (cause) => cause,
    }),
  );
  if (collected._tag === "Failure") return "unreadable" as const;
  return collected.success.toSorted((left, right) => left.localeCompare(right));
});

const validate = (
  input: typeof Input.Type,
): { readonly problems: string } | { readonly budget: number } => {
  if (input.paths.length === 0) return { problems: "Provide at least one path." };
  if (input.paths.length > MAX_PATHS) {
    return { problems: `Provide at most ${MAX_PATHS} paths, got ${input.paths.length}.` };
  }
  const budget = input.maxBytes ?? DEFAULT_BYTES;
  if (budget <= 0 || budget > MAX_BYTES) {
    return { problems: `maxBytes must be between 1 and ${MAX_BYTES}, got ${budget}.` };
  }
  return { budget };
};

const classify = Effect.fn("spectre.files.classify")(function* (directory: string, entry: string) {
  if (!globbish(entry)) {
    return leaves(directory, entry) ? ("outside-project" as const) : [resolve(directory, entry)];
  }
  const matches = yield* expand(directory, entry);
  if (matches === undefined) return "outside-project" as const;
  if (matches === "unreadable") return "unreadable" as const;
  return matches.length === 0 ? ("missing" as const) : matches;
});

const inspect = Effect.fn("spectre.files.inspect")(function* (path: string, target: string) {
  const stat = yield* Effect.result(statOrFail(target));
  if (stat._tag === "Failure") {
    const code = (stat.failure as { readonly code?: unknown } | null)?.code;
    if (code === "EACCES") return "unreadable" as const;
    return "missing" as const;
  }
  if (stat.success.isDirectory()) return "directory" as const;
  if (!READABLE.has(extensionOf(path))) return "extension" as const;
  return { size: stat.success.size };
});

const slice = Effect.fn("spectre.files.slice")(function* (target: string, take: number) {
  const found = yield* Effect.result(
    Effect.tryPromise({
      try: () => Bun.file(target).slice(0, take).text(),
      catch: (cause) => cause,
    }),
  );
  return found._tag === "Success" ? found.success : undefined;
});

type State = {
  readonly read: Array<typeof ReadFile.Type>;
  readonly skipped: Array<typeof SkippedFile.Type>;
  remaining: number;
  total: number;
};

const plan = Effect.fn("spectre.files.plan")(function* (
  directory: string,
  entries: ReadonlyArray<string>,
) {
  const root = resolve(directory);
  const rootReal = (yield* realOf(root)) ?? root;
  const seen = new Set<string>();
  const skipped: Array<typeof SkippedFile.Type> = [];
  const targets: Array<string> = [];

  for (const entry of entries) {
    const classified = yield* classify(directory, entry);
    if (typeof classified === "string") {
      skipped.push({ path: entry, reason: classified });
      continue;
    }

    for (const target of classified) {
      if (seen.has(target)) continue;
      seen.add(target);

      const real = yield* realOf(target);
      const inside = real === undefined ? within(root, target) : within(rootReal, real);
      if (!inside) {
        skipped.push({ path: relPath(directory, target), reason: "outside-project" });
        continue;
      }
      targets.push(target);
    }
  }

  return { skipped, targets };
});

const take = Effect.fn("spectre.files.take")(function* (
  directory: string,
  target: string,
  state: State,
) {
  const path = relPath(directory, target);

  if (state.remaining <= 0) {
    state.skipped.push({ path, reason: "budget" });
    return;
  }

  const ready = yield* inspect(path, target);
  if (typeof ready === "string") {
    state.skipped.push({ path, reason: ready });
    return;
  }

  const bytes = Math.min(ready.size, state.remaining);
  const text = yield* slice(target, bytes);
  if (text === undefined) {
    state.skipped.push({ path, reason: "unreadable" });
    return;
  }

  state.read.push({ path, text, bytes, truncated: ready.size > bytes });
  state.remaining -= bytes;
  state.total += bytes;
});

type Result = Tool.Result<typeof Output>;

export const executeFiles = (ctx: Plugin.Context) =>
  Effect.fn("spectre.files.execute")(function* (input: typeof Input.Type, context: Tool.Context) {
    const directory = ctx.location.directory;
    const validated = validate(input);
    if ("problems" in validated)
      return { output: { status: "refused" as const, problems: validated.problems } };

    const state: State = {
      read: [],
      skipped: [],
      remaining: validated.budget,
      total: 0,
    };

    const planned = yield* plan(directory, input.paths);
    state.skipped.push(...planned.skipped);

    if (planned.targets.length > 0) yield* assertPermission(ctx, context, "read", planned.targets);

    for (const target of planned.targets) yield* take(directory, target, state);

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
    } satisfies Result;
  });
