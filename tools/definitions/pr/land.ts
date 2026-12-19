import { Effect } from "effect";
import {
  answered,
  apiGet,
  apiSend,
  messageLine,
  parseJson,
  type Run,
  recordOf,
  spawn,
} from "./api";
import type { Land, LandStatus, Output } from "./fields";

const landFailed = (problems: string, prs: ReadonlyArray<number>, uuid?: string): Output => ({
  status: "land-failed",
  problems,
  prs: [...prs],
  ...(uuid === undefined ? {} : { uuid }),
});

const stackPrs = (cwd: string, number: number) =>
  Effect.gen(function* () {
    const found = yield* apiGet(cwd, `repos/{owner}/{repo}/stacks/${number}`);
    if (!answered(found))
      return {
        ok: false as const,
        problem: `stack #${number} could not be read: ${messageLine(found)}`,
      };
    const body = recordOf(parseJson(found.out));
    const rows = body?.pull_requests;
    if (!Array.isArray(rows)) return { ok: false as const, problem: "stack reply was malformed" };
    const prs: Array<number> = [];
    for (const one of rows) {
      const row = recordOf(one);
      if (row === undefined || typeof row.number !== "number" || !Number.isInteger(row.number))
        return { ok: false as const, problem: "stack pull requests were malformed" };
      prs.push(row.number);
    }
    if (prs.length === 0) return { ok: false as const, problem: "stack has no pull requests" };
    return { ok: true as const, prs };
  });

const resultUuid = (
  body: Record<string, unknown> | undefined,
  details: Record<string, unknown> | undefined,
  fallback?: string,
): string | undefined => {
  if (typeof details?.uuid === "string") return details.uuid;
  if (typeof body?.uuid === "string") return body.uuid;
  return fallback;
};

const resultMessage = (
  body: Record<string, unknown> | undefined,
  details: Record<string, unknown> | undefined,
  run: { readonly out: string; readonly err: string; readonly code: number; readonly ran: true },
): string => {
  if (typeof details?.message === "string") return details.message;
  if (typeof body?.message === "string") return body.message;
  return messageLine(run);
};

const pendingOrFailed = (
  uuid: string | undefined,
  prs: ReadonlyArray<number>,
  code: number,
  message: string,
): Output => {
  if (uuid !== undefined) return { status: "pending", prs: [...prs], uuid };
  return landFailed(`merge-async returned HTTP ${code} without a UUID: ${message}`, prs);
};

const result200 = (
  body: Record<string, unknown> | undefined,
  details: Record<string, unknown> | undefined,
  prs: ReadonlyArray<number>,
  uuid: string | undefined,
  message: string,
): Output => {
  const status = body?.status;
  if (status === "merged") {
    const commit = typeof details?.sha === "string" ? details.sha : "";
    return { status: "landed", prs: [...prs], mergeCommit: commit };
  }
  if (status === "enqueued") return { status: "queued", prs: [...prs], queue: [] };
  if (status === "failed") return landFailed(message, prs, uuid);
  if (status === "pending") return pendingOrFailed(uuid, prs, 200, message);
  return landFailed(`merge-async returned an unknown status: ${message}`, prs);
};

const parseResult = (
  run: {
    readonly ran: true;
    readonly out: string;
    readonly err: string;
    readonly code: number;
  },
  prs: ReadonlyArray<number>,
  fallbackUuid?: string,
): Output => {
  const body = recordOf(parseJson(run.out));
  const details = recordOf(body?.details);
  const uuid = resultUuid(body, details, fallbackUuid);
  const message = resultMessage(body, details, run);
  if (run.code === 202 || run.code === 409) return pendingOrFailed(uuid, prs, run.code, message);
  if (run.code === 200) return result200(body, details, prs, uuid, message);
  return landFailed(`HTTP ${run.code}: ${message}`, prs, uuid);
};

const AUTO_MERGE_METHODS = {
  merge: "MERGE",
  squash: "SQUASH",
  rebase: "REBASE",
} as const;

type AutoMergeMethod = (typeof AUTO_MERGE_METHODS)[keyof typeof AUTO_MERGE_METHODS];

const pullNode = Effect.fn("spectre.pr.pullNode")(function* (cwd: string, top: number) {
  const found = yield* apiGet(cwd, `repos/{owner}/{repo}/pulls/${top}`);
  if (!answered(found))
    return { ok: false as const, problem: `#${top} could not be read: ${messageLine(found)}` };
  const body = recordOf(parseJson(found.out));
  if (body === undefined || typeof body.node_id !== "string")
    return { ok: false as const, problem: `#${top} did not report a node_id` };
  return {
    ok: true as const,
    nodeId: body.node_id,
    stacked: body.stack !== null && body.stack !== undefined,
  };
});

const graphqlError = (value: unknown): string | undefined => {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const first = recordOf(value[0]);
  return typeof first?.message === "string" ? first.message : "GraphQL returned an error";
};

const QUEUE_PREFLIGHT_QUERY =
  "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){baseRefName isMergeQueueEnabled}}}";

