import { basename, dirname, join } from "node:path";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";
import { Process } from "#tools/process";

export type Result =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

/**
 * `Bun.spawn` throws `ENOENT` from `posix_spawn` for a `cwd` that is not there, rather
 * than exiting non-zero. Measured on Bun 1.4.2. A collected worktree is a state this
 * tool exists to reason about, so it is an answer here and not an exception.
 */
export const git = Effect.fn("worktrees.read.git")(function* (
  cwd: string,
  args: ReadonlyArray<string>,
) {
  const process = yield* Process;
  const ran = yield* Effect.result(process.run({ command: "git", args, cwd }));
  if (ran._tag === "Failure") return { ran: false as const, err: `${cwd}: ${ran.failure.message}` };
  return {
    ran: true as const,
    out: ran.success.out.trim(),
    err: ran.success.err.trim(),
    code: ran.success.code,
  };
});

/**
 * A command that ran and failed is not a command that answered. `git status` on an
 * unreadable worktree exits 128 with an empty stdout, which is the exact shape of a
 * clean tree. Exported because three modules need it and one copy of a safety property
 * is a property.
 */
export const answered = (result: Result): result is Extract<Result, { readonly ran: true }> =>
  result.ran && result.code === 0;

export const isAncestor = Effect.fn("worktrees.read.isAncestor")(function* (
  cwd: string,
  commit: string,
  base: string,
) {
  const result = yield* git(cwd, ["merge-base", "--is-ancestor", commit, base]);
  return answered(result) ? true : result.ran ? false : undefined;
});

export interface ListedWorktree {
  readonly directory: string;
  readonly branch?: string;
  readonly head?: string;
  readonly bare?: boolean;
  readonly trunk?: boolean;
}

const parse = (porcelain: string): ReadonlyArray<ListedWorktree> => {
  const found: Array<ListedWorktree> = [];
  let current: { directory: string; branch?: string; head?: string; bare?: boolean } | undefined;
  let head = "";

  const flush = () => {
    if (current !== undefined) found.push({ ...current, ...(head === "" ? {} : { head }) });
    current = undefined;
    head = "";
  };

  for (const line of porcelain.split("\n")) {
    if (line === "") {
      flush();
      continue;
    }
    if (line.startsWith("worktree ")) {
      flush();
      current = { directory: line.slice("worktree ".length).trim() };
    } else if (current === undefined) continue;
    else if (line.startsWith("HEAD ")) head = line.slice("HEAD ".length).trim();
    else if (line === "bare") current.bare = true;
    else if (line.startsWith("branch refs/heads/"))
      current.branch = line.slice("branch refs/heads/".length).trim();
  }
  flush();

  return found;
};

export type Listing =
  | { readonly kind: "listed"; readonly rows: ReadonlyArray<ListedWorktree> }
  | { readonly kind: "no-repository"; readonly why: string };

export const listed = Effect.fn("worktrees.read.listed")(function* (cwd: string) {
  const result = yield* git(cwd, ["worktree", "list", "--porcelain"]);
  if (!result.ran) return { kind: "no-repository" as const, why: result.err };
  if (result.code !== 0)
    return {
      kind: "no-repository" as const,
      why: result.err || `git worktree list exited ${result.code}`,
    };

  const rows = parse(result.out);
  // `origin/HEAD` is git's own answer to which branch the remote considers the trunk,
  // and it is the only one that survives a project calling it something else. A
  // repository with no remote exits non-zero here, and then nothing is marked rather
  // than a guess being promoted to the trunk.
  const remote = yield* git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!answered(remote)) return { kind: "listed" as const, rows };
  const branch = remote.out.startsWith("origin/") ? remote.out.slice("origin/".length) : remote.out;
  return {
    kind: "listed" as const,
    rows: rows.map((one) => (one.branch === branch ? { ...one, trunk: true } : one)),
  };
});

/**
 * The one row the guards treat as the trunk. `trunk` is `origin/HEAD`'s answer, and
 * the two names after it are the convention git itself falls back to. The last line is
 * an ordinary repository with no remote: its single checkout is the trunk by being the
 * only non-bare row, which is how a `develop`-default or `trunk`-named project works.
 */
