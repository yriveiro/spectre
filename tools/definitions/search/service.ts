import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Context, Effect, Layer } from "effect";
import { Process } from "#tools/process";
import { provideWith } from "#tools/result";
import { CONTRACT, INSTALL, type SearchInputValue, type SearchOutput } from "./contract";
import { legendSeenFile, recordLegendSeen } from "./legend";
import { argv, type Health, type SearchRoute } from "./policy";
import { probeWith } from "./probe";
import { rootOf } from "./root";
import { type RunResult, run, scope } from "./run";
import { reroutedOf } from "./state";
import { type BatchLines, batchLines, parseBatch } from "./wire";

type SearchResult = Tool.Result<typeof SearchOutput>;

interface SelectedRoute {
  readonly route: SearchRoute;
  readonly verb: (typeof SearchOutput.Type)["verb"];
  readonly reason: string;
}

const HEADER_AT = 8_192;

const GRAPH_KEYS = ["at", "impact", "uses", "around"] as const;

const atProblem = (location: string): string | undefined => {
  if (location.trim() === "") return "`at` needs FILE:LINE, for example src/a.ts:12.";
  if (location.includes("\n") || location.includes("\r")) return "`at` must not contain a newline.";
  const colon = location.lastIndexOf(":");
  if (colon === -1) return "`at` needs FILE:LINE, for example src/a.ts:12.";
  const file = location.slice(0, colon);
  const line = location.slice(colon + 1);
  if (file === "" || !/^[1-9][0-9]*$/.test(line)) {
    return "`at` needs FILE:LINE, for example src/a.ts:12.";
  }
  return undefined;
};

const argProblemOf = (input: SearchInputValue): string | undefined => {
  for (const key of GRAPH_KEYS) {
    const value = input[key];
    if (value === undefined) continue;
    if (key === "at") {
      const problem = atProblem(value);
      if (problem !== undefined) return problem;
      continue;
    }
    if (value.trim() === "") return `\`${key}\` needs a non-empty symbol selector.`;
    if (value.includes("\n") || value.includes("\r")) {
      return `\`${key}\` must not contain a newline.`;
    }
  }
  return undefined;
};

const routeOf = (input: SearchInputValue): SelectedRoute | undefined => {
  if (input.at !== undefined && input.at !== "") {
    return { route: { kind: "at", location: input.at }, verb: "at", reason: "at" };
  }
  if (input.impact !== undefined && input.impact !== "") {
    return {
      route: { kind: "impact", symbol: input.impact },
      verb: "impact",
      reason: "impact",
    };
  }
  if (input.uses !== undefined && input.uses !== "") {
    return { route: { kind: "uses", symbol: input.uses }, verb: "uses", reason: "uses" };
  }
  if (input.around !== undefined && input.around !== "") {
    return { route: { kind: "around", symbol: input.around }, verb: "around", reason: "around" };
  }
  if (input.expand !== undefined && input.expand !== "") {
    return { route: { kind: "expand", symbol: input.expand }, verb: "expand", reason: "expand" };
  }
  const text = input.query ?? input.pattern ?? "";
  if (text === "") return undefined;
  if (input.query !== undefined && input.query !== "") {
    return { route: { kind: "task", task: input.query }, verb: "for", reason: "query" };
  }
  if (input.kind === "regex") {
    return { route: { kind: "regex", pattern: text }, verb: "regex", reason: "kind" };
  }
  if (input.kind === "task") {
    return { route: { kind: "task", task: text }, verb: "for", reason: "kind" };
  }
  return { route: { kind: "literal", text }, verb: "grep", reason: "pattern" };
};

const batchMessage = (built: Extract<BatchLines, { readonly ok: false }>): string => {
  switch (built.why) {
    case "empty":
      return "`queries` is empty; pass at least one { verb, arg } lookup.";
    case "too-many":
      return "`queries` holds more than 8 lookups; pass at most 8.";
    case "unknown-verb":
      return `\`queries\` index ${built.index ?? 0} has an unknown verb; it is not one of ripwire's 18 read verbs.`;
    case "empty-arg":
      return `\`queries\` index ${built.index ?? 0} has an empty arg.`;
    case "newline":
      return `\`queries\` index ${built.index ?? 0} has a newline in arg.`;
  }
};

