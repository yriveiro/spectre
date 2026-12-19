import { Effect } from "effect";
import { Process } from "#tools/process";
import type {
  Ci,
  Mergeability,
  QueuePlacement,
  QueueStateName,
  Snapshot,
  StackPlacement,
} from "./classify";

const FIELDS =
  "number,state,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,mergedAt,baseRefName,headRefName,headRefOid";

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
  readonly baseRefName?: string | null;
  readonly headRefName?: string | null;
  readonly headRefOid?: string | null;
};

export type Capabilities = {
  readonly stack: boolean;
  readonly queue: boolean;
  readonly autoMerge: boolean;
};

export type Evidence = {
  readonly stack?: StackPlacement;
  readonly queue?: QueuePlacement;
  readonly autoMerge?: boolean;
  readonly base?: string;
  readonly head?: string;
  readonly headSha?: string;
  readonly capabilities: Capabilities;
  readonly problems: ReadonlyArray<string>;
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

const LEGACY_QUERY = `query($owner:String!,$name:String!,$number:Int!,$after:String){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{isResolved}}}}}`;

const EXTENDED_QUERY = `query($owner:String!,$name:String!,$number:Int!,$after:String){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{isResolved}} stack{number size baseRefName} stackEntry{position} isInMergeQueue isMergeQueueEnabled mergeQueueEntry{state position enqueuedAt estimatedTimeToMerge} autoMergeRequest{enabledAt} stackAutoMerge:autoMergeRequest(includeStack:true){enabledAt mergeMethod} baseRefName headRefName headRefOid}}}`;

const THREAD_PAGES = 20;

const EMPTY_CAPABILITIES: Capabilities = { stack: false, queue: false, autoMerge: false };

const emptyEvidence = (): Evidence => ({
  capabilities: EMPTY_CAPABILITIES,
  problems: [],
});

const QUEUE_STATES: ReadonlyArray<string> = [
  "QUEUED",
  "AWAITING_CHECKS",
  "MERGEABLE",
  "UNMERGEABLE",
  "LOCKED",
];

const has = (record: Record<string, unknown>, key: string): boolean => Object.hasOwn(record, key);

const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const queueOf = (
  pr: Record<string, unknown>,
): { queue?: QueuePlacement; capability: boolean; problem?: string } => {
  if (!has(pr, "isInMergeQueue") && !has(pr, "isMergeQueueEnabled") && !has(pr, "mergeQueueEntry"))
    return { capability: false };
  if (typeof pr.isInMergeQueue !== "boolean")
    return {
      queue: { kind: "unknown", why: "isInMergeQueue was not a boolean" },
      capability: true,
    };
  return pr.isInMergeQueue ? queuedOf(pr.mergeQueueEntry) : idleOf(pr);
};

const stackOf = (
  pr: Record<string, unknown>,
): { stack?: StackPlacement; capability: boolean; problem?: string } => {
  if (!has(pr, "stack") && !has(pr, "stackEntry")) return { capability: false };
  if (pr.stack === null) return { capability: true };
  const stack = recordOf(pr.stack);
  const entryValue = has(pr, "stackEntry") ? pr.stackEntry : null;
  const entry = entryValue === null || entryValue === undefined ? undefined : recordOf(entryValue);
  if (
    stack === undefined ||
    typeof stack.number !== "number" ||
    !Number.isInteger(stack.number) ||
    typeof stack.size !== "number" ||
    !Number.isInteger(stack.size) ||
    typeof stack.baseRefName !== "string" ||
    entry === undefined ||
    typeof entry.position !== "number" ||
    !Number.isInteger(entry.position)
  )
    return {
      capability: true,
      problem: "GraphQL stack fields were malformed",
    };
  return {
    capability: true,
    stack: {
      number: stack.number,
      position: entry.position,
      size: stack.size,
      base: stack.baseRefName,
    },
  };
};

const evidenceFrom = (pr: Record<string, unknown>): Evidence => {
  const problems: Array<string> = [];
  const queue = queueOf(pr);
  if (queue.problem !== undefined) problems.push(queue.problem);
  const stack = stackOf(pr);
  if (stack.problem !== undefined) problems.push(stack.problem);
  const autoMergeCapable = has(pr, "autoMergeRequest") || has(pr, "stackAutoMerge");
  const autoMerge = autoMergeCapable
    ? (pr.autoMergeRequest !== null && pr.autoMergeRequest !== undefined) ||
      (pr.stackAutoMerge !== null && pr.stackAutoMerge !== undefined)
    : undefined;
  const base = typeof pr.baseRefName === "string" ? pr.baseRefName : undefined;
  const head = typeof pr.headRefName === "string" ? pr.headRefName : undefined;
  const headSha = typeof pr.headRefOid === "string" ? pr.headRefOid : undefined;
  return {
    ...(stack.stack === undefined ? {} : { stack: stack.stack }),
    ...(queue.queue === undefined ? {} : { queue: queue.queue }),
    ...(autoMerge === undefined ? {} : { autoMerge }),
    ...(base === undefined ? {} : { base }),
    ...(head === undefined ? {} : { head }),
    ...(headSha === undefined ? {} : { headSha }),
    capabilities: {
      stack: stack.capability,
      queue: queue.capability,
      autoMerge: autoMergeCapable,
    },
    problems,
  };
};

const queryArgs = (
  owner: string,
  name: string,
  number: number,
  query: string,
  after: string | null,
): Array<string> => {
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
    `query=${query}`,
  ];
  if (after !== null) args.push("-F", `after=${after}`);
  return args;
};

