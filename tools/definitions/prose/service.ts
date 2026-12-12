import { relative, resolve } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import { Tool } from "@opencode/plugin/effect";
import type { AbsolutePath } from "@opencode/schema/schema";
import { Context, Effect, Layer, Schema } from "effect";
import { Process } from "#tools/process";
import { routingAppLayer } from "../routing";
import { Routing } from "../routing/service";
import { approves, deciding, type Loaded, loadDictionary, lookup } from "./dictionary";
import { lint, RULE_NAMES } from "./rules";

export const Input = Schema.Struct({
  targets: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Files or directories holding prose, relative to the project directory or absolute. A directory is walked for .md, .mdx and .markdown. Omit to check `text` in memory or ask about words only.",
  }),
  text: Schema.optionalKey(Schema.String).annotate({
    description: "Inline Markdown text to check in memory without writing a scratch file on disk.",
  }),
  disable: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: `Rule names to skip. Known: ${RULE_NAMES.join(", ")}.`,
  }),
  words: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Words to rule on against the dictionary, lowercased or not. Returns the approved or not-approved verdict and the part of speech it holds for. Omit to skip the lexical half.",
  }),
  dictionary: Schema.optionalKey(Schema.String).annotate({
    description:
      "A dictionary export to use instead of the one spectre.json names. Omit to use the configured path, which is the normal case.",
  }),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: "Maximum findings to return. Default 400.",
  }),
  offset: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: "Findings to skip before the returned page starts. Default 0.",
  }),
});

export const Output = Schema.Struct({
  findings: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      line: Schema.Number,
      rule: Schema.String,
      level: Schema.Literals(["hard", "advisory"]),
      text: Schema.String,
      why: Schema.String,
    }),
  ),
  errors: Schema.Array(Schema.Struct({ target: Schema.String, reason: Schema.String })),
  empty: Schema.Array(Schema.String),
  hard: Schema.Number,
  advisory: Schema.Number,
  total: Schema.Number,
  scanned: Schema.Number,
  truncated: Schema.Boolean,
  rulings: Schema.Array(
    Schema.Struct({
      word: Schema.String,
      verdict: Schema.Literals(["approved", "not-approved", "unknown"]),
      pos: Schema.optionalKey(Schema.String),
      headword: Schema.String,
      approvedFor: Schema.Array(Schema.String),
      alternatives: Schema.Array(Schema.Struct({ word: Schema.String, pos: Schema.String })),
      meaning: Schema.String,
      page: Schema.String,
      /** Parts of speech this word is NOT approved for, when it splits by part of speech. */
      alsoNotApprovedFor: Schema.Array(Schema.String),
    }),
  ),
  dictionary: Schema.optionalKey(
    Schema.Struct({
      path: Schema.String,
      issue: Schema.String,
      entries: Schema.Number,
      problem: Schema.optionalKey(Schema.String),
    }),
  ),
});

type Page = typeof Output.Type;

const DEFAULT_LIMIT = 400;

const _DESCRIPTION = `Check Markdown prose against ASD-STE100 Simplified Technical English grammar rules and approved-word dictionaries.
Reports hard violations (semicolons, phrasal verbs, nominalizations, marketing adjectives, sentences over 25 words) and advisory findings (passive voice, present perfect) across .md, .mdx and .markdown files, plus optional lexical word rulings against a configured STE dictionary JSON export.`;

const PROSE = new Set([".md", ".mdx", ".markdown"]);

