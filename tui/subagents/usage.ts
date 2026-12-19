import type { ModelRef, SessionInfo, SessionMessageInfo, TokenUsageInfo } from "@opencode/client";
import { profileAttachmentsOf } from "../../tools/definitions/routing/index.ts";
import {
  activeMessages,
  formatTokens,
  type TokenTotals,
  totalTokens,
  trimPrefix,
} from "../render.ts";

export type { TokenTotals };
export { formatTokens, totalTokens };

/**
 * Session usage grouped by attached routing profile, main agent, and
 * whatever else spent tokens, derived from the host data domain and each
 * child session's attached profile metadata.
 *
 * The host records what this report needs at three levels: `Session.Info`
 * carries the session's own token and cost totals, each assistant message
 * carries the agent, model ref, token usage, and cost of its own model call,
 * and a transcript marks every execution boundary with an `idle` message
 * (`Session.Message.Idle` at v2.5.1, with the outcome of that execution).
 *
 * A run is therefore the span from one admitted prompt or wake message to
 * the next `idle`: the `subagent` tool prompts a child once per invocation,
 * and a follow-up that arrives while the child is busy steers the execution
 * in progress, so it carries no `idle` of its own and stays inside the run
 * it joined. A synthetic, shell, or compaction message that arrives while no
 * run is open names the opener of the next run when the host wakes a session
 * without a user prompt.
 *
 * The rows partition the session: the main agent's own runs are rows, the
 * children's runs are matched to the attachment in the child session's
 * metadata whose agent and ref the run spent, a run with no matching
 * attachment lands in a forbidden row named after its agent as an invariant
 * error, and compaction spend lands in its own row — completed and failed
 * compactions both, since the host bills the failed ones too. Every assistant
 * message and every billed compaction lands in exactly one row, so the tokens
 * column sums to the footer total. Child rows are keyed by profile and agent.
 */

export type RunOpener = "user" | "synthetic" | "shell" | "compaction" | "none";

export type SubagentRun = {
  readonly index: number;
  /** The recorded message that opened the run, or `none` when only assistant messages precede it. */
  readonly opener: RunOpener;
  /** Short label for what started the run. */
  readonly prompt: string;
  /** The opening prompt or wake text; the label is its clipped form. */
  readonly promptText: string;
  /** The agent that produced the run's last model call. */
  readonly agent: string;
  readonly models: ReadonlyArray<string>;
  readonly tokens: TokenTotals;
  readonly cost: number;
  readonly started?: number;
  readonly ended?: number;
  readonly outcome?: "succeeded" | "failed" | "interrupted";
  readonly running: boolean;
};

export type ProfileRun = {
  /** The child session's description, or `main` for the root's own runs. */
  readonly child: string;
  readonly run: SubagentRun;
};

export type UsageRowKind = "profile" | "main" | "compaction";

export type ProfileUsage = {
  readonly kind: UsageRowKind;
  /** The profile's name. Profile rows only; forbidden rows carry none. */
  readonly name: string | undefined;
  readonly agent: string;
  readonly ref: string | undefined;
  /** Profile rows only: a child run with no matching attached profile. */
  readonly forbidden: boolean;
  /** True when this row tracks a profile's crosscheck model. */
  readonly crosscheck: boolean;
  readonly tokens: TokenTotals;
  readonly cost: number;
  readonly runs: ReadonlyArray<ProfileRun>;
  /** Distinct sessions that landed in this row. */
  readonly children: number;
  readonly running: boolean;
};

export type SessionUsage = {
  /** Sorted by tokens descending, then label. */
  readonly rows: ReadonlyArray<ProfileUsage>;
  /** The sum of the rows: the tokens column adds up to this by construction. */
  readonly totals: {
    readonly runs: number;
    readonly tokens: TokenTotals;
    readonly cost: number;
  };
};

const PREAMBLE = "You are a subagent spawned by another session.";

