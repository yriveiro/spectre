export type Ci = "clean" | "pending" | "failing" | "github-rejected";

export type Mergeability = "MERGEABLE" | "CONFLICTING" | "UNKNOWN";

export type QueueStateName = "QUEUED" | "AWAITING_CHECKS" | "MERGEABLE" | "UNMERGEABLE" | "LOCKED";

export type StackPlacement = {
  readonly number: number;
  readonly position: number;
  readonly size: number;
  readonly base: string;
};

export type QueuePlacement =
  | { readonly kind: "not-queued"; readonly queueEnabled: boolean }
  | {
      readonly kind: "queued";
      readonly state: QueueStateName;
      readonly position: number;
      readonly enqueuedAt: string;
      readonly estimatedTimeToMerge?: number;
    }
  | { readonly kind: "unknown"; readonly why: string }
  | { readonly kind: "unavailable"; readonly why: string }
  | { readonly kind: "unreadable"; readonly why: string };

export type Snapshot = {
  readonly number: number;
  readonly kind: "open" | "merged" | "closed";
  readonly mergeable: Mergeability;
  readonly mergeStateStatus: string;
  readonly isDraft: boolean;
  readonly reviewDecision: string;
  readonly ci: Ci;
  readonly threads: number;
  readonly unknown?: string;
  readonly mergedAt: string | null;
  readonly base?: string;
  readonly head?: string;
  readonly headSha?: string;
  readonly stack?: StackPlacement;
  readonly queue?: QueuePlacement;
  readonly autoMerge?: boolean;
};

export type BlockerKind =
  | "merge-conflicts"
  | "review-threads"
  | "failing-checks"
  | "merge-gate"
  | "unreadable";

export type GateReason = "closed-without-merge" | "draft-pr" | "changes-requested";

export type Blocker = {
  readonly kind: BlockerKind;
  readonly pr: number;
  readonly detail: string;
};

export type PrDecision =
  | { readonly kind: "blocker"; readonly blocker: Blocker }
  | { readonly kind: "waiting"; readonly pr: number }
  | { readonly kind: "ready"; readonly pr: number }
  | { readonly kind: "merged"; readonly pr: number; readonly mergedAt: string | null };

export type StackDecision =
  | PrDecision
  | { readonly kind: "clear"; readonly prs: ReadonlyArray<number> };

export type Landing = {
  readonly frontier: number | null;
  readonly ceiling: number | null;
  readonly queued: ReadonlyArray<number>;
};

const open = (row: Snapshot): boolean => row.kind === "open";

const conflict = (row: Snapshot): boolean =>
  open(row) &&
  (row.mergeable === "CONFLICTING" ||
    row.mergeStateStatus === "DIRTY" ||
    row.mergeStateStatus === "CONFLICTING");

const unknownMerge = (row: Snapshot): boolean => open(row) && row.mergeable === "UNKNOWN";

const queued = (row: Snapshot): boolean => open(row) && row.queue?.kind === "queued";

const waits = (row: Snapshot): boolean =>
  unknownMerge(row) ||
  (open(row) &&
    (row.ci === "pending" ||
      queued(row) ||
      row.queue?.kind === "unknown" ||
      row.autoMerge === true));

const threads = (row: Snapshot): boolean => open(row) && row.threads !== 0;

const BLOCKING_CI: ReadonlyArray<Ci> = ["failing", "github-rejected"];

const failing = (row: Snapshot): boolean => open(row) && BLOCKING_CI.includes(row.ci);

const gate = (row: Snapshot, allowDraft: boolean): GateReason | null => {
  if (row.kind === "merged") return null;
  if (row.kind === "closed") return "closed-without-merge";
  if (row.isDraft && !allowDraft) return "draft-pr";
  return row.reviewDecision === "CHANGES_REQUESTED" ? "changes-requested" : null;
};

const gateBlocks = (row: Snapshot, allowDraft: boolean): Blocker | null => {
  const reason = gate(row, allowDraft);
  if (reason === null) return null;
  if (reason === "draft-pr" && row.kind === "open" && row.ci === "pending") return null;
  return { kind: "merge-gate", pr: row.number, detail: reason };
};

const conflictBlocker = (row: Snapshot): Blocker | null =>
  conflict(row) ? { kind: "merge-conflicts", pr: row.number, detail: row.mergeStateStatus } : null;