const repoSlug = Effect.fn("spectre.pr.repoSlug")(function* (cwd: string) {
  const found = yield* spawn(cwd, [
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "-q",
    ".nameWithOwner",
  ]);
  if (!answered(found))
    return { ok: false as const, problem: `repository could not be read: ${messageLine(found)}` };
  const slug = found.out.trim();
  const [owner, name] = slug.split("/");
  if (owner === undefined || owner === "" || name === undefined || name === "")
    return { ok: false as const, problem: `repository slug was unreadable: ${slug}` };
  return { ok: true as const, owner, name };
});

export const baseMergeQueue = Effect.fn("spectre.pr.baseMergeQueue")(function* (
  cwd: string,
  top: number,
) {
  const slug = yield* repoSlug(cwd);
  if (!slug.ok) return { ok: false as const, problem: slug.problem };
  const found = yield* spawn(cwd, [
    "api",
    "graphql",
    "-F",
    `owner=${slug.owner}`,
    "-F",
    `name=${slug.name}`,
    "-F",
    `number=${top}`,
    "-f",
    `query=${QUEUE_PREFLIGHT_QUERY}`,
  ]);
  if (!found.ran)
    return {
      ok: false as const,
      problem: `merge queue requirement could not be read: ${found.err}`,
    };
  const parsed = recordOf(parseJson(found.out));
  const error = graphqlError(parsed?.errors);
  if (error !== undefined)
    return { ok: false as const, problem: `merge queue requirement could not be read: ${error}` };
  if (!answered(found))
    return {
      ok: false as const,
      problem: `merge queue requirement could not be read: ${messageLine(found)}`,
    };
  const reply = recordOf(recordOf(recordOf(parsed?.data)?.repository)?.pullRequest);
  if (
    reply === undefined ||
    typeof reply.baseRefName !== "string" ||
    typeof reply.isMergeQueueEnabled !== "boolean"
  )
    return { ok: false as const, problem: "merge queue requirement reply was malformed" };
  return {
    ok: true as const,
    base: reply.baseRefName,
    queueEnabled: reply.isMergeQueueEnabled,
  };
});

const autoMergeQuery = (method: AutoMergeMethod | undefined): string => {
  const declaration = method === undefined ? "" : ", $method: PullRequestMergeMethod";
  const argument = method === undefined ? "" : ", mergeMethod: $method";
  return `mutation($id:ID!,$oid:GitObjectID,$includeStack:Boolean${declaration}){enablePullRequestAutoMerge(input:{pullRequestId:$id,expectedHeadOid:$oid${argument},includeStack:$includeStack}){pullRequest{number autoMergeRequest{enabledAt mergeMethod} stackAutoMerge:autoMergeRequest(includeStack:true){enabledAt mergeMethod}}}}`;
};

const submitAutoMerge = Effect.fn("spectre.pr.submitAutoMerge")(function* (
  cwd: string,
  nodeId: string,
  sha: string,
  method: AutoMergeMethod | undefined,
  includeStack: boolean,
) {
  const args = [
    "api",
    "graphql",
    "-F",
    `id=${nodeId}`,
    "-F",
    `oid=${sha}`,
    "-F",
    `includeStack=${includeStack}`,
  ];
  if (method !== undefined) args.push("-F", `method=${method}`);
  args.push("-f", `query=${autoMergeQuery(method)}`);
  return yield* spawn(cwd, args);
});

const armedResult = (
  submitted: Run,
  scope: ReadonlyArray<number>,
  method: AutoMergeMethod | undefined,
  includeStack: boolean,
): Output => {
  if (!submitted.ran) return landFailed(submitted.err, scope);
  const parsed = recordOf(parseJson(submitted.out));
  const error = graphqlError(parsed?.errors);
  if (error !== undefined) return landFailed(error, scope);
  if (!answered(submitted)) return landFailed(messageLine(submitted), scope);
  const pullRequest = recordOf(
    recordOf(recordOf(parsed?.data)?.enablePullRequestAutoMerge)?.pullRequest,
  );
  const armed = recordOf(pullRequest?.autoMergeRequest) ?? recordOf(pullRequest?.stackAutoMerge);
  if (armed === undefined)
    return landFailed("auto-merge was not armed; GitHub returned no autoMergeRequest", scope);
  return {
    status: "armed",
    prs: [...scope],
    ...(method === undefined ? {} : { method }),
    stackScoped: includeStack,
  } satisfies Output;
};

const armReady = Effect.fn("spectre.pr.armReady")(function* (
  cwd: string,
  top: number,
  sha: string,
  input: Land,
  scope: ReadonlyArray<number>,
) {
  const pulled = yield* pullNode(cwd, top);
  if (!pulled.ok) return landFailed(pulled.problem, scope);
  const includeStack =
    pulled.stacked || input.stackNumber !== undefined || (input.prs?.length ?? 0) > 1;
  const method = input.method === undefined ? undefined : AUTO_MERGE_METHODS[input.method];
  const submitted = yield* submitAutoMerge(cwd, pulled.nodeId, sha, method, includeStack);
  return armedResult(submitted, scope, method, includeStack);
});