const ignoredOf = (input: SearchInputValue): string => {
  const ignored: Array<string> = [];
  if (input.include !== undefined) ignored.push("include");
  if (input.caseSensitive !== undefined) ignored.push("caseSensitive");
  if (input.limit !== undefined) ignored.push("limit");
  return ignored.length === 0
    ? ""
    : `Ignored ${ignored.join(", ")}: the code index does not filter by ${ignored.length === 1 ? "it" : "them"}.`;
};

const withIgnored = (note: string | undefined, ignored: string): { note?: string } => {
  if (ignored === "") return note === undefined ? {} : { note };
  return { note: note === undefined ? ignored : `${note} ${ignored}` };
};

const contentOf = (output: {
  readonly status: (typeof SearchOutput.Type)["status"];
  readonly reason: string;
  readonly answer: string;
  readonly note?: string;
}): string => {
  if (output.answer !== "") {
    return output.note !== undefined && output.note !== ""
      ? `${output.answer}\n[${output.note}]`
      : output.answer;
  }
  return `[spectre_search:${output.status}] (${output.reason}) ${output.note ?? ""}`.trim();
};

const refusedOutput = (
  reason: string,
  note: string,
  verb: (typeof SearchOutput.Type)["verb"] = "grep",
) => {
  const output = {
    tool: "spectre_search" as const,
    verb,
    status: "refused" as const,
    command: "",
    answer: "",
    reason,
    note,
  };
  return { output, content: contentOf(output) };
};

const absentOutput = (health: Exclude<Health, { readonly kind: "ready" }>) => {
  const note =
    health.kind === "stale"
      ? `${health.binary} is version ${health.version}, older than 0.7.2. Run ripwire --doctor.`
      : `${health.why}. Install it:\n${INSTALL}`;
  const output = {
    tool: "spectre_search" as const,
    verb: "grep" as const,
    status: "absent" as const,
    command: "",
    answer: "",
    reason: "no-instrument",
    note,
  };
  return { output, content: contentOf(output) };
};

// ripwire's --limit page is file-grain. Widening a routed, tiny or stop= answer
// would replace the callers/defs answer with a file list, so only a ranked page
// is a widening candidate.
const settledAnswer = (result: RunResult): boolean => {
  const head = result.answer.slice(0, HEADER_AT);
  const root = /<(?:ctx|for)\b[^>]*>/.exec(head)?.[0] ?? "";
  return /\b(?:shape|stop|class|answer)="/.test(root) || /<route\b/.test(head);
};

const thinCoverage = (result: RunResult): number | undefined => {
  if (result.status !== "answered" && result.status !== "partial") return undefined;
  if (settledAnswer(result)) return undefined;
  const match = /<(?:ctx|for)\b[^>]*\bcoverage="(\d+)"/.exec(result.answer.slice(0, HEADER_AT));
  if (match?.[1] === undefined) return undefined;
  const coverage = Number(match[1]);
  return coverage < 50 ? coverage : undefined;
};

const mergeWidened = (initial: RunResult, widened: RunResult, coverage: number): RunResult => {
  if (widened.status !== "answered" && widened.status !== "partial") return initial;
  const status =
    initial.status === "partial" || widened.status === "partial" ? "partial" : "answered";
  const widenNote = `Widened with --limit=40 because initial coverage was ${coverage}% (<50%).`;
  const note = [initial.note, widened.note, widenNote]
    .filter((part): part is string => part !== undefined && part !== "")
    .join(" ");
  return {
    status,
    command: `${initial.command} && ${widened.command}`,
    answer: widened.answer,
    ...(note === "" ? {} : { note }),
  };
};

const recordIfAnswered = Effect.fn("spectre.search.recordAnswered")(function* (
  ctx: Plugin.Context,
  binary: string,
  sessionID: string,
  result: RunResult,
) {
  if (result.status !== "answered" && result.status !== "partial") return;
  yield* recordLegendSeen(ctx, binary, sessionID, result.answer);
});

const widenArgs = (
  ctx: Plugin.Context,
  scoped: string,
  task: string,
  sessionID: string,
): string[] => {
  const seen = legendSeenFile(ctx, sessionID);
  return [
    scoped,
    `--for=${task}`,
    "--limit=40",
    ...(seen === undefined ? [] : [`--legend-seen=${seen}`]),
  ];
};

