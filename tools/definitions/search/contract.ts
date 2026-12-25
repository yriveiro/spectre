import { Schema } from "effect";

export interface Contract {
  readonly rule: string;
  readonly search: string;
  readonly ripgrep: string;
  readonly sentinel: string;
  readonly ripwire: string;
}

export const CONTRACT: Contract = {
  rule: `# Code search
A search for code is \`spectre_search\`, not \`ripgrep\`, \`grep\`, \`sed\`, or any other non-ripwire search. It answers a question or a literal with the enclosing symbol, and it ranks what to read first.
Those are a last resort for code: use them only when ripwire is unavailable or \`spectre_search\` did not answer as expected.
\`ripgrep\` still owns plain text: logs, docs prose, fixture data, lock files.
A code-shaped \`ripgrep\` call is answered by \`spectre_search\` once, and the answer says so.`,
  search: `Find code: the symbol, the definition, the call sites, or the rank of
what to read first. One call, and it answers with the enclosing symbol and its
call graph, which a line match cannot. \`status\` says what the answer is worth:
answered, empty, partial, absent, refused. Use \`ripgrep\` for plain text.`,
  ripgrep: `Search PLAIN TEXT — logs, docs prose, fixture data, lock files, and
any file the code index does not hold. It takes ripgrep's regular expression
syntax or literal text matching. For a symbol, a definition, a call site, or
"where is this implemented", call \`spectre_search\` first. Pass one existing file or directory in \`path\`; put multi-folder globs such as \`{test,scripts}/**\` in \`include\`.`,
  sentinel: `[spectre_search] this ripgrep was a code search, so spectre_search answered it.`,
  ripwire: `Run pre-commit ripwire quality-delta, test-gate, pack, review and map checks, or audit session usage.
Default action=check runs ripwire --quality-delta (16 kinds) scoped to edited paths and --test-gate --json over them, returning the done verdict, gating regressions, new-symbol debt rows, measured SHA, tests to run, floors, caps, graph gauges and untested blast radius before commit or PR. Pass action=pack with task and partition (2 to 16) before a third worker spawn. Pass action=report to list project sessions that skipped ripwire verbs. action=review runs pr-context, merge-scout or plan-lanes; action=map runs report, mermaid, communities, zoom, owners or tree.`,
};

export const REVIEW_USAGE = `review needs verb "pr-context" with base, "merge-scout" with refs, or "plan-lanes" with lanes from 2 to 16 and task: tools.spectre.ripwire({ action: "review", verb: "pr-context", base: "HEAD~1" })`;

export const MAP_USAGE = `map needs verb "report", "mermaid", "communities", "zoom" with depth, "owners" with symbol, or "tree": tools.spectre.ripwire({ action: "map", verb: "mermaid" })`;

export const PACK_USAGE = `pack needs a non-blank task and an integer partition from 2 to 16: tools.spectre.ripwire({ action: "pack", task: "<task>", partition: 2 })`;

export const fanoutRefusal = (): string =>
  `This session spawned two worker agents without packing the task. Before spawning a third worker, call \`tools.spectre.ripwire({ action: "pack", task, partition })\` in \`execute\`. The gate refuses once, then passes.`;

export const END_OF_WORK = `This session holds code edits and no measurement since the last one. Before the change lands, call \`tools.spectre.ripwire({ action: "check" })\` in \`execute\`. The landing gate refuses the first commit, push or PR until the check ran after the last mutation and covered every edited path.`;

export const INSTALL = `RIPWIRE_REPO=redhat-et/ripwire bash -c "$(curl -fsSL https://raw.githubusercontent.com/redhat-et/ripwire/main/scripts/install.sh)"`;

/** The read gate's one refusal: name the instrument, then let the second call through. */
export const readRefusal = (path: string): string =>
  `\`${path}\` is a code file, and this session has not searched the code index yet. Ask \`spectre_search\` first: a \`query\` for a question, a \`pattern\` for a symbol. Re-issue the read if the symbol's body is still what you need. The gate refuses once, then it is advisory by design, because a blocked model must be able to read.`;

/** The landing gate's one refusal: the reach-grade check it needs, then advisory. */
export const landRefusal = (_paths: ReadonlyArray<string>): string =>
  `This change cannot land yet: the tree holds code edits and no fresh reach-grade check covers them. Call \`tools.spectre.ripwire({ action: "check" })\` in \`execute\` (pass \`range\` for a branch), then re-issue. The gate checks that the check's two exits ran after the last mutation and its scope covered every edited path. It refuses once, then it is advisory, because a blocked model must be able to land.`;

