import { Effect } from "effect";
import { Process } from "#tools/process";
import type { Ci, Mergeability, Snapshot } from "./classify";

const FIELDS =
  "number,state,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,mergedAt";

type Rollup = {
  readonly status?: string | null;
  readonly conclusion?: string | null;
  readonly state?: string | null;
};

type Facts = {
  readonly number: number;
  readonly state: string;
  readonly isDraft: boolean;
  readonly mergeable: string;
  readonly mergeStateStatus: string;
  readonly reviewDecision: string | null;
  readonly statusCheckRollup: ReadonlyArray<Rollup>;
  readonly mergedAt: string | null;
};

/** GitHub sends more strings than the type allows, so anything else is UNKNOWN. */
export const mergeability = (value: string): Mergeability =>
  value === "MERGEABLE" || value === "CONFLICTING" ? value : "UNKNOWN";

const FAILING = new Set([
  "FAILURE",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
]);

/**
 * `statusCheckRollup` is a union of two rows: a `CheckRun` carries `status` and
 * `conclusion`, and a legacy `StatusContext` carries only `state`. Reading the
 * `CheckRun` fields alone reports a legacy CI as pending forever, so a row
 * without them is read through `state`.
 */
const checkRun = (one: Rollup): boolean => one.conclusion != null || one.status != null;

const failed = (one: Rollup): boolean =>
  checkRun(one)
    ? FAILING.has(one.conclusion ?? "")
    : one.state === "FAILURE" || one.state === "ERROR";

const waiting = (one: Rollup): boolean =>
  checkRun(one) ? (one.status ?? "") !== "COMPLETED" : one.state !== "SUCCESS";

/**
 * `github-rejected` is CI failing while the merge is BLOCKED, which is a
 * different act from CI merely failing: GitHub is refusing the merge, so
 * waiting or re-running will not clear it.
 */
const ci = (rollup: ReadonlyArray<Rollup>, mergeStateStatus: string): Ci => {
  if (rollup.some(failed)) return mergeStateStatus === "BLOCKED" ? "github-rejected" : "failing";
  return rollup.some(waiting) ? "pending" : "clean";
};

const run = Effect.fn("spectre.stack.gh")(function* (cwd: string, args: ReadonlyArray<string>) {
  const process = yield* Process;
  const available = yield* process.available("gh");
  if (!available) return { out: "", err: "`gh` is not on PATH", code: 127 };
  const ran = yield* Effect.result(process.run({ command: "gh", args, cwd }));
  if (ran._tag === "Failure") return { out: "", err: ran.failure.message, code: 127 };
  return { out: ran.success.out.trim(), err: ran.success.err.trim(), code: ran.success.code };
});

/**
 * The repository's `owner/name`, or undefined when `gh` could not say.
 *
 * The caller resolves this ONCE per listing and passes it to every `readPr`, so
 * a listing of N rows costs one slug rather than N. It is resolved per run
 * rather than cached, because the plugin is one long-lived process: a cache
 * would outlive both the auth lapse that produced an `undefined` and a rename
 * that made a cached slug name the wrong repository, and neither failure looks
 * like itself from the inside.
 */
export const repo = Effect.fn("spectre.stack.repo")(function* (cwd: string) {
  const found = yield* run(cwd, [
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "-q",
    ".nameWithOwner",
  ]);
  return found.code === 0 ? found.out : undefined;
});

type ThreadsReply = {
  readonly pageInfo?: { readonly hasNextPage?: boolean; readonly endCursor?: string | null };
  readonly nodes?: ReadonlyArray<{ isResolved: boolean }>;
};

const REVIEW_THREADS_QUERY = `query($owner:String!,$name:String!,$number:Int!,$after:String){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{isResolved}}}}}`;

/**
 * `first:100` answers one page, so a busy PR hides its later unresolved threads.
 * The loop keeps asking, and stops after a fixed number of pages rather than
 * trusting an unbounded reply; a capped read is reported as truncated, never as
 * a complete count.
 */
const THREAD_PAGES = 20;

const reviewThreads = Effect.fn("spectre.stack.threads")(function* (
  cwd: string,
  owner: string,
  name: string,
  number: number,
) {
  let after: string | null = null;
  let unresolved = 0;

  for (let page = 0; page < THREAD_PAGES; page++) {
    const args: Array<string> = [
      "api",
      "graphql",
      "-F",
      `owner=${owner}`,
      "-F",
      `name=${name}`,
      "-F",
      `number=${number}`,
      "-f",
      `query=${REVIEW_THREADS_QUERY}`,
    ];
    if (after !== null) args.push("-F", `after=${after}`);

    const found = yield* run(cwd, args);
    if (found.code !== 0) return { problem: found.err.split("\n")[0] ?? `exit ${found.code}` };

    let parsed: unknown;
    try {
      parsed = JSON.parse(found.out);
    } catch {
      return { problem: "the GraphQL reply was not JSON" };
    }
    const reply = (
      parsed as {
        data?: {
          repository?: {
            pullRequest?: { reviewThreads?: ThreadsReply };
          };
        };
      }
    ).data?.repository?.pullRequest?.reviewThreads;

    if (reply?.nodes === undefined) return { problem: "the GraphQL reply had no reviewThreads" };

    unresolved += reply.nodes.filter((one) => !one.isResolved).length;

    if (reply.pageInfo?.hasNextPage !== true) return { count: unresolved, truncated: false };
    after = reply.pageInfo.endCursor ?? null;
    if (after === null)
      return { problem: "the GraphQL reply promised another page but sent no cursor" };
  }

  return { count: unresolved, truncated: true };
});