export const trunkOf = (rows: ReadonlyArray<ListedWorktree>): ListedWorktree | undefined =>
  rows.find((one) => one.trunk === true) ??
  rows.find((one) => one.branch === "main") ??
  rows.find((one) => one.branch === "master") ??
  rows.find((one) => one.bare !== true);

export const bareOf = (rows: ReadonlyArray<ListedWorktree>) =>
  rows.find((one) => one.bare === true)?.directory;

export const toplevel = Effect.fn("worktrees.read.toplevel")(function* (directory: string) {
  const result = yield* git(directory, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
  return answered(result) && result.out !== "" ? result.out : undefined;
});

export const rootFor = (repository: string): AbsolutePath => {
  const base = basename(repository) || "project";
  return AbsolutePath.make(join(dirname(repository), `${base}-worktrees`));
};

export const branchExists = Effect.fn("worktrees.read.branchExists")(function* (
  cwd: string,
  branch: string,
) {
  return answered(yield* git(cwd, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]));
});

export const resolves = Effect.fn("worktrees.read.resolves")(function* (cwd: string, ref: string) {
  return answered(yield* git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]));
});

export const firstResolving = Effect.fn("worktrees.read.firstResolving")(function* (
  cwd: string,
  candidates: ReadonlyArray<string>,
) {
  for (const one of candidates) {
    if (yield* resolves(cwd, one)) return one;
  }
  return undefined;
});

/**
 * Both are sums rather than `string | undefined`, because a git that ran and failed
 * prints its argument back: `rev-parse HEAD` in a repository with no commits exits 128
 * and prints `HEAD` on stdout, which is indistinguishable from a detached HEAD and
 * from a commit that happens to be named `HEAD`. Measured on this machine.
 */
export type Rev =
  | { readonly kind: "read"; readonly value: string }
  | { readonly kind: "unreadable"; readonly why: string };

const rev = Effect.fn("worktrees.read.rev")(function* (cwd: string, args: ReadonlyArray<string>) {
  const result = yield* git(cwd, args);
  if (!result.ran) return { kind: "unreadable" as const, why: result.err };
  if (result.code === 0) return { kind: "read" as const, value: result.out };
  return { kind: "unreadable" as const, why: result.err || `git exited ${result.code}` };
});

export const head = (cwd: string) => rev(cwd, ["rev-parse", "HEAD"]);

/**
 * The commit a ref names. A worktree is cut from `base`, so `base` is what its
 * head has to equal. Reading the calling checkout's HEAD instead reports a
 * mismatch for every worktree cut anywhere but HEAD.
 */
export const commitOf = (cwd: string, ref: string) => rev(cwd, ["rev-parse", ref]);

export const currentBranch = (cwd: string) => rev(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);

/**
 * The branch a ref names, in the one spelling a consumer will accept.
 *
 * `rev-parse --symbolic-full-name` follows a symbolic ref to the branch behind
 * it, so `origin/HEAD` answers `refs/remotes/origin/main`. That indirection is
 * the point: OpenCode's review-base lookup refuses a creation hint naming
 * `HEAD` or anything ending in `/HEAD`, and a worktree cut from `origin/HEAD`
 * is exactly the case that produces the spelling it refuses.
 *
 * A ref that does not resolve exits 128 with empty stdout, the same shape as a
 * clean answer, so this answers nothing rather than forwarding it.
 */
export const concreteRef = Effect.fn("worktrees.read.concreteRef")(function* (
  cwd: string,
  ref: string,
) {
  const got = yield* git(cwd, [
    "rev-parse",
    "--symbolic-full-name",
    "--verify",
    "--end-of-options",
    ref,
  ]);
  if (!answered(got)) return undefined;
  const name = got.out.trim();
  return /^refs\/(heads|remotes)\/.+/.test(name) ? name : undefined;
});