type ThreadsRead =
  | { readonly problem: string }
  | {
      readonly count: number;
      readonly truncated: boolean;
      readonly evidence: Evidence;
    };

const reviewThreads = Effect.fn("spectre.stack.threads")(function* (
  cwd: string,
  owner: string,
  name: string,
  number: number,
) {
  let after: string | null = null;
  let unresolved = 0;
  let first = true;
  let evidence = emptyEvidence();

  for (let page = 0; page < THREAD_PAGES; page++) {
    const extended = first;
    let found = yield* run(
      cwd,
      queryArgs(owner, name, number, extended ? EXTENDED_QUERY : LEGACY_QUERY, after),
    );
    if (extended && found.code !== 0) {
      const legacy = yield* run(cwd, queryArgs(owner, name, number, LEGACY_QUERY, after));
      if (legacy.code === 0) {
        found = legacy;
        evidence = {
          ...evidence,
          ...(evidence.queue === undefined
            ? { queue: { kind: "unavailable", why: "host rejected the merge queue fields" } }
            : {}),
          capabilities: { ...evidence.capabilities, queue: false },
        };
      }
    }
    if (found.code !== 0) return { problem: found.err.split("\n")[0] ?? `exit ${found.code}` };

    let parsed: unknown;
    try {
      parsed = JSON.parse(found.out);
    } catch {
      return { problem: "the GraphQL reply was not JSON" };
    }
    const pr = (
      parsed as {
        data?: {
          repository?: {
            pullRequest?: Record<string, unknown>;
          };
        };
      }
    ).data?.repository?.pullRequest;
    if (pr === undefined) return { problem: "the GraphQL reply had no pullRequest" };
    if (extended) {
      evidence = { ...evidence, ...evidenceFrom(pr) };
      first = false;
    }
    const reply = pr.reviewThreads as ThreadsReply | undefined;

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

    if (reply.pageInfo?.hasNextPage !== true)
      return { count: unresolved, truncated: false, evidence };
    after = reply.pageInfo.endCursor ?? null;
    if (after === null)
      return { problem: "the GraphQL reply promised another page but sent no cursor" };
  }

  return { count: unresolved, truncated: true, evidence };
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
      evidence: emptyEvidence(),
    };

  const [owner, name] = slug.split("/");
  const read: ThreadsRead = yield* reviewThreads(cwd, owner ?? "", name ?? "", number);
  if ("problem" in read)
    return {
      threads: -1,
      problem: `#${number}: review threads unreadable, ${read.problem}`,
      evidence: emptyEvidence(),
    };
  if (read.truncated)
    return {
      threads: read.count,
      problem: `#${number}: review threads truncated after ${THREAD_PAGES} pages, so ${read.count} unresolved is a lower bound`,
      evidence: read.evidence,
    };
  return { threads: read.count, evidence: read.evidence };
});

type Read = {
  readonly snapshot: Snapshot;
  readonly problems: ReadonlyArray<string>;
  readonly capabilities: Capabilities;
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
  capabilities: EMPTY_CAPABILITIES,
});