const threadFacts = Effect.fn("spectre.stack.threadFacts")(function* (
  cwd: string,
  slug: string | undefined,
  number: number,
) {
  if (slug === undefined)
    return {
      threads: -1,
      problem: `#${number}: could not resolve the repository, so review threads were not read`,
    };

  const [owner, name] = slug.split("/");
  const read = yield* reviewThreads(cwd, owner ?? "", name ?? "", number);
  if ("problem" in read)
    return { threads: -1, problem: `#${number}: review threads unreadable, ${read.problem}` };
  if (read.truncated)
    return {
      threads: read.count,
      problem: `#${number}: review threads truncated after ${THREAD_PAGES} pages, so ${read.count} unresolved is a lower bound`,
    };
  return { threads: read.count };
});

export type Read = {
  readonly snapshot: Snapshot;
  readonly problems: ReadonlyArray<string>;
};

/**
 * A row `gh` could not produce. It claims nothing: not conflict, not clean, not
 * no threads. `threads: -1` and `ci: "pending"` are both "unknown", and the
 * decision layer reads them as unknown rather than as good news.
 */
const unreadable = (number: number, reason: string): Read => ({
  snapshot: {
    number,
    kind: "open",
    mergeable: "UNKNOWN",
    mergeStateStatus: "UNKNOWN",
    isDraft: false,
    reviewDecision: "NONE",
    ci: "pending",
    threads: -1,
    mergedAt: null,
  },
  problems: [`#${number}: ${reason}`],
});

export const readPr = Effect.fn("spectre.stack.readPr")(function* (
  cwd: string,
  number: number,
  slug: string | undefined,
) {
  const problems: Array<string> = [];

  const process = yield* Process;
  if (!(yield* process.available("gh")))
    return unreadable(number, "`gh` is not on PATH, so this row decides nothing");

  const found = yield* run(cwd, ["pr", "view", String(number), "--json", FIELDS]);
  if (found.code !== 0)
    return unreadable(number, found.err.split("\n")[0] ?? `gh exited ${found.code}`);

  let facts: Facts;
  try {
    facts = JSON.parse(found.out) as Facts;
  } catch {
    return unreadable(number, "`gh pr view` returned output that is not JSON");
  }
  const thread = yield* threadFacts(cwd, slug, number);
  if (thread.problem !== undefined) problems.push(thread.problem);

  const kind =
    facts.state === "MERGED" || facts.mergedAt !== null
      ? ("merged" as const)
      : facts.state === "CLOSED"
        ? ("closed" as const)
        : ("open" as const);

  return {
    snapshot: {
      number: facts.number,
      kind,
      mergeable: mergeability(facts.mergeable),
      mergeStateStatus: facts.mergeStateStatus,
      isDraft: facts.isDraft,
      reviewDecision: facts.reviewDecision ?? "NONE",
      ci: ci(facts.statusCheckRollup, facts.mergeStateStatus),
      threads: thread.threads,
      mergedAt: facts.mergedAt,
    },
    problems,
  };
});

/**
 * What `gh pr list` gave back. An empty list and a failed command are different
 * answers, so the type says so: a caller cannot read one as the other.
 */
export type Listing = { readonly numbers: ReadonlyArray<number> } | { readonly problem: string };

/** Lowest number first: a stacked branch set lands bottom-up, so that is the order. */
export const listingOf = (found: {
  readonly out: string;
  readonly err: string;
  readonly code: number;
}): Listing => {
  if (found.code !== 0) return { problem: found.err.split("\n")[0] ?? `gh exited ${found.code}` };

  let parsed: unknown;
  try {
    parsed = JSON.parse(found.out === "" ? "[]" : found.out);
  } catch {
    return { problem: "gh pr list did not return JSON" };
  }
  if (!Array.isArray(parsed)) return { problem: "gh pr list did not return a list of numbers" };

  return {
    numbers: (parsed as ReadonlyArray<{ number: number }>)
      .map((one) => one.number)
      .toSorted((a, b) => a - b),
  };
};

export const openPullRequests = Effect.fn("spectre.stack.listing")(function* (cwd: string) {
  const process = yield* Process;
  if (!(yield* process.available("gh")))
    return { problem: "`gh` is not on PATH, so this listing decides nothing" } as const;

  return listingOf(
    yield* run(cwd, ["pr", "list", "--state", "open", "--limit", "200", "--json", "number"]),
  );
});

/** The caller's own list when it named the pull requests, `gh` otherwise. */
export const listingFor = Effect.fn("spectre.stack.listingFor")(function* (
  cwd: string,
  asked: ReadonlyArray<number> | undefined,
) {
  return asked === undefined ? yield* openPullRequests(cwd) : ({ numbers: asked } as const);
});
