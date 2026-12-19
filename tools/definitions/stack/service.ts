import { Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer, Schema } from "effect";
import { Process } from "#tools/process";
import { type Blocker, decide, decideStack, landingOf, type Snapshot } from "./classify";
import { listingFor, readPr, readStackByNumber, repo } from "./read";
import { type StackSummary, topologyOf } from "./topology";

export const Input = Schema.Struct({
  prs: Schema.optionalKey(Schema.Array(Schema.Number)).annotate({
    description: "Pull request numbers, lowest first. Omit to use every open PR in the repository.",
  }),
  stackNumber: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))).annotate({
    description: "Native GitHub stack number to read, bottom to top. Do not pass with prs.",
  }),
  allowDraft: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Treat a draft as landable. Default false.",
  }),
});

const BlockerSchema = Schema.Struct({
  kind: Schema.Literals([
    "merge-conflicts",
    "review-threads",
    "failing-checks",
    "merge-gate",
    "unreadable",
  ]),
  pr: Schema.Number,
  detail: Schema.String,
});

const StackPlacementSchema = Schema.Struct({
  number: Schema.Number,
  position: Schema.Number,
  size: Schema.Number,
  base: Schema.String,
});

const QueuePlacementSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["not-queued"]),
    queueEnabled: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literals(["queued"]),
    state: Schema.Literals(["QUEUED", "AWAITING_CHECKS", "MERGEABLE", "UNMERGEABLE", "LOCKED"]),
    position: Schema.Number,
    enqueuedAt: Schema.String,
    estimatedTimeToMerge: Schema.optionalKey(Schema.Number),
  }),
  Schema.Struct({ kind: Schema.Literals(["unknown"]), why: Schema.String }),
  Schema.Struct({ kind: Schema.Literals(["unavailable"]), why: Schema.String }),
  Schema.Struct({ kind: Schema.Literals(["unreadable"]), why: Schema.String }),
]);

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
  blocker: Schema.optionalKey(BlockerSchema),
  base: Schema.optionalKey(Schema.String),
  head: Schema.optionalKey(Schema.String),
  headSha: Schema.optionalKey(Schema.String),
  stack: Schema.optionalKey(StackPlacementSchema),
  queue: Schema.optionalKey(QueuePlacementSchema),
  autoMerge: Schema.optionalKey(Schema.Boolean),
});

const StackSummarySchema = Schema.Struct({
  number: Schema.Number,
  base: Schema.String,
  prs: Schema.Array(Schema.Number),
  open: Schema.Array(Schema.Number),
  complete: Schema.Boolean,
});

const TopologySchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["native"]), stacks: Schema.Array(StackSummarySchema) }),
  Schema.Struct({
    kind: Schema.Literals(["chain"]),
    chains: Schema.Array(Schema.Array(Schema.Number)),
  }),
  Schema.Struct({ kind: Schema.Literals(["list"]) }),
  Schema.Struct({ kind: Schema.Literals(["unavailable"]), why: Schema.String }),
]);

const LandingSchema = Schema.Struct({
  frontier: Schema.Union([Schema.Number, Schema.Null]),
  ceiling: Schema.Union([Schema.Number, Schema.Null]),
  queued: Schema.Array(Schema.Number),
});

export const Output = Schema.Struct({
  stack: Schema.Literals(["blocker", "waiting", "clear"]),
  blocker: Schema.optionalKey(BlockerSchema),
  ready: Schema.Array(Schema.Number),
  rows: Schema.Array(Row),
  problems: Schema.optionalKey(Schema.String),
  topology: Schema.optionalKey(TopologySchema),
  landing: Schema.optionalKey(LandingSchema),
  capabilities: Schema.optionalKey(
    Schema.Struct({
      stack: Schema.Boolean,
      queue: Schema.Boolean,
      autoMerge: Schema.Boolean,
    }),
  ),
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

    if (input.prs !== undefined && input.stackNumber !== undefined)
      return yield* Effect.fail(
        new Tool.Error({
          message: "spectre.stack takes prs or stackNumber, not both. Pass one.",
        }),
      );

    const record =
      input.stackNumber === undefined
        ? undefined
        : yield* readStackByNumber(directory, input.stackNumber);

    if (record !== undefined && !record.ok)
      return yield* Effect.fail(
        new Tool.Error({
          message: `stack #${input.stackNumber} could not be read, so this stack decides nothing: ${record.problem}`,
        }),
      );

    const listed =
      record === undefined
        ? yield* listingFor(directory, input.prs)
        : ({ numbers: record.stack.prs } as const);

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

    const capabilities = reads.reduce(
      (sum, read) => ({
        stack: sum.stack || read.capabilities.stack,
        queue: sum.queue || read.capabilities.queue,
        autoMerge: sum.autoMerge || read.capabilities.autoMerge,
      }),
      { stack: false, queue: false, autoMerge: false },
    );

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

    const topology =
      record === undefined
        ? topologyOf(snapshots)
        : ({
            kind: "native" as const,
            stacks: [
              {
                number: record.stack.number,
                base: record.stack.base,
                prs: [...record.stack.prs],
                open: snapshots.filter((row) => row.kind === "open").map((row) => row.number),
                complete: true,
              } satisfies StackSummary,
            ],
          } as const);

    const explicitOrder =
      input.stackNumber !== undefined || input.prs !== undefined ? numbers : undefined;
    const landing =
      explicitOrder === undefined ? undefined : landingOf(snapshots, explicitOrder, allowDraft);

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
        topology,
        ...(landing === undefined ? {} : { landing }),
        capabilities,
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