/**
 * The one mutating git command the host does not provide: its create runs
 * `git worktree add --detach` (`packages/core/src/git.ts` at v2.5.1) and carries no
 * branch, so a worktree on a branch is two steps and this is the second.
 *
 * `from` is the base the worktree was cut from, and it becomes the start point
 * so the new branch's reflog names it. Switching off the detached HEAD with no
 * start point records `branch: Created from HEAD`, and `HEAD` names no branch:
 * the review-base lookup rejects that hint, falls through to the default
 * branch, and only answers there when the worktree is itself on the default
 * branch. Every worktree this tool opens is on its own branch, so the base is
 * unrecoverable and the diff viewer asks for one on every open.
 *
 * A base that does not resolve to a branch is not worth failing over, so this
 * falls back to switching off HEAD and the worktree is created exactly as
 * before. What is lost is the reflog provenance, not the worktree.
 */
export const attachBranch = Effect.fn("worktrees.read.attachBranch")(function* (
  cwd: string,
  branch: string,
  from?: string,
) {
  const start = from === undefined ? undefined : yield* concreteRef(cwd, from);
  return yield* git(
    cwd,
    start === undefined ? ["switch", "-c", branch] : ["switch", "-c", branch, start],
  );
});

/**
 * The second step when the branch is already there. `-c` would fail with "branch
 * already exists", so this drops the flag: the worktree lands detached either way, and
 * both of these are what put a name on it.
 */
export const takeBranch = (cwd: string, branch: string) => git(cwd, ["switch", branch]);

export const detachHead = (cwd: string, target: string) =>
  git(cwd, ["checkout", "--detach", target]);

export const statusPorcelain = (cwd: string) => git(cwd, ["status", "--porcelain", "-uall"]);

export const isWorktree = Effect.fn("worktrees.read.isWorktree")(function* (directory: string) {
  return answered(yield* git(directory, ["rev-parse", "--git-dir"]));
});

export type PullRequests =
  | { readonly ok: true; readonly prs: ReadonlyArray<PullRequest> }
  | { readonly ok: false; readonly reason: string };

const PullRequestRow = Schema.Struct({
  number: Schema.Number,
  state: Schema.String,
  headRefName: Schema.String,
});

export type PullRequest = typeof PullRequestRow.Type;

/**
 * `gh` needs a remote to resolve a repository, so its ways of failing are different
 * facts. Collapsing them sends the reader after the wrong problem: an unauthenticated
 * `gh` and a repository with no remote look identical from outside.
 */
export const pullRequests = Effect.fn("worktrees.read.pullRequests")(function* (cwd: string) {
  if (Bun.which("gh") === null) return { ok: false as const, reason: "`gh` is not on PATH" };

  const process = yield* Process;
  const ran = yield* Effect.result(
    process.run({
      command: "gh",
      args: [
        "pr",
        "list",
        "--author",
        "@me",
        "--state",
        "all",
        "--limit",
        "1000",
        "--json",
        "number,state,headRefName",
      ],
      cwd,
    }),
  );
  if (ran._tag === "Failure")
    return {
      ok: false as const,
      reason: `\`gh pr list\` could not run: ${ran.failure.message}`,
    };

  if (ran.success.code !== 0) {
    const first = ran.success.err.split("\n").find((line) => line.trim() !== "");
    return {
      ok: false as const,
      reason: `\`gh pr list\` failed: ${first === undefined ? `exit ${ran.success.code}, no message` : first.trim()}`,
    };
  }

  const parsed = yield* Effect.result(
    Effect.try({
      try: (): unknown => JSON.parse(ran.success.out === "" ? "[]" : ran.success.out),
      catch: (cause) => cause,
    }),
  );
  if (parsed._tag === "Failure")
    return { ok: false as const, reason: "`gh pr list` returned output that is not JSON" };

  const decoded = yield* Effect.result(
    Schema.decodeUnknownEffect(Schema.Array(PullRequestRow))(parsed.success),
  );
  if (decoded._tag === "Failure")
    return { ok: false as const, reason: "`gh pr list` returned JSON that is not a list" };

  return { ok: true as const, prs: decoded.success };
});

export type DependencyStack = {
  readonly number: number;
  readonly position: number;
  readonly size: number;
  readonly base: string;
};