const filesIn = Effect.fn("spectre.prose.filesIn")(function* (target: string) {
  const stat = yield* Effect.result(
    Effect.tryPromise({ try: () => Bun.file(target).stat(), catch: (cause) => cause }),
  );
  if (stat._tag === "Failure") return yield* Effect.fail(new Error("no such file or directory"));
  if (stat.success.isFile()) return [target] as const;

  const found = yield* Effect.result(
    Effect.tryPromise({
      try: async () => {
        const entries: Array<string> = [];
        const glob = new Bun.Glob("**/*.{md,mdx,markdown}");
        for await (const entry of glob.scan({ cwd: target, absolute: true, dot: false })) {
          if (entry.split("/").some((part) => part === "node_modules" || part === ".git")) continue;
          entries.push(entry);
        }
        return entries;
      },
      catch: (cause) => cause,
    }),
  );
  if (found._tag === "Failure")
    return yield* Effect.fail(
      found.failure instanceof Error ? found.failure : new Error(String(found.failure)),
    );
  return found.success.toSorted();
});

type Scan = {
  findings: Array<Page["findings"][number]>;
  errors: Array<{ target: string; reason: string }>;
  empty: Array<string>;
  scanned: number;
};

const reason = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

const unknownRules = (names: ReadonlyArray<string> | undefined): ReadonlyArray<string> =>
  [...new Set(names ?? [])].filter((name) => !RULE_NAMES.includes(name));

const unrecognized = (names: ReadonlyArray<string>): Tool.Error =>
  new Tool.Error({
    message: `unknown rule: ${names.join(", ")}. known: ${RULE_NAMES.join(", ")}`,
  });

/** One target, one answer. A target that cannot be read is an error row, never a throw. */
const scanTarget = Effect.fn("spectre.prose.scanTarget")(function* (
  asked: string,
  directory: string,
  disabled: ReadonlySet<string>,
) {
  const none: Scan = { findings: [], errors: [], empty: [], scanned: 0 };
  const target = resolve(directory, asked);

  const listed = yield* Effect.result(filesIn(target));
  if (listed._tag === "Failure")
    return { ...none, errors: [{ target: asked, reason: reason(listed.failure) }] };
  const files = listed.success;

  const findings: Array<Page["findings"][number]> = [];
  const errors: Array<{ target: string; reason: string }> = [];
  let scanned = 0;

  for (const file of files) {
    if (!PROSE.has(file.slice(file.lastIndexOf(".")).toLowerCase())) continue;
    const text = yield* Effect.result(
      Effect.tryPromise({ try: () => Bun.file(file).text(), catch: (cause) => cause }),
    );
    if (text._tag === "Failure") {
      errors.push({ target: asked, reason: reason(text.failure) });
      continue;
    }
    const found = lint(text.success, disabled);
    if (found.length === 0) continue;
    scanned += 1;
    const name = relative(directory, file).split("\\").join("/");
    for (const one of found) findings.push({ ...one, file: name });
  }

  return { findings, errors, empty: findings.length === 0 ? [asked] : [], scanned };
});

/** One word, one row. The verdict plus the entry a reader would check in their own PDF. */
const rule = (loaded: Loaded, word: string): Page["rulings"][number] => {
  const asked = word.trim();
  const got = approves(loaded, asked);
  // The entry that decided the verdict, not the first one in the file: `check`
  // has two, and the noun is approved while the verb is not.
  const decided = deciding(got);
  const known = decided === undefined ? lookup(loaded, asked) : got.all;

  return {
    word: asked,
    verdict: got.verdict,
    pos: decided?.pos === "" || decided === undefined ? undefined : decided.pos,
    headword: decided?.headword ?? "",
    approvedFor: got.applicable.filter((one) => one.approved).map((one) => one.pos || "any"),
    // The alternatives belong to the entries that were ruled on, not to every
    // sense the word happens to have.
    alternatives: got.applicable.flatMap((one) => one.alternatives),
    meaning: decided?.meaning ?? "",
    page: decided?.page ?? "",
    // One word, more than one verdict, when the dictionary splits it by part of
    // speech and the caller did not say which. A reader needs to see both.
    alsoNotApprovedFor: known.filter((one) => !one.approved).map((one) => one.pos || "any"),
  };
};