const NO_PROMPT_TEXT = "(prompt had no text)";
const NO_OPENER_LABEL = "(no opener in transcript)";
const NO_OPENER_TEXT =
  "No user, synthetic, shell, or compaction message precedes this run in the transcript.";
const NO_SUMMARY = "(no summary)";

const zero = (): TokenTotals => ({
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
});

const addTokens = (into: TokenTotals, from: TokenUsageInfo): TokenTotals => ({
  input: into.input + from.input,
  output: into.output + from.output,
  reasoning: into.reasoning + from.reasoning,
  cacheRead: into.cacheRead + from.cache.read,
  cacheWrite: into.cacheWrite + from.cache.write,
});

const addTotals = (into: TokenTotals, from: TokenTotals): TokenTotals => ({
  input: into.input + from.input,
  output: into.output + from.output,
  reasoning: into.reasoning + from.reasoning,
  cacheRead: into.cacheRead + from.cacheRead,
  cacheWrite: into.cacheWrite + from.cacheWrite,
});

export { tokenBar } from "../blade-layout.ts";

/** The host's turn-token `new`: the total minus the cache read, so a cache write counts as new. */
export const newTokens = (tokens: TokenTotals): number => totalTokens(tokens) - tokens.cacheRead;

export const cachedTokens = (tokens: TokenTotals): number => tokens.cacheRead;

export const modelRef = (ref: ModelRef): string =>
  `${ref.providerID}/${ref.id}${ref.variant === undefined ? "" : `#${ref.variant}`}`;

/** The prompt message's whole body, with the subagent preamble stripped.
 * The run's row label is its first line clipped; the expanded section
 * under a clicked row reads the whole text. */
const runBody = (text: string): string => {
  const body = trimPrefix(text, PREAMBLE);
  return body === text ? text : body.trimStart();
};

const runLabel = (body: string): string =>
  (body.trimStart().split("\n")[0] ?? "").trim().slice(0, 60);

const cleanLine = (value: string): string => value.replace(/\s+/g, " ").trim();

const firstLine = (value: string): string =>
  (value.split("\n").find((line) => line.trim() !== "") ?? "").trim();

type WakeOpener = {
  readonly kind: Exclude<RunOpener, "user" | "none">;
  readonly label: string;
  readonly body: string;
};

type RunBuilder = {
  /** The prompt or wake text; the run's label is its clipped first line unless `label` overrides it. */
  body: string;
  opener: RunOpener;
  label?: string;
  agent: string;
  models: string[];
  tokens: TokenTotals;
  cost: number;
  started?: number;
  ended?: number;
  outcome?: "succeeded" | "failed" | "interrupted";
};

const wakeOpener = (message: SessionMessageInfo): WakeOpener | undefined => {
  switch (message.type) {
    case "synthetic": {
      const source = message.metadata?.source === "subagent" ? "subagent report" : "synthetic";
      const detail = message.description?.trim() || firstLine(message.text);
      const label = detail === "" ? `↯ ${source}` : `↯ ${source} · ${cleanLine(detail)}`;
      return {
        kind: "synthetic",
        label: runLabel(label),
        body: message.text.trim() === "" ? label : message.text,
      };
    }
    case "shell": {
      const body = message.command.trim() === "" ? "$" : `$ ${message.command}`;
      return { kind: "shell", label: runLabel(`$ ${cleanLine(message.command)}`), body };
    }
    case "compaction": {
      const summary =
        "summary" in message && typeof message.summary === "string" ? message.summary.trim() : "";
      return {
        kind: "compaction",
        label: "↯ compaction",
        body: summary === "" ? NO_SUMMARY : summary,
      };
    }
    default:
      return undefined;
  }
};

const appendAssistant = (
  run: RunBuilder,
  message: Extract<SessionMessageInfo, { readonly type: "assistant" }>,
): void => {
  run.agent = message.agent;
  run.models.push(modelRef(message.model));
  if (message.tokens !== undefined) run.tokens = addTokens(run.tokens, message.tokens);
  run.cost += message.cost ?? 0;
  if (message.time.completed !== undefined) run.ended = message.time.completed;
};

