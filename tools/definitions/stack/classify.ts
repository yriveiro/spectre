export type Ci = "clean" | "pending" | "failing" | "github-rejected";

export type Mergeability = "MERGEABLE" | "CONFLICTING" | "UNKNOWN";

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

const open = (row: Snapshot): boolean => row.kind === "open";

const conflict = (row: Snapshot): boolean =>
  open(row) &&
  (row.mergeable === "CONFLICTING" ||
    row.mergeStateStatus === "DIRTY" ||
    row.mergeStateStatus === "CONFLICTING");

const unknownMerge = (row: Snapshot): boolean => open(row) && row.mergeable === "UNKNOWN";

const waits = (row: Snapshot): boolean => unknownMerge(row) || (open(row) && row.ci === "pending");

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

const unknownBlocker = (row: Snapshot): Blocker | null =>
  row.unknown === undefined ? null : { kind: "unreadable", pr: row.number, detail: row.unknown };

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

export const decide = (row: Snapshot, allowDraft: boolean): PrDecision => {
  const first =
    unknownBlocker(row) ??
    conflictBlocker(row) ??
    threadBlocker(row) ??
    ciBlocker(row) ??
    gateBlocks(row, allowDraft);
  if (first !== null) return { kind: "blocker", blocker: first };
  if (waits(row)) return { kind: "waiting", pr: row.number };
  if (row.kind === "merged") return { kind: "merged", pr: row.number, mergedAt: row.mergedAt };
  return { kind: "ready", pr: row.number };
};

export const decideStack = (rows: ReadonlyArray<Snapshot>, allowDraft: boolean): StackDecision => {
  for (const ask of [unknownBlocker, conflictBlocker, threadBlocker, ciBlocker])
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