export const shellReadRefusal = (path: string, ready: boolean): string => {
  const alternatives = ready
    ? `\`read({ path: "${path}", offset, limit })\` or \`spectre_search\``
    : `\`read({ path: "${path}", offset, limit })\``;
  return `\`${path}\` is a large file; avoid dumping it whole through the shell. Use ${alternatives} to inspect only the lines or symbols you need. This gate refuses once per file, then lets the second call through.`;
};

export const SearchInput = Schema.Struct({
  query: Schema.optionalKey(Schema.String).annotate({
    description: "A code question in words, answered with the enclosing symbol.",
  }),
  pattern: Schema.optionalKey(Schema.String).annotate({
    description:
      "A symbol, literal, or regex already in hand. `ripgrep`'s own field name, kept so a rerouted call decodes.",
  }),
  expand: Schema.optionalKey(Schema.String).annotate({
    description:
      "Symbol selector (such as path:name or path::scope::name) to fetch a symbol body via ripwire --expand. A long body comes as its first window; the answer's `next=` serves the rest and `full_next=` the whole body.",
  }),
  impact: Schema.optionalKey(Schema.String).annotate({
    description:
      "Transitive blast radius of a symbol: what breaks if it changes, with `covered_d=` and `stop=`.",
  }),
  uses: Schema.optionalKey(Schema.String).annotate({
    description: "Every read, write, import and extend of a symbol, grouped by role.",
  }),
  around: Schema.optionalKey(Schema.String).annotate({
    description: "Ego graph around a symbol at the default depth and fanout.",
  }),
  at: Schema.optionalKey(Schema.String).annotate({
    description:
      "Enclosing definition at FILE:LINE: the innermost enclosing symbol, with enclosing spans from outermost to innermost.",
  }),
  queries: Schema.optionalKey(
    Schema.Array(Schema.Struct({ verb: Schema.String, arg: Schema.String })),
  ).annotate({
    description:
      "Up to 8 read-only `{ verb, arg }` lookups in one `--batch` call, each with its own `ok` or `err`. Lower precedence than the single-selector keys.",
  }),
  kind: Schema.optionalKey(Schema.Literals(["task", "literal", "regex"])).annotate({
    description: "How to read `pattern`. `query` is always a task. Omit for a literal.",
  }),
  path: Schema.optionalKey(Schema.String).annotate({
    description: "Scope the search to this path, relative to the project directory or absolute.",
  }),
  budget: Schema.optionalKey(Schema.Number).annotate({
    description:
      "Optional token budget for a task answer. Omit for ripwire's answer-first page 1, capped at 7,000 B for a lookup or 10,000 B for an exploratory question, with inline key bodies and <act read=.../>.",
  }),
  page: Schema.optionalKey(Schema.Number).annotate({
    description:
      "1-based page number to continue a paged task answer (maps to --page-bytes=12000:<page>).",
  }),
  fresh: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Re-read the index instead of using the cache.",
  }),
  include: Schema.optionalKey(Schema.String).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored: the code index does not filter by it.",
  }),
  literal: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored here: a direct call already chose the instrument.",
  }),
  caseSensitive: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored: the code index decides case handling.",
  }),
  limit: Schema.optionalKey(Schema.Number).annotate({
    description:
      "Declared so a rerouted `ripgrep` payload decodes. Ignored: the answer carries what the index ranked.",
  }),
});

export const SearchOutput = Schema.Struct({
  tool: Schema.Literals(["spectre_search"]),
  verb: Schema.Literals([
    "for",
    "grep",
    "regex",
    "expand",
    "impact",
    "uses",
    "around",
    "at",
    "batch",
  ]).annotate({
    description:
      "Which ripwire verb spectre_search invoked: `for` a task (ripwire may route it to `defs`, `callers` or `grep`), `grep` a literal, `regex` a pattern, `expand` a symbol body, `impact` a blast radius, `uses` every reference, `around` an ego graph, `at` enclosing definitions, `batch` several lookups in one call.",
  }),
  status: Schema.Literals(["answered", "empty", "partial", "absent", "refused"]),
  command: Schema.String.annotate({
    description: "The argv that ran, joined. Empty when nothing ran.",
  }),
  answer: Schema.String.annotate({
    description:
      "What the index said, prefixed with the sentinel when a rerouted `ripgrep` call was answered.",
  }),
  rerouted: Schema.optionalKey(Schema.Boolean).annotate({
    description: "True when this answer settled a `ripgrep` call the guard renamed.",
  }),
  reason: Schema.String,
  note: Schema.optionalKey(Schema.String),
});

export type SearchInputValue = typeof SearchInput.Type;