const toRun = (
  run: RunBuilder,
  index: number,
  running: boolean,
  fallbackAgent: string,
): SubagentRun => {
  const emptyUser = run.opener === "user" && run.body.trim() === "";
  const noOpener = run.opener === "none";
  const label = run.label ?? runLabel(run.body);
  return {
    index,
    opener: run.opener,
    prompt: emptyUser ? NO_PROMPT_TEXT : noOpener ? NO_OPENER_LABEL : label,
    promptText: emptyUser ? NO_PROMPT_TEXT : noOpener ? NO_OPENER_TEXT : run.body,
    agent: run.agent === "" ? fallbackAgent : run.agent,
    models: [...new Set(run.models)],
    tokens: run.tokens,
    cost: run.cost,
    started: run.started,
    ended: run.ended,
    outcome: run.outcome,
    running: running && run.outcome === undefined,
  };
};

const runsOf = (
  messages: ReadonlyArray<SessionMessageInfo>,
  running: boolean,
  /** The agent for a run that produced no model call, so an empty run still
   * lands under the right section instead of inheriting another's name. */
  fallbackAgent: string,
): ReadonlyArray<SubagentRun> => {
  const runs: RunBuilder[] = [];
  let current: RunBuilder | undefined;
  let pendingWake: WakeOpener | undefined;

  const open = (opener: RunOpener, body: string, started?: number, label?: string): RunBuilder => {
    const run: RunBuilder = {
      body,
      opener,
      label,
      agent: "",
      models: [],
      tokens: zero(),
      cost: 0,
      started,
    };
    runs.push(run);
    current = run;
    return run;
  };

  for (const message of messages) {
    if (message.type === "user") {
      if (current === undefined) {
        pendingWake = undefined;
        open("user", runBody(message.text), message.time.created);
      }
      continue;
    }
    if (message.type === "synthetic" || message.type === "shell" || message.type === "compaction") {
      if (current === undefined) pendingWake = wakeOpener(message) ?? pendingWake;
      continue;
    }
    if (message.type === "assistant") {
      // An assistant message before any admitted prompt still counts, and so
      // does one that arrives after the previous run closed without a new
      // prompt: the tokens were spent, and a run that owns them is the
      // honest row. A closed run never absorbs new spend. The last wake
      // message since the close names the opener when one exists.
      let run = current;
      if (run === undefined) {
        const wake = pendingWake;
        pendingWake = undefined;
        run =
          wake === undefined
            ? open("none", "", message.time.created)
            : open(wake.kind, wake.body, message.time.created, wake.label);
      }
      appendAssistant(run, message);
      continue;
    }
    if (message.type === "idle" && current !== undefined) {
      current.outcome = message.outcome;
      current.ended = message.time.created;
      current = undefined;
    }
  }

  return runs.map((run, index, all) =>
    toRun(run, index, running && index === all.length - 1, fallbackAgent),
  );
};

type CompactionSpend = { tokens: TokenTotals; cost: number };

const compactionSpend = (
  messages: ReadonlyArray<SessionMessageInfo>,
): { tokens: TokenTotals; cost: number } => {
  let tokens = zero();
  let cost = 0;
  for (const message of messages) {
    // The host bills failed compactions too, so the running form is the only
    // one without usage: completed and failed both carry the request's own
    // spend, and dropping it would break the row partition.
    if (message.type !== "compaction" || message.status === "running") continue;
    if (message.tokens !== undefined) tokens = addTokens(tokens, message.tokens);
    cost += message.cost ?? 0;
  }
  return { tokens, cost };
};

type RowBuilder = {
  kind: UsageRowKind;
  name: string | undefined;
  agent: string;
  ref: string | undefined;
  forbidden: boolean;
  crosscheck: boolean;
  tokens: TokenTotals;
  cost: number;
  runs: ProfileRun[];
  children: Set<string>;
};

