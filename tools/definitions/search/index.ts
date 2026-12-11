import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema, type Scope } from "effect";
import { Process } from "#tools/process";
import { scopedFinalizer } from "#tools/scoped";
import { attachCatalogue, attachGuard } from "./apply";
import { CONTRACT, INSTALL } from "./contract";
import { legendSeenFile, recordLegendSeen } from "./legend";
import { attachMeasure } from "./measure";
import { argv, type Health, type Route } from "./policy";
import { probe } from "./probe";
import { rootOf } from "./root";
import { type RunResult, run, scope } from "./run";
import { reroutedOf } from "./state";

export { ripwire } from "./ripwire";

export const SearchInput = Schema.Struct({
  query: Schema.optional(Schema.String).annotate({
    description: "A code question in words, answered with the enclosing symbol.",
  }),
  pattern: Schema.optional(Schema.String).annotate({
    description:
      "A symbol, literal, or regex already in hand. `ripgrep`'s own field name, kept so a rerouted call decodes.",
  }),
  expand: Schema.optional(Schema.String).annotate({
    description:
      "Symbol selector (such as path:name or path::scope::name) to fetch a symbol body via ripwire --expand. A long body comes as its first window; the answer's `next=` serves the rest and `full_next=` the whole body.",
  }),
  kind: Schema.optional(Schema.Literals(["task", "literal", "regex"])).annotate({
    description: "How to read `pattern`. `query` is always a task. Omit for a literal.",
  }),
  path: Schema.optional(Schema.String).annotate({
    description: "Scope the search to this path, relative to the project directory or absolute.",
  }),
  budget: Schema.optional(Schema.Number).annotate({
    description:
      "Optional token budget for a task answer. Omit for ripwire's answer-first page 1, capped at 7,000 B for a lookup or 10,000 B for an exploratory question, with inline key bodies and <act read=.../>.",
  }),
  page: Schema.optional(Schema.Number).annotate({
    description:
      "1-based page number to continue a paged task answer (maps to --page-bytes=12000:<page>).",
  }),
  fresh: Schema.optional(Schema.Boolean).annotate({
    description: "Re-read the index instead of using the cache.",
  }),
  include: Schema.optional(Schema.String).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored: the code index does not filter by it.",
  }),
  literal: Schema.optional(Schema.Boolean).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored here: a direct call already chose the instrument.",
  }),
  caseSensitive: Schema.optional(Schema.Boolean).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored: the code index decides case handling.",
  }),
  limit: Schema.optional(Schema.Number).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored: the answer carries what the index ranked.",
  }),
});

export const SearchOutput = Schema.Struct({
  tool: Schema.Literals(["spectre_search"]),
  verb: Schema.Literals(["for", "grep", "regex", "expand"]).annotate({
    description:
      "Which ripwire verb spectre_search invoked: `for` a task (ripwire may route it to `defs`, `callers` or `grep`), `grep` a literal, `regex` a pattern, `expand` a symbol body.",
  }),
  status: Schema.Literals(["answered", "empty", "partial", "absent", "refused"]),
  command: Schema.String.annotate({
    description: "The argv that ran, joined. Empty when nothing ran.",
  }),
  answer: Schema.String.annotate({
    description:
      "What the index said, prefixed with the sentinel when a rerouted `ripgrep` call was answered.",
  }),
  rerouted: Schema.optional(Schema.Boolean).annotate({
    description: "True when this answer settled a `ripgrep` call the guard renamed.",
  }),
  reason: Schema.String,
  note: Schema.optional(Schema.String),
});

type SearchInputValue = typeof SearchInput.Type;

interface SelectedRoute {
  readonly route: Route;
  readonly verb: "for" | "grep" | "regex" | "expand";
  readonly reason: string;
}

const HEADER_AT = 8_192;

