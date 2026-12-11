import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { assertPermission } from "#tools/guard";

const SKIP = new Set(["node_modules", ".git", "dist", "build", "coverage", ".next", ".turbo"]);

const C_STYLE = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const HASH_STYLE = new Set([".py", ".sh", ".rb", ".yml", ".yaml", ".toml"]);

const SUPPRESSION =
  /eslint-disable|prettier-ignore|biome-ignore|@ts-(ignore|expect-error|nocheck)|noqa|ruff\s*:|pylint\s*:|rubocop:|shellcheck\s+disable|nolint/;

const DEFAULT_LIMIT = 400;

const Input = Schema.Struct({
  targets: Schema.Array(Schema.String).annotate({
    description:
      "Files or directories to inventory, relative to the project directory or absolute.",
  }),
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: `Maximum hits to return. Default ${DEFAULT_LIMIT}.`,
  }),
  offset: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: "Hits to skip before the returned page starts. Default 0.",
  }),
});

const Output = Schema.Struct({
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
  total: Schema.Number,
  suppressions: Schema.Number,
  scanned: Schema.Number,
  truncated: Schema.Boolean,
});

type Page = typeof Output.Type;
type Kind = Page["hits"][number]["kind"];

const DESCRIPTION = `Scan source files and directories to inventory code comments, docblocks, and lint or type suppressions.
Lexically extracts //, /* */, and # comments without failing on mid-edit syntax, classifying eslint-disable, biome-ignore, prettier-ignore, @ts-ignore, @ts-expect-error, @ts-nocheck, noqa, ruff, pylint, rubocop, shellcheck, and nolint directives as suppressions with paged file and line hits.`;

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

const scanFile = (text: string, ext: string): ReadonlyArray<RawHit> => {
  const style = HASH_STYLE.has(ext) ? "hash" : C_STYLE.has(ext) ? "c" : undefined;
  if (style === undefined) return [];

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
    }

    line = at + newlines(start, cursor);
  }

  return hits;
};

const filesIn = async (target: string): Promise<ReadonlyArray<string>> => {
  const stat = await Bun.file(target)
    .stat()
    .catch(() => undefined);
  if (stat === undefined) throw new Error("no such file or directory");
  if (stat.isFile()) return [target];

  const glob = new Bun.Glob("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,py,sh,rb,yml,yaml,toml}");
  const found: Array<string> = [];

  for await (const entry of glob.scan({ cwd: target, absolute: true, dot: false })) {
    if (entry.split("/").some((part) => SKIP.has(part))) continue;
    found.push(entry);
  }

  return found.toSorted();
};

const reason = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** Whether `target` is lexically at or under `root`. */
const within = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

const realOf = async (path: string): Promise<string | undefined> =>
  realpath(path).catch(() => undefined);

type FileScan =
  | { readonly kind: "outside" }
  | { readonly kind: "failed"; readonly name: string; readonly reason: string }
  | { readonly kind: "empty"; readonly name: string }
  | { readonly kind: "scanned"; readonly name: string; readonly hits: ReadonlyArray<RawHit> };

/** Read and scan one file, refusing a real path that leaves the root. */
const scanInto = async (
  directory: string,
  file: string,
  root: string,
  rootReal: string,
): Promise<FileScan> => {
  const real = await realOf(file);
  const inside = real === undefined ? within(root, file) : within(rootReal, real);
  if (!inside) return { kind: "outside" };

  const name = relative(directory, file).split("\\").join("/");
  let text: string;
  try {
    text = await Bun.file(file).text();
  } catch (cause) {
    return { kind: "failed", name, reason: reason(cause) };
  }

  const hits = scanFile(text, file.slice(file.lastIndexOf(".")));
  return hits.length === 0 ? { kind: "empty", name } : { kind: "scanned", name, hits };
};

const inventory = async (
  directory: string,
  root: string,
  input: {
    readonly targets: ReadonlyArray<string>;
    readonly limit?: number;
    readonly offset?: number;
  },
): Promise<Page> => {
  const rootReal = (await realOf(root)) ?? root;
  const offset = input.offset ?? 0;
  const limit = input.limit ?? DEFAULT_LIMIT;
  const found: Array<Page["hits"][number]> = [];
  const errors: Array<{ target: string; reason: string }> = [];
  const empty: Array<string> = [];
  let scanned = 0;

  for (const asked of input.targets) {
    const before = found.length;
    let failed = false;

    let files: ReadonlyArray<string>;
    try {
      files = await filesIn(resolve(directory, asked));
    } catch (cause) {
      failed = true;
      errors.push({ target: asked, reason: reason(cause) });
      continue;
    }

    for (const file of files) {
      const scan = await scanInto(directory, file, root, rootReal);
      if (scan.kind === "outside" || scan.kind === "empty") continue;
      if (scan.kind === "failed") {
        failed = true;
        errors.push({ target: scan.name, reason: scan.reason });
        continue;
      }
      scanned += 1;
      for (const hit of scan.hits) found.push({ ...hit, file: scan.name });
    }

    if (found.length === before && !failed) empty.push(asked);
  }

  const hits = found.slice(offset, offset + limit);
  return {
    hits,
    errors,
    empty,
    total: found.length,
    suppressions: found.filter((hit) => hit.kind === "suppression").length,
    scanned,
    truncated: offset + hits.length < found.length,
  };
};

export const comments = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => ({
  name: "comments",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input, context) =>
    Effect.gen(function* () {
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

      const page = yield* Effect.promise(() =>
        inventory(directory, root, { ...input, targets: allowed }),
      );

      return { output: { ...page, errors: [...refused, ...page.errors] } };
    }),
});