/** One stable key per row, so the report folds each run into the row that
 * already owns its routing signature. Child rows key by profile and agent;
 * the forbidden key carries its own prefix and never shares a row with a
 * configured profile that has the same agent name. */
export const rowKey = (row: {
  readonly kind: UsageRowKind;
  readonly name: string | undefined;
  readonly agent: string;
  readonly ref: string | undefined;
  readonly crosscheck?: boolean;
}): string => {
  switch (row.kind) {
    case "profile":
      return row.name === undefined
        ? `profile:forbidden:${row.agent}`
        : `profile:routed:${row.crosscheck ? "crosscheck" : "primary"}:${row.name}:${row.agent}`;
    case "main":
      return `main:${row.agent}:${row.ref}`;
    case "compaction":
      return "compaction";
  }
};

export const sessionUsage = (input: {
  readonly rootID: string;
  readonly family: (sessionID: string) => ReadonlyArray<string>;
  readonly get: (sessionID: string) => SessionInfo | undefined;
  readonly status: (sessionID: string) => "idle" | "running";
  readonly messages: (sessionID: string) => ReadonlyArray<SessionMessageInfo>;
}): SessionUsage => {
  const cut = (sessionID: string): ReadonlyArray<SessionMessageInfo> =>
    activeMessages(input.messages(sessionID), input.get(sessionID)?.revert?.messageID);

  const rows = new Map<string, RowBuilder>();
  let compaction: CompactionSpend = { tokens: zero(), cost: 0 };

  const rowOf = (
    kind: UsageRowKind,
    agent: string,
    ref: string | undefined,
    name: string | undefined,
    crosscheck = false,
  ): RowBuilder => {
    const key = rowKey({ kind, name, agent, ref, crosscheck });
    const held = rows.get(key);
    if (held !== undefined) return held;
    const fresh: RowBuilder = {
      kind,
      name,
      agent,
      ref,
      forbidden: kind === "profile" && name === undefined,
      crosscheck,
      tokens: zero(),
      cost: 0,
      runs: [],
      children: new Set(),
    };
    rows.set(key, fresh);
    return fresh;
  };

  // Profile rows exist only where runs landed: a profile with no usage has
  // no row in the statistics.

  // The main agent's own spend: rows per (agent, model ref) the root answered
  // with, so an agent or model switch splits the row.
  const rootMessages = cut(input.rootID);
  const rootRuns = runsOf(
    rootMessages,
    input.status(input.rootID) === "running",
    input.get(input.rootID)?.agent ?? "main",
  );
  for (const message of rootMessages) {
    if (message.type !== "assistant") continue;
    const row = rowOf("main", message.agent, modelRef(message.model), undefined);
    if (message.tokens !== undefined) row.tokens = addTokens(row.tokens, message.tokens);
    row.cost += message.cost ?? 0;
    row.children.add(input.rootID);
  }
  for (const run of rootRuns) {
    const row = rows.get(
      rowKey({ kind: "main", name: undefined, agent: run.agent, ref: run.models.at(-1) }),
    );
    if (row !== undefined) row.runs.push({ child: "main", run });
  }
  const rootSpend = compactionSpend(rootMessages);
  compaction = {
    tokens: addTotals(compaction.tokens, rootSpend.tokens),
    cost: compaction.cost + rootSpend.cost,
  };

  // The children: runs matched to the attached profile in the child session's
  // metadata, or landing in a forbidden row when no attachment matches.
  for (const id of input.family(input.rootID)) {
    const info = input.get(id);
    if (info === undefined) continue;
    if (id === input.rootID || info.parentID === undefined) continue;
    const messages = cut(id);
    const runs = runsOf(messages, input.status(id) === "running", info.agent ?? "subagent");
    const attachments = profileAttachmentsOf(info.metadata);
    const spend = compactionSpend(messages);
    compaction = {
      tokens: addTotals(compaction.tokens, spend.tokens),
      cost: compaction.cost + spend.cost,
    };
    for (const run of runs) {
      // The run's own agent, not the session's current one: a resumed child
      // can switch agents, and `SessionInfo.agent` then mislabels every
      // historical run under the new agent.
      const matched = attachments.find(
        (one) => one.agent === run.agent && run.models.includes(one.ref),
      );
      const row =
        matched === undefined
          ? rowOf("profile", run.agent, undefined, undefined, false)
          : rowOf("profile", run.agent, matched.ref, matched.profile, matched.crosscheck);
      row.tokens = addTotals(row.tokens, run.tokens);
      row.cost += run.cost;
      row.runs.push({ child: info.title ?? info.id, run });
      row.children.add(id);
    }
  }

  // Compaction spend belongs to the session without belonging to any agent,
  // so it owns a row: the column still sums.
  if (totalTokens(compaction.tokens) > 0 || compaction.cost > 0) {
    const row = rowOf("compaction", "", undefined, undefined);
    row.tokens = addTotals(row.tokens, compaction.tokens);
    row.cost += compaction.cost;
  }

  const built = [...rows.values()].map((row) => ({
    kind: row.kind,
    name: row.name,
    agent: row.agent,
    ref: row.ref,
    forbidden: row.forbidden,
    crosscheck: row.crosscheck,
    tokens: row.tokens,
    cost: row.cost,
    runs: row.runs,
    children: row.children.size,
    running: row.runs.some((one) => one.run.running),
  }));

  built.sort(
    (a, b) =>
      totalTokens(b.tokens) - totalTokens(a.tokens) ||
      a.kind.localeCompare(b.kind) ||
      profileLegend(a).localeCompare(profileLegend(b)),
  );

  const totals = built.reduce(
    (into, row) => ({
      runs: into.runs + row.runs.length,
      tokens: addTotals(into.tokens, row.tokens),
      cost: into.cost + row.cost,
    }),
    { runs: 0, tokens: zero(), cost: 0 },
  );

  return { rows: built, totals };
};