const runSearchRoute = Effect.fn("spectre.search.route")(function* (params: {
  readonly ctx: Plugin.Context;
  readonly binary: string;
  readonly sessionID: string;
  readonly root: string;
  readonly scoped: string;
  readonly route: SearchRoute;
  readonly budget?: number;
  readonly page?: number;
  readonly fresh?: boolean;
}) {
  const options = params.fresh === undefined ? {} : { fresh: params.fresh };
  const initialSeen = legendSeenFile(params.ctx, params.sessionID);
  const initial = yield* run(
    params.root,
    argv({
      route: params.route,
      root: params.scoped,
      ...(params.budget === undefined ? {} : { budget: params.budget }),
      ...(params.page === undefined ? {} : { page: params.page }),
      ...(initialSeen === undefined ? {} : { legendSeen: initialSeen }),
    }),
    options,
  );
  yield* recordIfAnswered(params.ctx, params.binary, params.sessionID, initial);
  if (params.route.kind !== "task" || (params.page ?? 1) > 1) return initial;
  const coverage = thinCoverage(initial);
  if (coverage === undefined) return initial;
  const widened = yield* run(
    params.root,
    widenArgs(params.ctx, params.scoped, params.route.task, params.sessionID),
    options,
  );
  yield* recordIfAnswered(params.ctx, params.binary, params.sessionID, widened);
  return mergeWidened(initial, widened, coverage);
});

const formatSearchResult = (
  selected: SelectedRoute,
  result: RunResult,
  ignored: string,
  wasRerouted: boolean,
) => {
  const answer = wasRerouted ? `${CONTRACT.sentinel}\n${result.answer}` : result.answer;
  const output = {
    tool: "spectre_search" as const,
    verb: selected.verb,
    status: result.status,
    command: result.command,
    answer,
    ...(wasRerouted ? { rerouted: true as const } : {}),
    reason: selected.reason,
    ...withIgnored(result.note, ignored),
  };
  return { output, content: contentOf(output) };
};

type BatchFile =
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "write-failed" };

const batchFileOf = (payload: string): Effect.Effect<BatchFile> =>
  Effect.gen(function* () {
    const path = join(Bun.env.TMPDIR ?? "/tmp", `spectre-ripwire-batch-${crypto.randomUUID()}.txt`);
    const wrote = yield* Effect.result(
      Effect.tryPromise({ try: () => Bun.write(path, payload), catch: (cause) => cause }),
    );
    return wrote._tag === "Success" ? { kind: "file", path } : { kind: "write-failed" };
  });

const removeBatchFile = (file: BatchFile): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (file.kind === "write-failed") return;
    yield* Effect.result(
      Effect.tryPromise({ try: () => rm(file.path, { force: true }), catch: (cause) => cause }),
    );
  });

const formatBatch = (selected: SelectedRoute, result: RunResult, ignored: string) => {
  let status = result.status;
  const notes: Array<string> = result.note === undefined || result.note === "" ? [] : [result.note];
  if (status === "answered" || status === "partial") {
    const outcome = parseBatch(result.answer);
    if (outcome === undefined) {
      status = "partial";
      notes.push(
        "ripwire returned a batch answer this tool could not parse, so the sub-answers are untrusted.",
      );
    } else {
      if (outcome.hasMore || !outcome.complete) {
        status = "partial";
        notes.push(
          `ripwire returned ${outcome.shown} of ${outcome.total} sub-answers (has_more=${outcome.hasMore ? 1 : 0}); narrow the sub-queries.`,
        );
      }
      if (outcome.failed.length > 0 && outcome.answered === 0) {
        status = "refused";
        notes.push(`All ${outcome.total} queries failed.`);
      } else if (outcome.failed.length > 0) {
        notes.push(`${outcome.failed.length} of ${outcome.total} queries failed.`);
      }
    }
  }
  const note = notes.length === 0 ? undefined : notes.join(" ");
  const output = {
    tool: "spectre_search" as const,
    verb: selected.verb,
    status,
    command: result.command,
    answer: result.answer,
    reason: selected.reason,
    ...withIgnored(note, ignored),
  };
  return { output, content: contentOf(output) };
};

