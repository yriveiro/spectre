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
