import { join } from "node:path";
import { type Dependency, type ListedWorktree, type PullRequest, trunkOf } from "./read";

export type { Dependency };

export const BUCKETS = ["hold-wip", "hold-unpushed", "safe", "review"] as const;

export type Bucket = (typeof BUCKETS)[number];

export const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF = /^[A-Za-z0-9._/-]+$/;
export const NAME_MAX = 40;

/**
 * `origin/HEAD` first because a project's trunk is not reliably called `main`, and
 * `HEAD` last only as a fallback: the host's own default start point is the source
 * checkout's current branch, which is how a worktree gets cut off a feature.
 */
export const BASES = ["origin/HEAD", "origin/main", "main", "HEAD"] as const;

export const nameProblem = (name: string): string | undefined => {
  if (name === "") return "name is empty";
  if (name.length > NAME_MAX) return `name is longer than ${NAME_MAX} characters`;
  if (!NAME.test(name))
    return "name must be lowercase kebab-case: letters and digits, single hyphens between them";
  return undefined;
};

export const branchProblem = (branch: string): string | undefined => {
  if (branch === "") return "branch is empty";
  if (branch.length > 100) return "branch is longer than 100 characters";
  if (!REF.test(branch)) return "branch has a character git does not allow in a ref name";
  if (branch.startsWith("-")) return "branch may not start with a hyphen";
  if (branch.startsWith("/") || branch.endsWith("/"))
    return "branch may not start or end with a slash";
  if (branch.includes("//")) return "branch may not contain //";
  if (branch.includes("..")) return "branch may not contain ..";
  if (branch.endsWith(".lock")) return "branch may not end in .lock";
  return undefined;
};

export const startProblem = (name: string, branch: string): string | undefined =>
  nameProblem(name) ?? branchProblem(branch);

/**
 * Tracked edits, counted once, for both consumers. `audit` renders it into a row and
 * `session-return` renders it into a sentence, but what counts as a tracked edit is
 * decided here exactly once.
 */
export const LEDGER_PATH = ".spectre/run.md";

export const isLedgerOnlyPorcelain = (porcelain: string): boolean => {
  if (porcelain === "") return false;
  const lines = porcelain.split("\n").filter((line) => line !== "");
  return lines.length === 1 && lines[0] === `?? ${LEDGER_PATH}`;
};

export const trackedChanges = (
  porcelain: string,
): { tracked: number; scratch: number; ledgerOnly: boolean } => {
  if (porcelain === "") return { tracked: 0, scratch: 0, ledgerOnly: false };
  const lines = porcelain.split("\n").filter((line) => line !== "");
  const tracked = lines.filter((line) => !line.startsWith("??")).length;
  const scratchLines = lines.filter((line) => line.startsWith("??"));
  const ledgerOnly =
    tracked === 0 && scratchLines.length === 1 && scratchLines[0] === `?? ${LEDGER_PATH}`;
  return {
    tracked,
    scratch: scratchLines.length,
    ledgerOnly,
  };
};

export const dirtyLabel = (changes: { tracked: number; scratch: number }): string =>
  dirtyOf(trackedOf(changes));

export type Tracked =
  | { readonly kind: "clean" }
  | { readonly kind: "wip"; readonly count: number }
  | { readonly kind: "scratch"; readonly count: number; readonly ledgerOnly?: boolean }
  | { readonly kind: "unknown" };

export const trackedOf = (changes: {
  tracked: number;
  scratch: number;
  ledgerOnly?: boolean;
}): Tracked => {
  if (changes.tracked > 0) return { kind: "wip", count: changes.tracked };
  if (changes.scratch > 0)
    return {
      kind: "scratch",
      count: changes.scratch,
      ...(changes.ledgerOnly === true ? { ledgerOnly: true } : {}),
    };
  return { kind: "clean" };
};

export const dirtyOf = (tracked: Tracked): string => {
  if (tracked.kind === "wip") return `wip:${tracked.count}`;
  if (tracked.kind === "scratch") return `scratch:${tracked.count}`;
  return tracked.kind;
};

