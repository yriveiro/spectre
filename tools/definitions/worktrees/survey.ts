import { Effect } from "effect";
import {
  BUCKETS,
  type Bucket,
  bucket,
  count,
  dirtyOf,
  type PullRequest,
  prFor,
  type Tracked,
  trackedChanges,
  trackedOf,
} from "./classify";
import {
  answered,
  type ListedWorktree,
  listed,
  pullRequests,
  type Result,
  git as run,
  statusPorcelain,
  trunkOf,
} from "./read";

export type Row = {
  readonly path: string;
  readonly branch: string;
  readonly head: string;
  readonly ageDays: number;
  readonly merged: boolean | "unknown";
  readonly dirty: string;
  readonly remote: string;
  readonly pr: string;
  readonly bucket: Bucket;
};

export type Report = {
  readonly worktrees: ReadonlyArray<Row>;
  readonly problems: ReadonlyArray<string>;
};

const kindOfPushed = (where: string): boolean | "unknown" => {
  if (where === "no-remote") return false;
  if (where === "unknown" || where === "detached") return "unknown";
  return true;
};

const remote = Effect.fn("worktrees.survey.remote")(function* (
  cwd: string,
  branch: string,
  head: string,
) {
  if (branch === "") return "detached";
  const exists = yield* run(cwd, [
    "show-ref",
    "--verify",
    "--quiet",
    `refs/remotes/origin/${branch}`,
  ]);
  if (!exists.ran) return "unknown";
  if (exists.code !== 0) return "no-remote";
  const tip = yield* run(cwd, ["rev-parse", `origin/${branch}`]);
  if (tip.ran && tip.out === head) return "pushed";
  const ahead = yield* run(cwd, ["rev-list", "--count", `origin/${branch}..HEAD`]);
  if (!ahead.ran) return "unknown";
  const n = Number(ahead.out);
  return Number.isFinite(n) ? `ahead:${n}` : "unknown";
});

/**
 * `git cherry` matches per-commit patch-ids, so a one-commit squash or a cherry-pick
 * reads `landed` while an N-into-1 squash reads `unlanded` — measured, not assumed.
 *
 * Both refs are the trunk's remote branch, which is `origin/HEAD`'s target when the
 * remote says so and the conventional name otherwise. Assuming `origin/main` reported
 * a master-default repository as entirely unlanded.
 */
const landing = Effect.fn("worktrees.survey.landing")(function* (
  main: string,
  trunkBranch: string,
  branch: string,
  head: string,
) {
  const base = `origin/${trunkBranch}`;
  const ancestor = yield* run(main, ["merge-base", "--is-ancestor", `${head}^{commit}`, base]);
  if (answered(ancestor)) return { merged: true, patches: "landed" } as const;

  const cherry = yield* run(main, ["cherry", base, branch]);
  if (!cherry.ran || cherry.code !== 0)
    return {
      merged: ancestor.ran ? (false as const) : ("unknown" as const),
      patches: "unknown",
    } as const;
  if (cherry.out === "") return { merged: false, patches: "landed" } as const;
  return { merged: false, patches: "unlanded" } as const;
});

/**
 * The trunk's branch name for the refs and messages. A trunk row with no branch is a
 * detached worktree, and then the word "trunk" is the only honest name for it.
 */
const trunkBranchOf = (trunk: ListedWorktree): string => trunk.branch ?? "trunk";

type Audited = {
  readonly row: Row | undefined;
  readonly problems: ReadonlyArray<string>;
};

const auditRow = Effect.fn("worktrees.survey.row")(function* (
  main: string,
  trunkBranch: string,
  pulled: ReadonlyArray<PullRequest>,
  now: number,
  one: ListedWorktree,
) {
  const head = one.head ?? "";
  const stamped: Result = yield* run(one.directory, ["log", "-1", "--format=%ct", "HEAD"]);

  // git still lists a collected worktree as a `prunable` row carrying its branch
  // and HEAD. There is no tree to measure, so a row built from it would report
  // `clean` about a directory that does not exist.
  if (!answered(stamped))
    return {
      row: undefined,
      problems: [
        `${one.directory} is listed by git but its directory is gone; run \`git worktree prune\` to clear the row`,
      ],
    } satisfies Audited;

  const at = Number(stamped.out);
  const status = yield* statusPorcelain(one.directory);
  const spread = yield* landing(main, trunkBranch, one.branch ?? head, head);
  const where = yield* remote(one.directory, one.branch ?? "", head);

  const dirty: Tracked = answered(status)
    ? trackedOf(trackedChanges(status.out))
    : { kind: "unknown" };
  const evidence = {
    dirty,
    merged: spread.merged,
    patches: spread.patches,
    pushed: kindOfPushed(where),
  };

  return {
    row: {
      path: one.directory,
      branch: one.branch ?? "",
      head,
      ageDays: Number.isFinite(at) && at > 0 ? Math.floor((now - at * 1000) / 86_400_000) : -1,
      merged: spread.merged,
      dirty: dirtyOf(dirty),
      remote: where,
      pr: prFor(one.branch ?? "", pulled),
      bucket: bucket(evidence),
    },
    problems: [],
  } satisfies Audited;
});

/**
 * No `git fetch` and no `du`. Fetching writes to the network from a tool declared
 * `read`, and disk size orders a cleanup rather than deciding one. The consequence is
 * that the trunk's remote ref may be stale, which `problems` names rather than
 * reporting nothing merged.
 *
 * No `gh` in the decision: the buckets are decided with the git CLI. `gh` is read for
 * pull-request state to display, and a failure there degrades the `pr` column only.
 */
export const audit = Effect.fn("worktrees.survey.audit")(function* (directory: string) {
  const listing = yield* listed(directory);
  if (listing.kind === "no-repository")
    return { worktrees: [], problems: [`${directory} is not a git repository`] } satisfies Report;

  // A bare repository is listed FIRST and carries neither a HEAD nor a branch, so
  // position is an answer: the trunk is the row git names as the remote's default,
  // or the conventional branch, and a bare entry is none of them.
  const trunk = trunkOf(listing.rows);
  if (trunk === undefined)
    return {
      worktrees: [],
      problems: [`git reported no trunk worktree in ${directory}`],
    } satisfies Report;

  const trunkBranch = trunkBranchOf(trunk);
  const rest = listing.rows.filter((one) => one.bare !== true && one.directory !== trunk.directory);

  const problems: Array<string> = [];

  const hasBase = answered(
    yield* run(directory, [
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/remotes/origin/${trunkBranch}`,
    ]),
  );
  if (!hasBase)
    problems.push(
      `origin/${trunkBranch} is not fetched, so \`merged\` is false everywhere; fetch it before trusting \`safe\``,
    );

  const prs = yield* pullRequests(directory);
  if (!prs.ok)
    problems.push(
      `${prs.reason}, so the \`pr\` column reads as no pull request; the buckets do not depend on it`,
    );
  const pulled: ReadonlyArray<PullRequest> = prs.ok ? prs.prs : [];

  const now = Date.now();
  const audited = yield* Effect.forEach(
    rest,
    (one) => auditRow(trunk.directory, trunkBranch, pulled, now, one),
    { concurrency: "unbounded" },
  );

  const worktrees: Array<Row> = [];
  for (const entry of audited) {
    problems.push(...entry.problems);
    if (entry.row !== undefined) worktrees.push(entry.row);
  }

  return { worktrees, problems } satisfies Report;
});

export { BUCKETS, count };