const queueUnreadable = (row: Snapshot): Blocker | null =>
  open(row) && row.queue?.kind === "unreadable"
    ? { kind: "unreadable", pr: row.number, detail: `merge queue unreadable: ${row.queue.why}` }
    : null;

const unknownBlocker = (row: Snapshot): Blocker | null => {
  if (row.unknown !== undefined) {
    return { kind: "unreadable", pr: row.number, detail: row.unknown };
  }
  return queueUnreadable(row);
};

const threadBlocker = (row: Snapshot): Blocker | null => {
  if (row.unknown !== undefined || !threads(row)) return null;
  return {
    kind: "review-threads",
    pr: row.number,
    detail: row.threads < 0 ? "unreadable" : `${row.threads} unresolved`,
  };
};

const ciBlocker = (row: Snapshot): Blocker | null => {
  if (!failing(row)) return null;
  return {
    kind: "failing-checks",
    pr: row.number,
    detail: row.ci === "github-rejected" ? "ci failing and GitHub refuses the merge" : "ci failing",
  };
};

const queueUnmergeable = (row: Snapshot): Blocker | null =>
  queued(row) && row.queue?.kind === "queued" && row.queue.state === "UNMERGEABLE"
    ? { kind: "merge-gate", pr: row.number, detail: "merge-queue-unmergeable" }
    : null;

export const decide = (row: Snapshot, allowDraft: boolean): PrDecision => {
  const first =
    unknownBlocker(row) ??
    conflictBlocker(row) ??
    threadBlocker(row) ??
    ciBlocker(row) ??
    queueUnmergeable(row) ??
    gateBlocks(row, allowDraft);
  if (first !== null) return { kind: "blocker", blocker: first };
  if (waits(row)) return { kind: "waiting", pr: row.number };
  if (row.kind === "merged") return { kind: "merged", pr: row.number, mergedAt: row.mergedAt };
  return { kind: "ready", pr: row.number };
};

export const decideStack = (rows: ReadonlyArray<Snapshot>, allowDraft: boolean): StackDecision => {
  for (const ask of [unknownBlocker, conflictBlocker, threadBlocker, ciBlocker, queueUnmergeable])
    for (const row of rows) {
      const blocking = ask(row);
      if (blocking !== null) return { kind: "blocker", blocker: blocking };
    }

  for (const row of rows) {
    const gated = gateBlocks(row, allowDraft);
    if (gated !== null) return { kind: "blocker", blocker: gated };
  }
  const waiting = rows.find(waits);
  if (waiting !== undefined) return { kind: "waiting", pr: waiting.number };

  return { kind: "clear", prs: rows.map((row) => row.number) };
};

export const landingOf = (
  rows: ReadonlyArray<Snapshot>,
  order: ReadonlyArray<number>,
  allowDraft: boolean,
): Landing => {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  const queued = order.filter((number) => byNumber.get(number)?.queue?.kind === "queued");
  const found = landingFrontier(byNumber, order, allowDraft);
  if (found.frontier === null) return { frontier: null, ceiling: null, queued };
  if (queued.length > 0) return { frontier: found.frontier, ceiling: null, queued };
  return {
    frontier: found.frontier,
    ceiling: landingCeiling(byNumber, order, found.start, allowDraft),
    queued,
  };
};

const landingFrontier = (
  byNumber: ReadonlyMap<number, Snapshot>,
  order: ReadonlyArray<number>,
  allowDraft: boolean,
): { readonly frontier: number | null; readonly start: number } => {
  let frontier: number | null = null;
  let start = -1;
  for (let index = 0; index < order.length; index += 1) {
    const number = order[index];
    if (number === undefined) continue;
    const row = byNumber.get(number);
    if (row === undefined) {
      frontier = number;
      start = index;
      break;
    }
    if (decide(row, allowDraft).kind !== "merged") {
      frontier = number;
      start = index;
      break;
    }
  }
  return { frontier, start };
};

const landingCeiling = (
  byNumber: ReadonlyMap<number, Snapshot>,
  order: ReadonlyArray<number>,
  start: number,
  allowDraft: boolean,
): number | null => {
  let ceiling: number | null = null;
  for (let index = start; index < order.length; index += 1) {
    const number = order[index];
    if (number === undefined) break;
    const row = byNumber.get(number);
    if (row === undefined) break;
    const decision = decide(row, allowDraft);
    if (decision.kind === "merged") continue;
    if (decision.kind !== "ready") break;
    ceiling = number;
  }
  return ceiling;
};
