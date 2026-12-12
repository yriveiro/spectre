import { Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer, Schema } from "effect";
import { Process } from "#tools/process";
import { type Blocker, decide, decideStack, type Snapshot } from "./classify";
import { listingFor, readPr, repo } from "./read";

export const Input = Schema.Struct({
  prs: Schema.optionalKey(Schema.Array(Schema.Number)).annotate({
    description: "Pull request numbers, lowest first. Omit to use every open PR in the repository.",
  }),
  allowDraft: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Treat a draft as landable. Default false.",
  }),
});

const Row = Schema.Struct({
  number: Schema.Number,
  kind: Schema.Literals(["open", "merged", "closed"]),
  mergeable: Schema.String,
  mergeStateStatus: Schema.String,
  isDraft: Schema.Boolean,
  reviewDecision: Schema.String,
  ci: Schema.Literals(["clean", "pending", "failing", "github-rejected"]),
  threads: Schema.Number,
  decision: Schema.Literals(["blocker", "waiting", "ready", "merged"]),
  blocker: Schema.optionalKey(
    Schema.Struct({
      kind: Schema.Literals([
        "merge-conflicts",
        "review-threads",
        "failing-checks",
        "merge-gate",
        "unreadable",
      ]),
      pr: Schema.Number,
      detail: Schema.String,
    }),
  ),
});

export const Output = Schema.Struct({
  stack: Schema.Literals(["blocker", "waiting", "clear"]),
  blocker: Schema.optionalKey(
    Schema.Struct({
      kind: Schema.Literals([
        "merge-conflicts",
        "review-threads",
        "failing-checks",
        "merge-gate",
        "unreadable",
      ]),
      pr: Schema.Number,
      detail: Schema.String,
    }),
  ),
  ready: Schema.Array(Schema.Number),
  rows: Schema.Array(Row),
  problems: Schema.optionalKey(Schema.String),
});

type Result = Tool.Result<typeof Output>;

const decisionOf = (row: Snapshot, allowDraft: boolean) => {
  const one = decide(row, allowDraft);
  return one.kind === "blocker"
    ? { decision: "blocker" as const, blocker: one.blocker }
    : { decision: one.kind };
};

const executeStack = (directory: string) =>
  Effect.fn("spectre.stack.execute")(function* (input: typeof Input.Type) {
    const allowDraft = input.allowDraft ?? false;
    const problems: Array<string> = [];

    const listed = yield* listingFor(directory, input.prs);

    if ("problem" in listed)
      return yield* Effect.fail(
        new Tool.Error({
          message: `gh could not list the open pull requests, so this stack decides nothing: ${listed.problem}`,
        }),
      );

    const numbers = listed.numbers;
    if (numbers.length === 0) return { output: { stack: "clear" as const, ready: [], rows: [] } };

    const slug = yield* repo(directory);
    const reads = yield* Effect.all(
      numbers.map((one) => readPr(directory, one, slug)),
      { concurrency: "unbounded" },
    );
    for (const read of reads) problems.push(...read.problems);

    const rows = reads.map((read) => ({
      ...read.snapshot,
      ...decisionOf(read.snapshot, allowDraft),
    }));
    const snapshots = reads.map((read) => read.snapshot);

    const verdict = decideStack(snapshots, allowDraft);
    const ready = snapshots
      .filter((row) => decide(row, allowDraft).kind === "ready")
      .map((row) => row.number);

    const blocker: Blocker | undefined = verdict.kind === "blocker" ? verdict.blocker : undefined;

    return {
      output: {
        stack:
          verdict.kind === "blocker"
            ? ("blocker" as const)
            : verdict.kind === "waiting"
              ? ("waiting" as const)
              : ("clear" as const),
        ...(blocker === undefined ? {} : { blocker }),
        ready,
        rows,
        ...(problems.length > 0 ? { problems: problems.join("\n") } : {}),
      },
    } satisfies Result;
  });

interface StackInterface {
  readonly execute: (input: typeof Input.Type) => Effect.Effect<Result, Tool.Error>;
}

export class Stack extends Context.Service<Stack, StackInterface>()("spectre/Stack") {}

const layerFor = (directory: string) =>
  Layer.effect(
    Stack,
    Effect.gen(function* () {
      const process = yield* Process;
      return {
        execute: (input: typeof Input.Type) =>
          executeStack(directory)(input).pipe(Effect.provideService(Process, process)),
      } satisfies StackInterface;
    }),
  );

export const stackLayer = (directory: string) => layerFor(directory);

export const appLayer = (directory: string) =>
  layerFor(directory).pipe(Layer.provideMerge(Process.layer));
