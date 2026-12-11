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
A search for code is \`spectre_search\`, not \`ripgrep\`. It answers a question or a
literal with the enclosing symbol, and it ranks what to read first. \`ripgrep\` is
for plain text: logs, docs prose, fixture data, lock files. A code-shaped
\`ripgrep\` call is answered by \`spectre_search\` once, and the answer says so.`,
  search: `Find code: the symbol, the definition, the call sites, or the rank of
what to read first. One call, and it answers with the enclosing symbol and its
call graph, which a line match cannot. \`status\` says what the answer is worth:
answered, empty, partial, absent, refused. Use \`ripgrep\` for plain text.`,
  ripgrep: `Search PLAIN TEXT — logs, docs prose, fixture data, lock files, and
any file the code index does not hold. It takes ripgrep's regular expression
syntax or literal text matching. For a symbol, a definition, a call site, or
"where is this implemented", call \`spectre_search\` first. Pass one existing file or directory in \`path\`; put multi-folder globs such as \`{test,scripts}/**\` in \`include\`.`,
  sentinel: `[spectre_search] this ripgrep was a code search, so spectre_search answered it.`,
  ripwire: `Run pre-landing ripwire quality-delta and affected-test checks, or audit session ripwire usage.
Default action=check runs ripwire --quality-delta (14 kinds, coupling included) and --affected over edited code files, returning gating regressions, new-symbol debt rows, the measured at SHA, and affected test paths to run before commit or PR. Pass action=report to list project sessions that skipped ripwire verbs.`,
};

/** The nudge the context part carries once the tree holds an unmeasured code edit. */
export const END_OF_WORK = `This session holds code edits and no measurement since the last one. Before the change lands, call \`tools.spectre.ripwire({ action: "check" })\` in \`execute\`, or run \`ripwire . --quality-delta\` and \`ripwire . --affected=\` with the paths you edited. The landing gate refuses the first commit, push or PR until both ran after the last mutation.`;

/** The install line the absent answer carries, quoted from the ripwire README. */
export const INSTALL = `RIPWIRE_REPO=redhat-et/ripwire bash -c "$(curl -fsSL https://raw.githubusercontent.com/redhat-et/ripwire/main/scripts/install.sh)"`;

/** The read gate's one refusal: name the instrument, then let the second call through. */
export const readRefusal = (path: string): string =>
  `\`${path}\` is a code file, and this session has not searched the code index yet. Ask \`spectre_search\` first: a \`query\` for a question, a \`pattern\` for a symbol. Re-issue the read if the symbol's body is still what you need. The gate refuses once, then it is advisory by design, because a blocked model must be able to read.`;

/** The landing gate's one refusal: the two commands it watched for, and the paths it watched. */
export const landRefusal = (paths: ReadonlyArray<string>): string => {
  const affected = paths.length === 0 ? "." : [...paths].sort().join(",");
  return `This change cannot land yet: the tree holds code edits and neither measurement ran against them. Call \`tools.spectre.ripwire({ action: "check" })\` in \`execute\`, or run \`ripwire . --quality-delta\` and \`ripwire . --affected=${affected}\`, then re-issue the command. The gate checks that both commands ran after the last mutation. It refuses once, then it is advisory by design, because a blocked model must be able to land.`;
};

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
  rerouted: Schema.optionalKey(Schema.Boolean).annotate({
    description: "True when this answer settled a `ripgrep` call the guard renamed.",
  }),
  reason: Schema.String,
  note: Schema.optionalKey(Schema.String),
});

export type SearchInputValue = typeof SearchInput.Type;