const routeOf = (input: SearchInputValue): SelectedRoute | undefined => {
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

const refusedOutput = (reason: string, note: string) => {
  const output = {
    tool: "spectre_search" as const,
    verb: "grep" as const,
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
      ? `${health.binary} is version ${health.version}, older than 0.7.1. Run ripwire --doctor.`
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

const recordIfAnswered = async (
  ctx: Plugin.Context,
  binary: string,
  sessionID: string,
  result: RunResult,
): Promise<void> => {
  if (result.status !== "answered" && result.status !== "partial") return;
  await recordLegendSeen(ctx, binary, sessionID, result.answer);
};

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

const runSearchRoute = async (params: {
  readonly ctx: Plugin.Context;
  readonly binary: string;
  readonly sessionID: string;
  readonly root: string;
  readonly scoped: string;
  readonly route: Route;
  readonly budget?: number;
  readonly page?: number;
  readonly fresh?: boolean;
}): Promise<RunResult> => {
  const options = params.fresh === undefined ? {} : { fresh: params.fresh };
  const initialSeen = legendSeenFile(params.ctx, params.sessionID);
  const initial = await run(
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
  await recordIfAnswered(params.ctx, params.binary, params.sessionID, initial);
  if (params.route.kind !== "task" || (params.page ?? 1) > 1) return initial;
  const coverage = thinCoverage(initial);
  if (coverage === undefined) return initial;
  const widened = await run(
    params.root,
    widenArgs(params.ctx, params.scoped, params.route.task, params.sessionID),
    options,
  );
  await recordIfAnswered(params.ctx, params.binary, params.sessionID, widened);
  return mergeWidened(initial, widened, coverage);
};

const formatSearchResult = (
  ctx: Plugin.Context,
  selected: SelectedRoute,
  result: RunResult,
  ignored: string,
  callID: Tool.CallID,
) => {
  const wasRerouted = reroutedOf(ctx).delete(callID);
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

/**
 * The direct code-search tool. `expand` fetches a symbol body; `query` runs as
 * a task and widens a thin `<50%` coverage answer automatically only when
 * ripwire answered with a ranked page. A routed, tiny or `stop=` answer is
 * already settled and is not widened. `pattern` with `kind: "task"` runs as a
 * task, with `kind: "regex"` as a regex, and with no `kind` as a literal.
 * `scope` refuses a path outside the
 * root before the spawn, and a non-ready probe is `absent` without spawning.
 */
export const search = (
  ctx: Plugin.Context,
): Tool.Info<typeof SearchInput, typeof SearchOutput> => ({
  name: "search",
  description: CONTRACT.search,
  input: SearchInput,
  output: SearchOutput,
  options: { namespace: "spectre", codemode: false, permission: "read" },
  execute: (input, context) =>
    Effect.gen(function* () {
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

      const health = yield* probe(ctx).pipe(Effect.provide(Process.layer));
      if (health.kind !== "ready") return absentOutput(health);

      if (input.budget !== undefined && (!Number.isInteger(input.budget) || input.budget < 1)) {
        return refusedOutput("invalid-budget", "`budget` must be a positive integer.");
      }
      if (input.page !== undefined && (!Number.isInteger(input.page) || input.page < 1)) {
        return refusedOutput("invalid-page", "`page` must be a positive integer.");
      }

      const selected = routeOf(input);
      if (selected === undefined) {
        return refusedOutput(
          "empty-query",
          "Neither query, pattern, nor expand was given, so nothing was asked.",
        );
      }

      const result = yield* Effect.promise(() =>
        runSearchRoute({
          ctx,
          binary: health.binary,
          sessionID: context.sessionID,
          root,
          scoped,
          route: selected.route,
          ...(input.budget === undefined ? {} : { budget: input.budget }),
          ...(input.page === undefined ? {} : { page: input.page }),
          ...(input.fresh === undefined ? {} : { fresh: input.fresh }),
        }),
      );
      return formatSearchResult(ctx, selected, result, ignoredOf(input), context.id);
    }),
});

export const attachSearch = (ctx: Plugin.Context): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    yield* scopedFinalizer(ctx);
    yield* attachCatalogue(ctx);
    yield* attachGuard(ctx);
    yield* attachMeasure(ctx);
  });