export type Dependency =
  | {
      readonly kind: "merged";
      readonly given: string | number;
      readonly branch: string;
      readonly number: number | undefined;
      readonly stack?: DependencyStack;
    }
  | {
      readonly kind: "unmerged";
      readonly given: string | number;
      readonly branch: string;
      readonly number: number | undefined;
      readonly closed: boolean;
      readonly stack?: DependencyStack;
      readonly queued?: boolean;
    }
  | { readonly kind: "missing"; readonly given: string | number; readonly why: string };

const STACK_QUERY = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){stack{number size baseRefName} stackEntry{position} isInMergeQueue}}}`;

const dependencyContext = Effect.fn("worktrees.read.dependencyContext")(function* (
  cwd: string,
  number: number,
  url: unknown,
) {
  if (typeof url !== "string") return {};
  const matched = /github\.com\/([^/]+)\/([^/]+)\/pull\//.exec(url);
  if (matched === null) return {};
  const owner = matched[1];
  const name = matched[2];
  if (owner === undefined || name === undefined) return {};
  const found = yield* ghRun(cwd, [
    "api",
    "graphql",
    "-F",
    `owner=${owner}`,
    "-F",
    `name=${name}`,
    "-F",
    `number=${number}`,
    "-f",
    `query=${STACK_QUERY}`,
  ]);
  if (!answered(found)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(found.out);
  } catch {
    return {};
  }
  const pr = (
    parsed as {
      data?: { repository?: { pullRequest?: Record<string, unknown> } };
    }
  ).data?.repository?.pullRequest;
  if (pr === undefined || pr === null || typeof pr !== "object") return {};
  const stack = pr.stack;
  const entry = pr.stackEntry;
  let placement: DependencyStack | undefined;
  if (stack !== null && typeof stack === "object" && !Array.isArray(stack)) {
    const stackRow = stack as Record<string, unknown>;
    const entryRow =
      entry !== null && typeof entry === "object" && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : undefined;
    if (
      typeof stackRow.number === "number" &&
      Number.isInteger(stackRow.number) &&
      typeof stackRow.size === "number" &&
      Number.isInteger(stackRow.size) &&
      typeof stackRow.baseRefName === "string" &&
      typeof entryRow?.position === "number" &&
      Number.isInteger(entryRow.position)
    )
      placement = {
        number: stackRow.number,
        position: entryRow.position,
        size: stackRow.size,
        base: stackRow.baseRefName,
      };
  }
  return {
    ...(placement === undefined ? {} : { stack: placement }),
    ...(pr.isInMergeQueue === true ? { queued: true } : {}),
  };
});

const ghRun = Effect.fn("worktrees.read.gh")(function* (cwd: string, args: ReadonlyArray<string>) {
  const process = yield* Process;
  const ran = yield* Effect.result(process.run({ command: "gh", args, cwd }));
  if (ran._tag === "Failure") return { ran: false as const, err: ran.failure.message };
  return {
    ran: true as const,
    out: ran.success.out.trim(),
    err: ran.success.err.trim(),
    code: ran.success.code,
  };
});

const missingDependency = (given: string | number, why: string): Dependency => ({
  kind: "missing",
  given,
  why,
});

export const dependencyOf = Effect.fn("worktrees.read.dependency")(function* (
  cwd: string,
  given: string | number,
) {
  if (typeof given === "number") {
    const process = yield* Process;
    if (!(yield* process.available("gh")))
      return missingDependency(given, "`gh` is not on PATH, so the pull request cannot be read");
    const view = yield* ghRun(cwd, [
      "pr",
      "view",
      String(given),
      "--json",
      "number,state,headRefName,url",
    ]);
    if (!answered(view)) {
      const first = view.err.split("\n").find((line) => line.trim() !== "");
      return missingDependency(
        given,
        `\`gh pr view ${given}\` failed: ${first?.trim() ?? view.err}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(view.out);
    } catch {
      return missingDependency(given, "`gh pr view` returned output that is not JSON");
    }
    const row = parsed as Record<string, unknown> | null;
    if (
      row === null ||
      typeof row !== "object" ||
      typeof row.state !== "string" ||
      typeof row.headRefName !== "string"
    )
      return missingDependency(
        given,
        "`gh pr view` returned a pull request this tool does not accept",
      );
    const context = yield* dependencyContext(cwd, given, row.url);
    if (row.state === "MERGED")
      return {
        kind: "merged" as const,
        given,
        branch: row.headRefName,
        number: given,
        ...(context.stack === undefined ? {} : { stack: context.stack }),
      };
    if (row.state === "OPEN")
      return {
        kind: "unmerged" as const,
        given,
        branch: row.headRefName,
        number: given,
        closed: false,
        ...(context.stack === undefined ? {} : { stack: context.stack }),
        ...(context.queued === undefined ? {} : { queued: context.queued }),
      };
    if (row.state === "CLOSED")
      return {
        kind: "unmerged" as const,
        given,
        branch: row.headRefName,
        number: given,
        closed: true,
        ...(context.stack === undefined ? {} : { stack: context.stack }),
        ...(context.queued === undefined ? {} : { queued: context.queued }),
      };
    return missingDependency(given, `\`gh pr view ${given}\` reported unknown state ${row.state}`);
  }

  const listed = yield* pullRequests(cwd);
  if (listed.ok) {
    const matches = listed.prs.filter((one) => one.headRefName === given);
    const open = matches.find((one) => one.state === "OPEN");
    if (open !== undefined)
      return {
        kind: "unmerged" as const,
        given,
        branch: given,
        number: open.number,
        closed: false,
      };
    const merged = matches.find((one) => one.state === "MERGED");
    if (merged !== undefined)
      return { kind: "merged" as const, given, branch: given, number: merged.number };
    const closed = matches.find((one) => one.state === "CLOSED");
    if (closed !== undefined)
      return {
        kind: "unmerged" as const,
        given,
        branch: given,
        number: closed.number,
        closed: true,
      };
  }
  const exists = (yield* branchExists(cwd, given)) || (yield* resolves(cwd, `origin/${given}`));
  if (exists)
    return { kind: "unmerged" as const, given, branch: given, number: undefined, closed: false };
  return missingDependency(
    given,
    listed.ok
      ? "no pull request and no branch with that name"
      : `no branch with that name locally or on origin, and pull requests could not be listed (${listed.reason})`,
  );
});