const validFacts = (value: unknown): value is Facts => {
  if (value === null || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const rollup = row.statusCheckRollup;
  const optionalString = (field: string) =>
    row[field] === undefined || row[field] === null || typeof row[field] === "string";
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
    (typeof row.mergedAt === "string" || row.mergedAt === null) &&
    optionalString("baseRefName") &&
    optionalString("headRefName") &&
    optionalString("headRefOid")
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
  const evidence = "evidence" in thread ? thread.evidence : emptyEvidence();
  problems.push(...evidence.problems);

  const kind =
    facts.state === "MERGED" || facts.mergedAt !== null
      ? ("merged" as const)
      : facts.state === "CLOSED"
        ? ("closed" as const)
        : ("open" as const);

  const base = facts.baseRefName ?? evidence.base;
  const head = facts.headRefName ?? evidence.head;
  const headSha = facts.headRefOid ?? evidence.headSha;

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
      ...(base === undefined || base === null ? {} : { base }),
      ...(head === undefined || head === null ? {} : { head }),
      ...(headSha === undefined || headSha === null ? {} : { headSha }),
      ...(evidence.stack === undefined ? {} : { stack: evidence.stack }),
      ...(evidence.queue === undefined ? {} : { queue: evidence.queue }),
      ...(evidence.autoMerge === undefined ? {} : { autoMerge: evidence.autoMerge }),
    },
    problems,
    capabilities: evidence.capabilities,
  };
});

export type StackRecord = {
  readonly number: number;
  readonly base: string;
  readonly prs: ReadonlyArray<number>;
};

export const readStackByNumber = Effect.fn("spectre.stack.byNumber")(function* (
  cwd: string,
  number: number,
) {
  const found = yield* run(cwd, [
    "api",
    "-H",
    "X-GitHub-Api-Version: 2026-03-10",
    `repos/{owner}/{repo}/stacks/${number}`,
  ]);
  if (found.code !== 0)
    return {
      ok: false as const,
      problem: found.err.split("\n")[0] ?? `gh exited ${found.code}`,
    };
  let parsed: unknown;
  try {
    parsed = JSON.parse(found.out);
  } catch {
    return { ok: false as const, problem: "stack reply was not JSON" };
  }
  const record = recordOf(parsed);
  const base = recordOf(record?.base);
  const rows = record?.pull_requests;
  if (
    record === undefined ||
    typeof record.number !== "number" ||
    !Number.isInteger(record.number) ||
    base === undefined ||
    typeof base.ref !== "string" ||
    !Array.isArray(rows)
  )
    return { ok: false as const, problem: "stack reply was malformed" };
  const prs: Array<number> = [];
  for (const one of rows) {
    const row = recordOf(one);
    if (row === undefined || typeof row.number !== "number" || !Number.isInteger(row.number))
      return { ok: false as const, problem: "stack pull_requests were malformed" };
    prs.push(row.number);
  }
  if (prs.length === 0) return { ok: false as const, problem: "stack reply had no pull requests" };
  return {
    ok: true as const,
    stack: { number: record.number, base: base.ref, prs } satisfies StackRecord,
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

type QueueRead = {
  readonly queue?: QueuePlacement;
  readonly capability: boolean;
  readonly problem?: string;
};

const queueProblem = (why: string): QueueRead => ({
  queue: { kind: "unknown", why },
  capability: true,
});

function queuedOf(entry: unknown): QueueRead {
  const row = recordOf(entry);
  if (row === undefined) return queueProblem("queued PR had no mergeQueueEntry");
  const state = row.state;
  if (typeof state !== "string" || !QUEUE_STATES.includes(state))
    return queueProblem("mergeQueueEntry state was outside the documented set");
  const position = row.position;
  const enqueuedAt = row.enqueuedAt;
  const estimate = row.estimatedTimeToMerge;
  if (
    typeof position !== "number" ||
    !Number.isInteger(position) ||
    typeof enqueuedAt !== "string" ||
    !(
      estimate === undefined ||
      estimate === null ||
      (typeof estimate === "number" && Number.isFinite(estimate))
    )
  )
    return queueProblem("mergeQueueEntry fields were malformed");
  return {
    queue: {
      kind: "queued",
      state: state as QueueStateName,
      position,
      enqueuedAt,
      ...(typeof estimate === "number" ? { estimatedTimeToMerge: estimate } : {}),
    },
    capability: true,
  };
}

function idleOf(pr: Record<string, unknown>): QueueRead {
  if (pr.mergeQueueEntry !== null && pr.mergeQueueEntry !== undefined)
    return queueProblem("mergeQueueEntry was present on a PR outside the queue");
  const enabled = pr.isMergeQueueEnabled;
  if (typeof enabled !== "boolean") return queueProblem("isMergeQueueEnabled was not a boolean");
  return { queue: { kind: "not-queued", queueEnabled: enabled }, capability: true };
}
