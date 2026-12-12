import type { Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer, Schema } from "effect";
import { Process } from "#tools/process";
import { DEFAULT_LIMIT, DEFAULT_MAX_BODY_CHARS, history } from "./read";

export const Input = Schema.Struct({
  path: Schema.String.annotate({
    description: "File to read the history of, relative to the project directory or absolute.",
  }),
  line: Schema.optionalKey(Schema.Number).annotate({
    description: "Also blame this line, which answers who last changed it and when.",
  }),
  contains: Schema.optionalKey(Schema.String).annotate({
    description:
      "Only commits whose MESSAGE contains this. Use it to find the one that explained itself.",
  }),
  matches: Schema.optionalKey(Schema.String).annotate({
    description:
      "Only commits whose DIFF added or removed this exact text. This is the pickaxe, and it is how you find the commit that introduced a line nobody wrote a message about.",
  }),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))).annotate({
    description: `Commits to return, newest first. Default ${DEFAULT_LIMIT}.`,
  }),
  maxBodyChars: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: `Maximum characters per commit body before truncation. Default ${DEFAULT_MAX_BODY_CHARS}.`,
  }),
});

const Commit = Schema.Struct({
  sha: Schema.String,
  short: Schema.String,
  date: Schema.String,
  author: Schema.String,
  subject: Schema.String,
  body: Schema.String,
  reverts: Schema.Boolean,
});

export const Output = Schema.Struct({
  path: Schema.String,
  found: Schema.Boolean,
  introducedBy: Schema.optionalKey(Commit),
  commits: Schema.Array(Commit),
  blame: Schema.optionalKey(
    Schema.Struct({
      line: Schema.Number,
      sha: Schema.String,
      author: Schema.String,
      date: Schema.String,
      summary: Schema.String,
    }),
  ),
  ownership: Schema.optionalKey(
    Schema.Struct({
      commits: Schema.Number,
      authors: Schema.Number,
      major: Schema.Struct({
        author: Schema.String,
        commits: Schema.Number,
        share: Schema.Number,
      }),
      minor: Schema.Number,
    }),
  ),
  reverts: Schema.Number,
  authors: Schema.Array(Schema.String),
  first: Schema.optionalKey(Schema.String),
  last: Schema.optionalKey(Schema.String),
  bodies: Schema.Number,
  problems: Schema.optionalKey(Schema.String),
});

type Result = Tool.Result<typeof Output>;

const executeHistory = (directory: string) =>
  Effect.fn("spectre.history.execute")(function* (input: typeof Input.Type) {
    const { problems, introducedBy, blame, first, last, ownership, ...rest } = yield* history(
      directory,
      input,
    );
    return {
      output: {
        ...rest,
        ...(introducedBy === null ? {} : { introducedBy }),
        ...(blame === null ? {} : { blame }),
        ...(ownership === null ? {} : { ownership }),
        ...(first === null ? {} : { first }),
        ...(last === null ? {} : { last }),
        ...(problems.length > 0 ? { problems: problems.join("\n") } : {}),
      },
    } satisfies Result;
  });

interface HistoryInterface {
  readonly execute: (input: typeof Input.Type) => Effect.Effect<Result>;
}

export class History extends Context.Service<History, HistoryInterface>()("spectre/History") {}

const layerFor = (directory: string) =>
  Layer.effect(
    History,
    Effect.gen(function* () {
      const process = yield* Process;
      return {
        execute: (input: typeof Input.Type) =>
          executeHistory(directory)(input).pipe(Effect.provideService(Process, process)),
      } satisfies HistoryInterface;
    }),
  );

export const historyLayer = (directory: string) => layerFor(directory);

export const appLayer = (directory: string) =>
  layerFor(directory).pipe(Layer.provideMerge(Process.layer));