const bareRef = (ref: string): string => {
  if (ref.startsWith("refs/heads/")) return ref.slice("refs/heads/".length);
  if (ref.startsWith("origin/")) return ref.slice("origin/".length);
  return ref;
};

export const stacksOn = Effect.fn("worktrees.read.stacksOn")(function* (
  cwd: string,
  base: string | undefined,
  branch: string,
) {
  if (base === undefined) return false;
  if (bareRef(base) === branch) return true;
  const depRef = (yield* resolves(cwd, branch))
    ? branch
    : (yield* resolves(cwd, `origin/${branch}`))
      ? `origin/${branch}`
      : undefined;
  if (depRef === undefined) return false;
  const depCommit = yield* commitOf(cwd, depRef);
  const baseCommit = yield* commitOf(cwd, base);
  if (depCommit.kind !== "read" || baseCommit.kind !== "read") return false;
  return (yield* isAncestor(cwd, depCommit.value, baseCommit.value)) === true;
});

/**
 * `Worktree.OperationError` carries `forceRequired`, which the host computes by
 * matching git's own refusal text (`packages/core/src/git.ts` at v2.5.1). A boolean
 * that names the guard is worth more than a stringified unknown.
 */
export const hostRefusal = (cause: unknown): { message: string; forceRequired: boolean } => {
  const decoded = Schema.decodeUnknownOption(
    Schema.Struct({ message: Schema.String, forceRequired: Schema.optional(Schema.Boolean) }),
  )(cause);
  if (decoded._tag === "None") return { message: String(cause), forceRequired: false };
  return { message: decoded.value.message, forceRequired: decoded.value.forceRequired === true };
};