export type Evidence = {
  readonly dirty: Tracked;
  /** HEAD is an ancestor of the trunk's remote ref. `unknown` when the ref does not resolve. */
  readonly merged: boolean | "unknown";
  /**
   * The `git cherry <trunk> <branch>` verdict. Measured: an N-into-1 squash reads
   * `unlanded` because the patch was rewritten, so ancestry can miss landed work and
   * this is the other half of the answer.
   */
  readonly patches: "landed" | "unlanded" | "unknown";
  /** A remote-tracking ref exists for the branch, as of the last fetch. */
  readonly pushed: boolean | "unknown";
};

/**
 * The rule, in the order it decides: tracked edits outrank everything, then proof the
 * work already landed, then proof that no other copy exists. A pushed-but-unlanded
 * branch may carry an open pull request, which git cannot see, so it stays in `review`
 * and the forge gets the last word before anything is deleted.
 *
 * `safe` means deletion loses nothing the author was holding. It does not mean the
 * work was good.
 */
export const bucket = (evidence: Evidence): Bucket => {
  if (evidence.dirty.kind === "wip") return "hold-wip";
  if (evidence.dirty.kind === "unknown") return "review";
  if (evidence.merged === true || evidence.patches === "landed") {
    if (evidence.dirty.kind === "scratch" && evidence.dirty.ledgerOnly !== true) return "review";
    return "safe";
  }
  if (evidence.pushed === false) return "hold-unpushed";
  return "review";
};

export const count = (worktrees: ReadonlyArray<{ readonly bucket: Bucket }>) =>
  worktrees.reduce(
    (tally, one) => {
      tally[one.bucket] += 1;
      return tally;
    },
    Object.fromEntries(BUCKETS.map((name) => [name, 0])) as Record<Bucket, number>,
  );

export const prFor = (branch: string, pulled: ReadonlyArray<PullRequest>): string => {
  const matching = pulled.filter((one) => one.headRefName === branch);
  const open = matching.find((one) => one.state === "OPEN");
  const found = open ?? matching[0];
  return found === undefined ? "-" : `#${found.number}/${found.state}`;
};

/**
 * Everything a start needs to know, gathered by one read of `git worktree list
 * --porcelain` plus three independent lookups.
 *
 * `rows` is the parse itself rather than two booleans derived from it, because "which
 * directory is the trunk" and "is this name taken" must come from the same reading.
 */
export type Start = {
  readonly name: string;
  readonly branch: string;
  /** Where the worktree would go, so a taken name is an exact path match. */
  readonly root: string;
  readonly base: string | undefined;
  /**
   * The caller's `base` input before resolution, or `undefined` when the caller
   * passed none. A supplied-but-unresolvable base resolves to `base: undefined`,
   * which is why both fields travel together: without this one that case is
   * indistinguishable from "no base was supplied and none of the defaults
   * resolved", and the refusal below would describe refs it never tried.
   */
  readonly requestedBase: string | undefined;
  readonly branchState: BranchState;
  /** The calling session's directory, or undefined when the call has no session. */
  readonly sessionDirectory: string | undefined;
  readonly rows: ReadonlyArray<ListedWorktree>;
  /** The caller's declared dependency, resolved, or undefined when none was declared. */
  readonly dependency: Dependency | undefined;
  /** Whether the resolved base stacks on the dependency branch. */
  readonly dependencyStacks: boolean;
  /** The caller's stated reason the work is independent of an unmerged dependency. */
  readonly allowUnmergedReason: string | undefined;
};

/**
 * "The branch exists" is two different facts, and a boolean cannot tell them apart.
 *
 * A branch no worktree holds is work waiting to be picked up, and `start` migrates it
 * onto a new worktree. A branch a worktree already holds is work in progress, and the
 * only correct answer is to go where it is. A branch that does not exist is cut from a
 * base. Collapsing the first and the third refuses the exact case a resume exists for,
 * which is how picking one up ended up as a raw `git worktree add`.
 */
