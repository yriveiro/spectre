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
import type { Output, StackAction } from "./fields";

type PrFacts = {
  readonly number: number;
  readonly state: string;
  readonly baseRefName: string;
  readonly headRefName: string;
};

type StackReply = {
  readonly number: number;
  readonly base: string;
  readonly prs: ReadonlyArray<number>;
  readonly url: string;
};

const stackFailed = (problems: string, prs: ReadonlyArray<number>, stack?: number): Output => ({
  status: "stack-failed",
  problems,
  prs: [...prs],
  ...(stack === undefined ? {} : { stack }),
});

const readFacts = (cwd: string, number: number) =>
  Effect.gen(function* () {
    const found = yield* spawn(cwd, [
      "pr",
      "view",
      String(number),
      "--json",
      "number,state,baseRefName,headRefName,isDraft",
    ]);
    if (!answered(found))
      return { ok: false as const, problem: `#${number}: ${messageLine(found)}` };
    const row = recordOf(parseJson(found.out));
    if (
      row === undefined ||
      typeof row.number !== "number" ||
      row.number !== number ||
      typeof row.state !== "string" ||
      typeof row.baseRefName !== "string" ||
      typeof row.headRefName !== "string"
    )
      return { ok: false as const, problem: `#${number}: gh pr view returned an unreadable shape` };
    return {
      ok: true as const,
      facts: {
        number: row.number,
        state: row.state,
        baseRefName: row.baseRefName,
        headRefName: row.headRefName,
      } satisfies PrFacts,
    };
  });

const parseStack = (run: Run): { ok: true; stack: StackReply } | { ok: false; problem: string } => {
  if (!run.ran) return { ok: false, problem: run.err.split("\n")[0] ?? "gh api failed" };
  if (run.code !== 0) return { ok: false, problem: messageLine(run) };
  const body = recordOf(parseJson(run.out));
  const base = recordOf(body?.base);
  const rows = body?.pull_requests;
  if (
    body === undefined ||
    typeof body.number !== "number" ||
    !Number.isInteger(body.number) ||
    base === undefined ||
    typeof base.ref !== "string" ||
    !Array.isArray(rows)
  )
    return { ok: false, problem: "stack reply was malformed" };
  const prs: Array<number> = [];
  for (const one of rows) {
    const row = recordOf(one);
    if (row === undefined || typeof row.number !== "number" || !Number.isInteger(row.number))
      return { ok: false, problem: "stack pull requests were malformed" };
    prs.push(row.number);
  }
  return {
    ok: true,
    stack: {
      number: body.number,
      base: base.ref,
      prs,
      url: typeof body.url === "string" ? body.url : "",
    },
  };
};

const readCurrentStack = (cwd: string, number: number) =>
  Effect.gen(function* () {
    const found = yield* apiGet(cwd, `repos/{owner}/{repo}/stacks/${number}`);
    return parseStack(found);
  });

export const stackPullRequests = Effect.fn("spectre.pr.stack")(function* (
  cwd: string,
  input: StackAction,
) {
  const asked = [...input.prs];
  if (asked.length < 2 || asked.length > 100)
    return stackFailed("prs needs 2 to 100 pull request numbers", asked, input.stackNumber);
  if (new Set(asked).size !== asked.length)
    return stackFailed("prs contains duplicate pull request numbers", asked, input.stackNumber);

  const facts: Array<PrFacts> = [];
  for (const number of asked) {
    const read = yield* readFacts(cwd, number);
    if (!read.ok) return stackFailed(read.problem, asked, input.stackNumber);
    if (read.facts.state !== "OPEN")
      return stackFailed(
        `#${number} is not open, so it cannot join a stack`,
        asked,
        input.stackNumber,
      );
    facts.push(read.facts);
  }

  for (let index = 1; index < facts.length; index += 1) {
    const lower = facts[index - 1];
    const upper = facts[index];
    if (lower === undefined || upper === undefined) continue;
    if (upper.baseRefName !== lower.headRefName)
      return stackFailed(
        `#${upper.number} targets ${upper.baseRefName}, but #${lower.number} has head ${lower.headRefName}`,
        asked,
        input.stackNumber,
      );
  }

  const membership = yield* apiGet(cwd, `repos/{owner}/{repo}/stacks?pull_request=${asked[0]}`);
  if (!membership.ran) return stackFailed(membership.err, asked, input.stackNumber);
  if (membership.code === 404)
    return stackFailed(
      "stacked pull requests are not available on this host or repository (404), so nothing was linked",
      asked,
      input.stackNumber,
    );
  const membershipBody = membership.code === 0 ? parseJson(membership.out) : [];
  const existingList = Array.isArray(membershipBody) ? membershipBody : [];
  const existingNumber = recordOf(existingList[0])?.number;
  const existingStackNumber =
    typeof existingNumber === "number" && Number.isInteger(existingNumber)
      ? existingNumber
      : undefined;
  const targetStackNumber = input.stackNumber ?? existingStackNumber;

  if (targetStackNumber !== undefined) {
    const current = yield* readCurrentStack(cwd, targetStackNumber);
    if (!current.ok) return stackFailed(current.problem, asked, targetStackNumber);
    if (
      current.stack.prs.length === asked.length &&
      current.stack.prs.every((number, index) => number === asked[index])
    )
      return {
        status: "stacked",
        stack: current.stack.number,
        base: current.stack.base,
        prs: [...current.stack.prs],
        changed: false,
        url: current.stack.url,
      } satisfies Output;
    if (
      asked.length < current.stack.prs.length ||
      !current.stack.prs.every((number, index) => number === asked[index])
    )
      return stackFailed(
        `requested order would reorder or remove stack #${targetStackNumber}; current order is ${current.stack.prs.join(", ")}`,
        asked,
        targetStackNumber,
      );
    const delta = asked.slice(current.stack.prs.length);
    const added = yield* apiSend(
      cwd,
      "POST",
      `repos/{owner}/{repo}/stacks/${targetStackNumber}/add`,
      {
        pull_requests: delta,
      },
    );
    if (!answered(added)) return stackFailed(messageLine(added), asked, targetStackNumber);
    const verify = yield* readCurrentStack(cwd, targetStackNumber);
    if (!verify.ok) return stackFailed(verify.problem, asked, targetStackNumber);
    if (
      verify.stack.prs.length !== asked.length ||
      !verify.stack.prs.every((number, index) => number === asked[index])
    )
      return stackFailed(
        "stack add did not read back the requested order",
        asked,
        targetStackNumber,
      );
    return {
      status: "stacked",
      stack: verify.stack.number,
      base: verify.stack.base,
      prs: [...verify.stack.prs],
      changed: true,
      url: verify.stack.url,
    } satisfies Output;
  }

  const created = yield* apiSend(cwd, "POST", "repos/{owner}/{repo}/stacks", {
    pull_requests: asked,
  });
  if (!answered(created)) return stackFailed(messageLine(created), asked, input.stackNumber);
  const verified = parseStack(created);
  if (!verified.ok) return stackFailed(verified.problem, asked, input.stackNumber);
  if (
    verified.stack.prs.length !== asked.length ||
    !verified.stack.prs.every((number, index) => number === asked[index])
  )
    return stackFailed(
      "stack create did not return the requested order",
      asked,
      verified.stack.number,
    );
  return {
    status: "stacked",
    stack: verified.stack.number,
    base: verified.stack.base,
    prs: [...verified.stack.prs],
    changed: true,
    url: verified.stack.url,
  } satisfies Output;
});
