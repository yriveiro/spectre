import { realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { assertPermission } from "#tools/guard";
import { statOrFail } from "#tools/paths";

const SKIP = new Set(["node_modules", ".git", "dist", "build", "coverage", ".next", ".turbo"]);

type Style = "c" | "hash" | "both";

const REGISTRY: ReadonlyArray<readonly [Style, ReadonlyArray<string>]> = [
  [
    "c",
    [
      ".ts",
      ".tsx",
      ".mts",
      ".cts",
      ".js",
      ".jsx",
      ".mjs",
      ".cjs",
      ".c",
      ".h",
      ".cc",
      ".cpp",
      ".cxx",
      ".hh",
      ".hpp",
      ".hxx",
      ".ino",
      ".cu",
      ".cuh",
      ".go",
      ".rs",
      ".java",
      ".kt",
      ".kts",
      ".scala",
      ".cs",
      ".swift",
      ".dart",
      ".zig",
      ".proto",
      ".blood",
    ],
  ],
  [
    "hash",
    [
      ".py",
      ".pyi",
      ".sh",
      ".bash",
      ".zsh",
      ".rb",
      ".yml",
      ".yaml",
      ".toml",
      ".cmake",
      ".mk",
      ".dockerfile",
    ],
  ],
  ["both", [".hcl", ".tf", ".tfvars"]],
];

const NAMED = ["Dockerfile", "Containerfile", "Makefile", "GNUmakefile", "CMakeLists.txt"] as const;
const PREFIXED = ["Dockerfile", "Containerfile"] as const;

const EXTENSION_STYLES: ReadonlyMap<string, Style> = new Map<string, Style>(
  REGISTRY.flatMap(([style, extensions]) =>
    extensions.map((extension) => [extension, style] as const),
  ),
);

const NAMED_STYLES: ReadonlyMap<string, Style> = new Map<string, Style>(
  NAMED.map((name) => [name, "hash"] as const),
);

const EXTENSION_GLOB = `**/*.{${[...EXTENSION_STYLES.keys()]
  .map((extension) => extension.slice(1))
  .join(",")}}`;

const NAMED_GLOB = `**/{${[...NAMED, ...PREFIXED.map((name) => `${name}.*`)].join(",")}}`;

const SUPPRESSION =
  /eslint-disable|prettier-ignore|biome-ignore|@ts-(ignore|expect-error|nocheck)|noqa|ruff\s*:|pylint\s*:|rubocop:|shellcheck\s+disable|nolint/;

const DEFAULT_LIMIT = 400;

export const Input = Schema.Struct({
  targets: Schema.Array(Schema.String).annotate({
    description:
      "Files or directories to inventory, relative to the project directory or absolute.",
  }),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: `Maximum hits to return. Default ${DEFAULT_LIMIT}.`,
  }),
  offset: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: "Hits to skip before the returned page starts. Default 0.",
  }),
});

export const Output = Schema.Struct({
  hits: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      line: Schema.Number,
      kind: Schema.Literals(["comment", "doc", "suppression"]),
      text: Schema.String,
    }),
  ),
  errors: Schema.Array(Schema.Struct({ target: Schema.String, reason: Schema.String })),
  empty: Schema.Array(Schema.String),
  unsupported: Schema.Array(Schema.String),
  total: Schema.Number,
  suppressions: Schema.Number,
  scanned: Schema.Number,
  truncated: Schema.Boolean,
});

type Page = typeof Output.Type;
type Kind = Page["hits"][number]["kind"];

type RawHit = { readonly line: number; readonly kind: Kind; readonly text: string };