export const landPullRequests = Effect.fn("spectre.pr.land")(function* (cwd: string, input: Land) {
  if (input.stackNumber !== undefined && input.prs !== undefined)
    return landFailed("land takes stackNumber or prs, not both", input.prs);
  const sha = input.sha.trim();
  if (sha === "") return landFailed("sha is empty, so no merge can be verified", input.prs ?? []);

  let scope: Array<number>;
  if (input.stackNumber !== undefined) {
    const stack = yield* stackPrs(cwd, input.stackNumber);
    if (!stack.ok) return landFailed(stack.problem, input.prs ?? []);
    scope = [...stack.prs];
  } else if (input.prs !== undefined) {
    scope = [...input.prs];
    if (scope.length === 0) return landFailed("prs is empty", []);
  } else if (input.top !== undefined) {
    scope = [input.top];
  } else {
    return landFailed("land needs stackNumber, prs, or top", []);
  }

  const top = input.top ?? scope[scope.length - 1];
  if (top === undefined || !Number.isInteger(top) || top < 1)
    return landFailed("land has no target pull request", scope);
  if (!scope.includes(top)) return landFailed(`top #${top} is not in the requested scope`, scope);

  const view = yield* spawn(cwd, ["pr", "view", String(top), "--json", "number,state,headRefOid"]);
  if (!answered(view)) return landFailed(`#${top} could not be read: ${messageLine(view)}`, scope);
  const facts = recordOf(parseJson(view.out));
  if (facts === undefined || typeof facts.number !== "number" || typeof facts.state !== "string")
    return landFailed(`#${top} returned an unreadable shape`, scope);
  if (facts.state === "MERGED")
    return { status: "landed" as const, prs: [...scope], mergeCommit: "" } satisfies Output;
  if (facts.state !== "OPEN") return landFailed(`#${top} is not open, so it cannot land`, scope);
  if (typeof facts.headRefOid !== "string")
    return landFailed(`#${top} did not report headRefOid`, scope);
  if (facts.headRefOid !== sha)
    return landFailed(
      `stale-head: expected ${sha}, but #${top} head is ${facts.headRefOid}`,
      scope,
    );

  if (input.when === "ready") return yield* armReady(cwd, top, sha, input, scope);

  const queue = yield* baseMergeQueue(cwd, top);
  if (!queue.ok) return landFailed(queue.problem, scope);
  const requested = input.into ?? "default";
  let action: "direct" | "queue";
  if (requested === "queue") {
    if (!queue.queueEnabled)
      return landFailed(
        `merge queue is not enabled for #${top}'s base branch ${queue.base}, so into: "queue" has no queue to join`,
        scope,
      );
    action = "queue";
  } else if (requested === "direct") {
    if (queue.queueEnabled)
      return landFailed(
        `#${top}'s base branch ${queue.base} requires a merge queue, so into: "direct" is refused; land into the queue`,
        scope,
      );
    action = "direct";
  } else {
    action = queue.queueEnabled ? "queue" : "direct";
  }

  const body: Record<string, unknown> = { sha };
  body.merge_action = action === "queue" ? "merge_queue" : "direct_merge";
  if (action === "direct" && input.method !== undefined) body.merge_method = input.method;

  const submitted = yield* apiSend(
    cwd,
    "PUT",
    `repos/{owner}/{repo}/pulls/${top}/merge-async`,
    body,
  );
  if (!submitted.ran) return landFailed(submitted.err, scope);
  if (submitted.code === 404) {
    if (
      scope.length === 1 &&
      input.stackNumber === undefined &&
      input.into === "direct" &&
      input.method !== undefined
    ) {
      const fallback = yield* spawn(cwd, ["pr", "merge", String(top), `--${input.method}`]);
      if (answered(fallback))
        return { status: "landed" as const, prs: [...scope], mergeCommit: "" };
      return landFailed(messageLine(fallback), scope);
    }
    return landFailed("async merge is not available for this target", scope);
  }
  return parseResult(submitted, scope);
});

export const landStatus = Effect.fn("spectre.pr.landStatus")(function* (
  cwd: string,
  input: LandStatus,
) {
  const uuid = input.uuid.trim();
  if (!/^[0-9a-fA-F-]+$/.test(uuid) || uuid === "")
    return landFailed("uuid is not a safe merge-async UUID", [input.pr], uuid);
  const found = yield* apiGet(cwd, `repos/{owner}/{repo}/pulls/${input.pr}/merge-async/${uuid}`);
  if (!found.ran) return landFailed(found.err, [input.pr], uuid);
  if (found.code === 404)
    return {
      status: "land-expired",
      prs: [input.pr],
      problems: "async merge result not found or older than 24 hours; re-read pull request state",
    } satisfies Output;
  if (found.code !== 200) return parseResult(found, [input.pr], uuid);
  return parseResult(found, [input.pr], uuid);
});