const runSearch = (ctx: Plugin.Context) =>
  Effect.fn("spectre.search.run")(function* (input: SearchInputValue, context: Tool.Context) {
    const root = yield* rootOf(ctx, context.sessionID);
    // A missing path is the whole tree, not an escape: scope returns
    // `undefined` for both, so branch before calling it.
    const scoped = input.path === undefined ? root : scope(root, input.path);
    if (scoped === undefined) {
      return refusedOutput(
        "outside-root",
        `${input.path} is outside ${root}, so no code index was read.`,
      );
    }

    yield* ctx.permission.assert({
      sessionID: context.sessionID,
      agent: context.agent,
      action: "read",
      resources: [scoped],
      source: { type: "tool", messageID: context.messageID, id: context.id },
    });

    const health = yield* probeWith(ctx);
    if (health.kind !== "ready") return absentOutput(health);

    if (input.budget !== undefined && (!Number.isInteger(input.budget) || input.budget < 1)) {
      return refusedOutput("invalid-budget", "`budget` must be a positive integer.");
    }
    if (input.page !== undefined && (!Number.isInteger(input.page) || input.page < 1)) {
      return refusedOutput("invalid-page", "`page` must be a positive integer.");
    }

    const problem = argProblemOf(input);
    if (problem !== undefined) return refusedOutput("invalid-arg", problem);

    const selected = routeOf(input);
    if (selected === undefined && input.queries !== undefined) {
      const built = batchLines(input.queries);
      if (!built.ok) return refusedOutput("invalid-queries", batchMessage(built), "batch");
      const batchArgs = {
        ctx,
        binary: health.binary,
        sessionID: context.sessionID,
        root,
        scoped,
        ...(input.budget === undefined ? {} : { budget: input.budget }),
        ...(input.page === undefined ? {} : { page: input.page }),
        ...(input.fresh === undefined ? {} : { fresh: input.fresh }),
      };
      return yield* Effect.acquireUseRelease(
        batchFileOf(built.payload),
        (file) =>
          Effect.gen(function* () {
            if (file.kind === "write-failed") {
              return refusedOutput(
                "batch-file",
                "Could not write the batch lookup file under the temp directory, so nothing ran.",
                "batch",
              );
            }
            const batchSelected: SelectedRoute = {
              route: { kind: "batch", file: file.path },
              verb: "batch",
              reason: "queries",
            };
            const result = yield* runSearchRoute({ ...batchArgs, route: batchSelected.route });
            return formatBatch(batchSelected, result, ignoredOf(input));
          }),
        removeBatchFile,
      );
    }
    if (selected === undefined) {
      return refusedOutput(
        "empty-query",
        "Neither query, pattern, nor expand was given, so nothing was asked.",
      );
    }

    const result = yield* runSearchRoute({
      ctx,
      binary: health.binary,
      sessionID: context.sessionID,
      root,
      scoped,
      route: selected.route,
      ...(input.budget === undefined ? {} : { budget: input.budget }),
      ...(input.page === undefined ? {} : { page: input.page }),
      ...(input.fresh === undefined ? {} : { fresh: input.fresh }),
    });
    const wasRerouted = reroutedOf(ctx).delete(context.id);
    return formatSearchResult(selected, result, ignoredOf(input), wasRerouted);
  });

interface SearchInterface {
  readonly search: (
    input: SearchInputValue,
    context: Tool.Context,
  ) => Effect.Effect<SearchResult, Tool.Error, Process>;
  readonly probe: () => Effect.Effect<Health, never, Process>;
}

export class Search extends Context.Service<Search, SearchInterface>()("spectre/Search") {}

const layerFor = (ctx: Plugin.Context) =>
  Layer.succeed(Search)({
    search: (input, context) => runSearch(ctx)(input, context),
    probe: () => probeWith(ctx),
  });

export const appLayer = (ctx: Plugin.Context) => Layer.mergeAll(layerFor(ctx), Process.layer);

export const provideSearch = <A, E>(
  ctx: Plugin.Context,
  context: Context.Context<Search | Process> | undefined,
  program: Effect.Effect<A, E, Search | Process>,
): Effect.Effect<A, E, never> => provideWith(appLayer(ctx), context, program);
