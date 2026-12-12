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

export const mergeability = (value: string): Mergeability =>
  value === "MERGEABLE" || value === "CONFLICTING" ? value : "UNKNOWN";

const FAILING = new Set([
  "FAILURE",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
]);

const checkRun = (one: Rollup): boolean => one.conclusion != null || one.status != null;

const failed = (one: Rollup): boolean =>
  checkRun(one)
    ? FAILING.has(one.conclusion ?? "")
    : one.state === "FAILURE" || one.state === "ERROR";

const waiting = (one: Rollup): boolean =>
  checkRun(one) ? (one.status ?? "") !== "COMPLETED" : one.state !== "SUCCESS";

const ci = (rollup: ReadonlyArray<Rollup>, mergeStateStatus: string): Ci => {
  if (rollup.some(failed)) return mergeStateStatus === "BLOCKED" ? "github-rejected" : "failing";
  return rollup.some(waiting) ? "pending" : "clean";
};

const run = Effect.fn("spectre.stack.gh")(function* (cwd: string, args: ReadonlyArray<string>) {
  const process = yield* Process;
  const ran = yield* Effect.result(process.run({ command: "gh", args, cwd }));
  if (ran._tag === "Failure") return { out: "", err: ran.failure.message, code: 127 };
  return { out: ran.success.out.trim(), err: ran.success.err.trim(), code: ran.success.code };
});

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
    if (
      !Array.isArray(reply.nodes) ||
      reply.nodes.some(
        (one) =>
          one === null ||
          typeof one !== "object" ||
          typeof (one as { isResolved?: unknown }).isResolved !== "boolean",
      )
    )
      return { problem: "the GraphQL reply reviewThreads nodes were malformed" };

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

type Read = {
  readonly snapshot: Snapshot;
  readonly problems: ReadonlyArray<string>;
};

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
    unknown: reason,
  },
  problems: [`#${number}: ${reason}`],
});

const validFacts = (value: unknown): value is Facts => {
  if (value === null || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const rollup = row.statusCheckRollup;
  return (
    typeof row.number === "number" &&
    Number.isInteger(row.number) &&
    typeof row.state === "string" &&
    typeof row.isDraft === "boolean" &&
    typeof row.mergeable === "string" &&
    typeof row.mergeStateStatus === "string" &&
    (typeof row.reviewDecision === "string" || row.reviewDecision === null) &&
    Array.isArray(rollup) &&
    rollup.every(
      (one) =>
        one !== null &&
        typeof one === "object" &&
        (typeof (one as Rollup).status === "string" || (one as Rollup).status == null) &&
        (typeof (one as Rollup).conclusion === "string" || (one as Rollup).conclusion == null) &&
        (typeof (one as Rollup).state === "string" || (one as Rollup).state == null),
    ) &&
    (typeof row.mergedAt === "string" || row.mergedAt === null)
  );
};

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
    const parsed: unknown = JSON.parse(found.out);
    if (!validFacts(parsed))
      return unreadable(number, "`gh pr view` returned a shape this reader does not accept");
    facts = parsed;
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

export type Listing = { readonly numbers: ReadonlyArray<number> } | { readonly problem: string };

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

  const numbers: Array<number> = [];
  for (const one of parsed as ReadonlyArray<unknown>) {
    if (
      one === null ||
      typeof one !== "object" ||
      !("number" in one) ||
      typeof one.number !== "number" ||
      !Number.isInteger(one.number)
    )
      return { problem: "gh pr list did not return a list of numbers" };
    numbers.push(one.number);
  }
  return { numbers: numbers.toSorted((a, b) => a - b) };
};

const openPullRequests = Effect.fn("spectre.stack.listing")(function* (cwd: string) {
  const process = yield* Process;
  if (!(yield* process.available("gh")))
    return { problem: "`gh` is not on PATH, so this listing decides nothing" } as const;

  return listingOf(
    yield* run(cwd, ["pr", "list", "--state", "open", "--limit", "200", "--json", "number"]),
  );
});

export const listingFor = Effect.fn("spectre.stack.listingFor")(function* (
  cwd: string,
  asked: ReadonlyArray<number> | undefined,
) {
  return asked === undefined ? yield* openPullRequests(cwd) : ({ numbers: asked } as const);
});