/** Words, or nothing. The structural half does not need a dictionary. */
const rulings = Effect.fn("spectre.prose.rulings")(function* (
  words: ReadonlyArray<string> | undefined,
  path: string | undefined,
) {
  if (words === undefined || path === undefined) return { rulings: [] };

  const loaded = yield* loadDictionary(path);
  return {
    rulings: words.map((one) => rule(loaded, one)),
    dictionary: {
      path,
      issue: loaded.issue,
      entries: loaded.count,
      problem: "problem" in loaded ? loaded.problem : undefined,
    },
  };
});

const inventory = Effect.fn("spectre.prose.inventory")(function* (
  directory: string,
  input: {
    readonly targets?: ReadonlyArray<string>;
    readonly text?: string;
    readonly disable?: ReadonlyArray<string>;
    readonly words?: ReadonlyArray<string>;
    readonly dictionary?: string;
    readonly limit?: number;
    readonly offset?: number;
  },
  configured: string | undefined,
) {
  const offset = input.offset ?? 0;
  const limit = input.limit ?? DEFAULT_LIMIT;
  const disabled = new Set(input.disable ?? []);

  const found: Array<Page["findings"][number]> = [];
  const errors: Array<{ target: string; reason: string }> = [];
  const empty: Array<string> = [];
  let scanned = 0;

  if (input.text !== undefined) {
    const inlineFound = lint(input.text, disabled);
    if (inlineFound.length === 0) {
      empty.push("<text>");
    } else {
      scanned += 1;
      for (const one of inlineFound) found.push({ ...one, file: "<text>" });
    }
  }

  const scans = yield* Effect.all(
    (input.targets ?? []).map((asked) => scanTarget(asked, directory, disabled)),
    { concurrency: "unbounded" },
  );

  for (const one of scans) {
    found.push(...one.findings);
    errors.push(...one.errors);
    empty.push(...one.empty);
    scanned += one.scanned;
  }

  const ordered = found.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const page = ordered.slice(offset, offset + limit);

  const said = yield* rulings(input.words, input.dictionary ?? configured);

  return {
    findings: page,
    errors,
    empty,
    hard: ordered.filter((one) => one.level === "hard").length,
    advisory: ordered.filter((one) => one.level === "advisory").length,
    total: ordered.length,
    scanned,
    truncated: offset + page.length < ordered.length,
    rulings: said.rulings,
    dictionary: said.dictionary,
  };
});

type Result = Tool.Result<typeof Output>;

const executeProse = (directory: AbsolutePath, routing: RoutingServiceShape) =>
  Effect.fn("spectre.prose.execute")(function* (input: typeof Input.Type) {
    const unknown = unknownRules(input.disable);
    if (unknown.length > 0) return yield* Effect.fail(unrecognized(unknown));
    const configured =
      input.dictionary !== undefined
        ? input.dictionary
        : input.words === undefined
          ? undefined
          : yield* routing.dictionaryPath(directory);
    return { output: yield* inventory(directory, input, configured) } satisfies Result;
  });

interface ProseInterface {
  readonly execute: (input: typeof Input.Type) => Effect.Effect<Result, Tool.Error>;
}

export class Prose extends Context.Service<Prose, ProseInterface>()("spectre/Prose") {}

type RoutingServiceShape = Context.Service.Shape<typeof Routing>;
const layerFor = (directory: AbsolutePath) =>
  Layer.effect(
    Prose,
    Effect.gen(function* () {
      const routing = yield* Routing;
      const process = yield* Process;
      return {
        execute: (input: typeof Input.Type) =>
          executeProse(directory, routing)(input).pipe(Effect.provideService(Process, process)),
      } satisfies ProseInterface;
    }),
  );

export const proseLayer = (directory: AbsolutePath) => layerFor(directory);

export const appLayer = (directory: AbsolutePath, ctx: Plugin.Context) =>
  layerFor(directory).pipe(Layer.provideMerge(routingAppLayer(ctx)));