export const formatCost = (usd: number): string => {
  if (usd <= 0) return "$0.00";
  return `$${usd.toFixed(2)}`;
};

/** The row label: `main · agent`, a glyph-prefixed `profile · agent`, or the
 * forbidden `⚠ no profile · agent` invariant error. */
const profileMark = (row: ProfileUsage): string => (row.crosscheck ? "⇄" : "→");

export const profileLabel = (row: ProfileUsage): string => {
  switch (row.kind) {
    case "main":
      return `main · ${row.agent}`;
    case "compaction":
      return "compaction";
    case "profile":
      if (row.forbidden || row.name === undefined) return `⚠ no profile · ${row.agent}`;
      return `${profileMark(row)} ${row.name} · ${row.agent}`;
  }
};

export const PROFILE_GLYPHS: Readonly<Record<string, string | undefined>> = {
  mechanical: "⚙",
  search: "⌕",
  worker: "⚒",
  judgment: "⚖",
  thinking: "∴",
  deep: "◈",
  refactor: "♻",
};

const glyphOf = (name: string): string | undefined =>
  Object.hasOwn(PROFILE_GLYPHS, name) ? PROFILE_GLYPHS[name] : undefined;

export const CUSTOM_PROFILE_GLYPH = "◇";

/** The compact row label shared by the sidebar block and the expanded panel. */
export const profileRowLabel = (row: ProfileUsage): string => {
  if (row.kind !== "profile" || row.forbidden || row.name === undefined) return profileLabel(row);
  return `${profileMark(row)} ${glyphOf(row.name) ?? CUSTOM_PROFILE_GLYPH} ${row.agent}`;
};

/** The expanded band legend: a profile carries its glyph beside its full name. */
export const profileLegend = (row: ProfileUsage): string => {
  if (row.kind !== "profile" || row.forbidden || row.name === undefined) return profileLabel(row);
  const glyph = glyphOf(row.name) ?? CUSTOM_PROFILE_GLYPH;
  return `${profileMark(row)} ${glyph} ${row.name} · ${row.agent}`;
};