const C_TOKEN =
  /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|(?<![\w$)\]}`"']\s*)\/(?![/*])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/g;

const HASH_TOKEN =
  /"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|(?<=^|[^\S])#[^\n]*/g;

const classify = (part: string, doc: boolean): Kind => {
  if (SUPPRESSION.test(part)) return "suppression";
  if (doc || part.startsWith("/**") || part.startsWith("///") || part.trimStart().startsWith("*"))
    return "doc";
  return "comment";
};

const isComment = (body: string) =>
  body.startsWith("//") || body.startsWith("/*") || body.startsWith("#");

const DOCSTRING_PREFIX = /^\s*[rRuU]?$/;

const extensionOf = (name: string): string | undefined => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : undefined;
};

const styleOf = (name: string): Style | undefined => {
  const named = NAMED_STYLES.get(name);
  if (named !== undefined) return named;
  if (PREFIXED.some((prefix) => name.startsWith(`${prefix}.`))) return "hash";
  const extension = extensionOf(name);
  return extension === undefined ? undefined : EXTENSION_STYLES.get(extension);
};

const scanTokens = (text: string, style: "c" | "hash", python: boolean): ReadonlyArray<RawHit> => {
  const lines = text.split("\n");
  const hits: Array<RawHit> = [];
  let cursor = 0;
  let line = 1;
  let last = 0;

  const newlines = (from: number, to: number) => {
    let count = 0;
    for (let at = from; at < to; at += 1) if (text[at] === "\n") count += 1;
    return count;
  };

  for (const token of text.matchAll(style === "c" ? C_TOKEN : HASH_TOKEN)) {
    const start = token.index;
    const body = token[0];
    const at = line + newlines(cursor, start);
    cursor = start + body.length;

    if (isComment(body) && !(start === 0 && body.startsWith("#!"))) {
      const doc = body.startsWith("/**");
      const parts = body.startsWith("/*") ? body.split("\n") : [body];
      for (const [offset, part] of parts.entries()) {
        const target = at + offset;
        const content = (lines[target - 1] ?? "").trim();
        if (target <= last || content.length === 0) continue;
        last = target;
        hits.push({ line: target, kind: classify(part, doc), text: content });
      }
    } else if (
      style === "hash" &&
      python &&
      (body.startsWith('"""') || body.startsWith("'''")) &&
      DOCSTRING_PREFIX.test(text.slice(text.lastIndexOf("\n", start - 1) + 1, start))
    ) {
      const parts = body.split("\n");
      for (let offset = 0; offset < parts.length; offset += 1) {
        const target = at + offset;
        const content = (lines[target - 1] ?? "").trim();
        if (target <= last || content.length === 0) continue;
        last = target;
        hits.push({ line: target, kind: "doc", text: content });
      }
    }

    line = at + newlines(start, cursor);
  }

  return hits;
};

const scanFile = (text: string, style: Style, python: boolean): ReadonlyArray<RawHit> => {
  if (style === "c") return scanTokens(text, "c", false);
  if (style === "hash") return scanTokens(text, "hash", python);
  const hits = new Map<number, RawHit>();
  for (const hit of [...scanTokens(text, "c", false), ...scanTokens(text, "hash", false)]) {
    if (!hits.has(hit.line)) hits.set(hit.line, hit);
  }
  return [...hits.values()].toSorted((left, right) => left.line - right.line);
};

const filesIn = Effect.fn("spectre.comments.filesIn")(function* (target: string) {
  const stat = yield* statOrFail(target);
  if (stat.isFile()) return [target] as const;

  const collected = yield* Effect.result(
    Effect.tryPromise({
      try: async () => {
        const found = new Set<string>();
        for (const pattern of [EXTENSION_GLOB, NAMED_GLOB]) {
          const glob = new Bun.Glob(pattern);
          for await (const entry of glob.scan({ cwd: target, absolute: true, dot: false })) {
            if (entry.split("/").some((part) => SKIP.has(part))) continue;
            found.add(entry);
          }
        }
        return [...found];
      },
      catch: (cause) => cause,
    }),
  );
  if (collected._tag === "Failure")
    return yield* Effect.fail(
      collected.failure instanceof Error ? collected.failure : new Error(String(collected.failure)),
    );
  return collected.success.toSorted();
});

const reason = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

const within = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

const realOf = Effect.fn("spectre.comments.realpath")(function* (path: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({ try: () => realpath(path), catch: (cause) => cause }),
  );
  return found._tag === "Success" ? found.success : undefined;
});

const scanInto = Effect.fn("spectre.comments.scanInto")(function* (
  directory: string,
  file: string,
  root: string,
  rootReal: string,
) {
  const real = yield* realOf(file);
  const inside = real === undefined ? within(root, file) : within(rootReal, real);
  if (!inside) return { kind: "outside" as const };

  const name = relative(directory, file).split("\\").join("/");
  const fileName = basename(file);
  const style = styleOf(fileName);
  if (style === undefined) return { kind: "unsupported" as const, name };

  const text = yield* Effect.result(
    Effect.tryPromise({ try: () => Bun.file(file).text(), catch: (cause) => cause }),
  );
  if (text._tag === "Failure")
    return { kind: "failed" as const, name, reason: reason(text.failure) };

  const extension = extensionOf(fileName);
  const hits = scanFile(text.success, style, extension === ".py" || extension === ".pyi");
  return hits.length === 0
    ? { kind: "empty" as const, name }
    : { kind: "scanned" as const, name, hits };
});

const inventory = Effect.fn("spectre.comments.inventory")(function* (
  directory: string,
  root: string,
  input: typeof Input.Type,
) {
  const rootReal = (yield* realOf(root)) ?? root;
  const offset = input.offset ?? 0;
  const limit = input.limit ?? DEFAULT_LIMIT;
  const found: Array<Page["hits"][number]> = [];
  const errors: Array<{ target: string; reason: string }> = [];
  const empty: Array<string> = [];
  const unsupported: Array<string> = [];
  let scanned = 0;

  for (const asked of input.targets) {
    const before = found.length;
    const unsupportedBefore = unsupported.length;
    let failed = false;

    const listed = yield* Effect.result(filesIn(resolve(directory, asked)));
    if (listed._tag === "Failure") {
      failed = true;
      errors.push({ target: asked, reason: reason(listed.failure) });
      continue;
    }
    const files = listed.success;

    for (const file of files) {
      const scan = yield* scanInto(directory, file, root, rootReal);
      if (scan.kind === "outside" || scan.kind === "empty") continue;
      if (scan.kind === "unsupported") {
        unsupported.push(scan.name);
        continue;
      }
      if (scan.kind === "failed") {
        failed = true;
        errors.push({ target: scan.name, reason: scan.reason });
        continue;
      }
      scanned += 1;
      for (const hit of scan.hits) found.push({ ...hit, file: scan.name });
    }

    if (found.length === before && unsupported.length === unsupportedBefore && !failed)
      empty.push(asked);
  }

  const hits = found.slice(offset, offset + limit);
  return {
    hits,
    errors,
    empty,
    unsupported,
    total: found.length,
    suppressions: found.filter((hit) => hit.kind === "suppression").length,
    scanned,
    truncated: offset + hits.length < found.length,
  };
});

type Result = Tool.Result<typeof Output>;

export const executeComments = (ctx: Plugin.Context) =>
  Effect.fn("spectre.comments.execute")(function* (
    input: typeof Input.Type,
    context: Tool.Context,
  ) {
    const directory = ctx.location.directory;
    const root = resolve(directory);
    const allowed: Array<string> = [];
    const refused: Array<{ target: string; reason: string }> = [];

    for (const asked of input.targets) {
      const target = resolve(directory, asked);
      if (!within(root, target)) {
        refused.push({ target: asked, reason: "outside-project" });
        continue;
      }
      allowed.push(asked);
    }

    if (allowed.length > 0) {
      yield* assertPermission(
        ctx,
        context,
        "read",
        allowed.map((asked) => resolve(directory, asked)),
      );
    }

    const page = yield* inventory(directory, root, { ...input, targets: allowed });

    return { output: { ...page, errors: [...refused, ...page.errors] } } satisfies Result;
  });