export type BranchState =
  | { readonly kind: "new" }
  | { readonly kind: "existing" }
  | { readonly kind: "checked-out"; readonly directory: string };

export const branchState = (
  branch: string,
  exists: boolean,
  rows: ReadonlyArray<ListedWorktree>,
): BranchState => {
  if (!exists) return { kind: "new" };
  const held = rows.find((one) => one.branch === branch);
  return held === undefined
    ? { kind: "existing" }
    : { kind: "checked-out", directory: held.directory };
};

export type Refusal =
  | { readonly kind: "invalid"; readonly why: string }
  | { readonly kind: "wrong-session"; readonly why: string }
  | { readonly kind: "already-taken"; readonly why: string }
  | { readonly kind: "no-base"; readonly why: string }
  | { readonly kind: "unmerged-dependency"; readonly why: string };

/**
 * Ordered, and the order is the contract: a session that cannot be placed is told that
 * before anything about the repository is consulted, because "you are nested" is the
 * fact the caller has to act on, and a second refusal about a taken name would only
 * obscure it.
 *
 * A session in the trunk worktree is the only place a start may happen from. The
 * no-trunk case is a refusal too: without a trunk row there is no "the trunk worktree"
 * to compare against, and proceeding is the one outcome that creates a worktree
 * inside a working tree.
 */
export const refusal = (start: Start): Refusal | undefined => {
  const invalid = startProblem(start.name, start.branch);
  if (invalid !== undefined) return { kind: "invalid", why: invalid };

  if (start.sessionDirectory === undefined)
    return {
      kind: "wrong-session",
      why: "this call has no session, so there is nothing to move into the worktree. Open a session in the project's trunk worktree and call it again.",
    };

  const trunk = trunkOf(start.rows);
  if (trunk === undefined)
    return {
      kind: "wrong-session",
      why: `git lists no trunk worktree, so this session at ${start.sessionDirectory} cannot be placed, and the new worktree would be created inside it. Get onto the trunk and call again.`,
    };
  if (start.sessionDirectory !== trunk.directory)
    return {
      kind: "wrong-session",
      why: `this session is already in ${start.sessionDirectory}, which is not the ${trunk.branch ?? "trunk"} worktree (${trunk.directory}). One worktree per session: move back to ${trunk.directory}, or work where you are.`,
    };

  const at = join(start.root, start.name);
  const taken = start.rows.find((one) => one.directory === at);
  if (taken !== undefined)
    return {
      kind: "already-taken",
      why: `a worktree named ${start.name} already exists at ${at}, and the host would silently create ${start.name}-2 instead`,
    };

  // A branch a worktree already holds cannot be checked out twice, so this is a
  // refusal about the worktree rather than about the name. A branch that merely
  // exists is not refused: that is the work this call is here to pick up.
  if (start.branchState.kind === "checked-out")
    return {
      kind: "already-taken",
      why: `branch ${start.branch} is already checked out at ${start.branchState.directory}, and git will not check it out twice. Work in that directory, or pick another name.`,
    };

  // A migration is cut from the branch, so an unresolvable base is not this call's
  // problem and refusing it would refuse the one case that needs no base at all.
  if (start.branchState.kind !== "existing" && start.base === undefined) {
    // Same kind either way: there is no base to cut from, so there is no
    // different handling path, only a different explanation. A sibling kind
    // would promise a distinction no caller reads (`start` only reports `why`).
    if (start.requestedBase !== undefined)
      return {
        kind: "no-base",
        why: `base "${start.requestedBase}" does not resolve; check the ref name, fetch, or pass a base that resolves.`,
      };
    return {
      kind: "no-base",
      why: `no base ref resolved; tried ${BASES.join(", ")}. Fetch, or pass \`base\` explicitly.`,
    };
  }

  return dependencyRefusal(start);
};

const dependencyRefusal = (start: Start): Refusal | undefined => {
  if (start.branchState.kind !== "new" || start.dependency === undefined) return undefined;
  const dependency = start.dependency;
  if (dependency.kind === "missing")
    return {
      kind: "unmerged-dependency",
      why: `dependsOn ${dependency.given} does not resolve: ${dependency.why}. Name an open or merged pull request number or an existing branch, or drop dependsOn.`,
    };
  if (dependency.kind !== "unmerged" || start.dependencyStacks) return undefined;
  const reason = start.allowUnmergedReason?.trim();
  if (reason !== undefined && reason !== "") return undefined;
  const source =
    dependency.number === undefined
      ? `branch ${dependency.branch}`
      : `pull request #${dependency.number} on ${dependency.branch}`;
  const stackNote =
    dependency.stack === undefined
      ? ""
      : `, stack #${dependency.stack.number} position ${dependency.stack.position}/${dependency.stack.size} targeting ${dependency.stack.base}`;
  const queueNote = dependency.queued === true ? ", queued for merge" : "";
  const cut = start.base ?? start.requestedBase ?? "an unresolved base";
  return {
    kind: "unmerged-dependency",
    why: `dependsOn ${dependency.given} is unmerged (${source}${dependency.closed ? ", closed without merging" : ""}${stackNote}${queueNote}), and this start cuts from ${cut}. Stack on it with base: "${dependency.branch}", merge it first, or pass allowUnmergedReason stating why this work is independent.`,
  };
};

export type Reads = {
  readonly listed: boolean;
  /** `undefined` when git could not be run there, which is not a HEAD of "". */
  readonly head: string | undefined;
  readonly expected: string;
  readonly branch: string | undefined;
  readonly wanted: string;
};

export const mismatch = (reads: Reads): string | undefined => {
  if (!reads.listed) return "git does not list the directory";
  if (reads.head === undefined) return "git could not read HEAD in the new worktree";
  if (reads.head !== reads.expected)
    return `HEAD is ${reads.head}, and the base resolved to ${reads.expected}`;
  if (reads.branch === undefined) return "git could not read the branch in the new worktree";
  if (reads.branch !== reads.wanted) return `it is on ${reads.branch}, not ${reads.wanted}`;
  return undefined;
};

/**
 * Deleting a directory does not move the session that was standing in it. A removal
 * reclaims a path; a session's location is its own row, and nothing in the host's
 * removal touches it. So a `removed` that leaves the caller where it was leaves it
 * somewhere with no inode, and the next call fails on a cwd that is not there.
 *
 * The trunk is the only worktree a removal never takes, so it is where the caller goes.
 */
export type Escort =
  | { readonly kind: "stay" }
  | { readonly kind: "escort"; readonly to: string }
  | { readonly kind: "nowhere"; readonly why: string };

export type Removal = {
  /** The calling session's worktree, or undefined when the call has no session. */
  readonly sessionDirectory: string | undefined;
  readonly target: string;
  readonly rows: ReadonlyArray<ListedWorktree>;
};

/**
 * Ordered, and the order is the contract: a session that is not in the way is none of
 * this tool's business, and a removal that dragged the caller to the trunk would cost
 * the caller the directory it was working in for nothing.
 *
 * The no-trunk case is a refusal rather than a removal, for the same reason it is one
 * on the start side: there is nowhere to put the session, and going ahead deletes the
 * directory out from under it.
 */
export const escort = (removal: Removal): Escort => {
  if (removal.sessionDirectory === undefined) return { kind: "stay" };
  if (removal.sessionDirectory !== removal.target) return { kind: "stay" };

  const trunk = trunkOf(removal.rows);
  if (trunk === undefined)
    return {
      kind: "nowhere",
      why: `this session is in ${removal.target}, which is the directory being removed, and git lists no trunk worktree to send it to. Move this session to another worktree first, or remove ${removal.target} from a session that is not in it.`,
    };

  return { kind: "escort", to: trunk.directory };
};
