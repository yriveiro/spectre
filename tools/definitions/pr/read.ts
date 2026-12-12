import { Effect } from "effect";
import { Process } from "#tools/process";
import type { Finding } from "./fields";

export type Run =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

const spawn = Effect.fn("spectre.pr.spawn")(function* (
  cwd: string,
  program: string,
  args: ReadonlyArray<string>,
  stdin?: string,
) {
  const process = yield* Process;
  const ran = yield* Effect.result(
    process.run({
      command: program,
      args,
      cwd,
      env: { ...Bun.env, GIT_TERMINAL_PROMPT: "0" },
      ...(stdin === undefined ? {} : { stdin }),
    }),
  );
  if (ran._tag === "Failure") return { ran: false as const, err: ran.failure.message };
  return {
    ran: true as const,
    out: ran.success.out.trim(),
    err: ran.success.err.trim(),
    code: ran.success.code,
  };
});

const answered = (run: Run): run is Extract<Run, { readonly ran: true }> =>
  run.ran && run.code === 0;

const why = (run: Run) =>
  !run.ran ? run.err : run.err === "" ? `exited ${run.code} with no message` : run.err;

const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export const branchOk = (one: string): boolean => BRANCH.test(one) && !one.includes("..");

export type Facts =
  | {
      readonly ok: true;
      readonly branch: string;
      readonly base: string;
      readonly upstream?: string;
      readonly ahead: number;
    }
  | { readonly ok: false; readonly problems: string };

const DEFAULT_BRANCH = "main";

const branchOf = Effect.fn("spectre.pr.read.branch")(function* (cwd: string) {
  const named = yield* spawn(cwd, "git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (!answered(named))
    return {
      kind: "unreadable" as const,
      why: `${cwd} is not a git repository, or has no commit yet`,
    };
  if (named.out === "" || named.out === "HEAD")
    return {
      kind: "unreadable" as const,
      why: `${cwd} is on a detached HEAD, so no branch names this pull request`,
    };
  return { kind: "named" as const, branch: named.out };
});

const remoteOf = Effect.fn("spectre.pr.read.remote")(function* (cwd: string, branch: string) {
  const remote = yield* spawn(cwd, "git", ["config", "--get", `branch.${branch}.remote`]);
  return answered(remote) && remote.out !== "" ? remote.out : undefined;
});

const aheadOf = Effect.fn("spectre.pr.read.ahead")(function* (
  cwd: string,
  branch: string,
  upstream: string | undefined,
) {
  if (upstream === undefined) return Number.NaN;
  const counted = yield* spawn(cwd, "git", ["rev-list", "--count", `${upstream}/${branch}..HEAD`]);
  return answered(counted) ? Number(counted.out) : Number.NaN;
});

const baseOf = Effect.fn("spectre.pr.read.base")(function* (cwd: string, base: string | undefined) {
  if (base !== undefined) return base;
  const found = yield* spawn(cwd, "gh", [
    "repo",
    "view",
    "--json",
    "defaultBranchRef",
    "-q",
    ".defaultBranchRef.name",
  ]);
  return answered(found) && found.out !== "" ? found.out : DEFAULT_BRANCH;
});

export const read = Effect.fn("spectre.pr.read.facts")(function* (cwd: string, base?: string) {
  const process = yield* Process;
  if (!(yield* process.available("gh")))
    return { ok: false as const, problems: "`gh` is not on PATH" };

  const named = yield* branchOf(cwd);
  if (named.kind !== "named") return { ok: false as const, problems: named.why };

  if (base !== undefined && !branchOk(base))
    return {
      ok: false as const,
      problems: `\`base\` is not a branch name this tool will pass to git: ${base}`,
    };

  const [[upstream, ahead], target] = yield* Effect.all(
    [
      Effect.gen(function* () {
        const foundUpstream = yield* remoteOf(cwd, named.branch);
        const count = yield* aheadOf(cwd, named.branch, foundUpstream);
        return [foundUpstream, count] as const;
      }),
      baseOf(cwd, base),
    ],
    { concurrency: "unbounded" },
  );

  return {
    ok: true as const,
    branch: named.branch,
    base: target,
    ahead,
    ...(upstream === undefined ? {} : { upstream }),
  };
});

const SIGNING_ERROR = /gpg failed to sign|signing failed|secret key not available|No pinentry/i;

export const commitChanges = Effect.fn("spectre.pr.read.commit")(function* (
  cwd: string,
  commitMessage: string,
  files: ReadonlyArray<string>,
) {
  const [headMsg, dirty] = yield* Effect.all(
    [
      spawn(cwd, "git", ["log", "-1", "--format=%B", "HEAD"]),
      spawn(cwd, "git", ["status", "--porcelain", "--", ...files]),
    ],
    { concurrency: "unbounded" },
  );

  if (
    answered(headMsg) &&
    answered(dirty) &&
    headMsg.out.trim() === commitMessage.trim() &&
    dirty.out === ""
  ) {
    return { ok: true as const, committed: false };
  }

  const added = yield* spawn(cwd, "git", ["add", "--", ...files]);
  if (!answered(added))
    return { ok: false as const, problems: `\`git add\` failed: ${why(added)}` };

  const staged = yield* spawn(cwd, "git", ["diff", "--cached", "--name-only"]);
  if (answered(staged) && staged.out === "")
    return {
      ok: false as const,
      problems: "nothing is staged after `git add --`: none of `commit.files` had changes",
    };

  const committed = yield* spawn(cwd, "git", ["commit", "-m", commitMessage]);
  if (answered(committed)) return { ok: true as const, committed: true };

  const detail = why(committed);
  if (SIGNING_ERROR.test(detail))
    return {
      ok: false as const,
      problems: `\`git commit\` signing failed (${detail}). Call \`yubikey_unlock\` once to cache your PIN in gpg-agent, then re-run \`tools.spectre.pr\`.`,
    };
  return { ok: false as const, problems: `\`git commit\` failed: ${detail}` };
});

export const needsPush = (facts: Extract<Facts, { readonly ok: true }>) =>
  facts.upstream === undefined || Number.isNaN(facts.ahead) || facts.ahead > 0;

type SshRemote = { readonly host: string; readonly prefix: string };

export const sshRemoteHost = (remoteUrl: string): SshRemote | undefined => {
  const trimmed = remoteUrl.trim();
  const sshProto = /^ssh:\/\/(?:[^@/\s]+@)?([A-Za-z0-9.-]+)\//.exec(trimmed);
  if (sshProto?.[1] !== undefined) return { host: sshProto[1], prefix: sshProto[0] };

  if (trimmed.includes("://")) return undefined;
  const scp = /^([A-Za-z0-9._-]+@([A-Za-z0-9.-]+):)/.exec(trimmed);
  if (scp?.[1] !== undefined && scp[2] !== undefined) return { host: scp[2], prefix: scp[1] };
  return undefined;
};

const SSH_AUTH_REFUSAL =
  /Permission denied \(publickey\)|signing failed for [A-Z0-9-]+-SK|agent refused operation|Could not read from remote repository/i;

export const push = Effect.fn("spectre.pr.read.push")(function* (
  cwd: string,
  facts: Extract<Facts, { readonly ok: true }>,
) {
  if (!needsPush(facts)) return { pushed: false, problems: "" };

  const remoteName = facts.upstream ?? "origin";
  const args =
    facts.upstream === undefined
      ? ["push", "--set-upstream", "origin", `HEAD:refs/heads/${facts.branch}`]
      : ["push", facts.upstream, `HEAD:refs/heads/${facts.branch}`];

  const result = yield* spawn(cwd, "git", args);
  if (answered(result)) return { pushed: true, problems: "" };

  const firstProblem = why(result);
  if (SSH_AUTH_REFUSAL.test(firstProblem)) {
    const urlRun = yield* spawn(cwd, "git", ["remote", "get-url", remoteName]);
    const ssh = answered(urlRun) ? sshRemoteHost(urlRun.out) : undefined;
    if (ssh !== undefined) {
      const auth = yield* spawn(cwd, "gh", ["auth", "status", "--hostname", ssh.host]);
      if (answered(auth)) {
        const retry = yield* spawn(cwd, "git", [
          "-c",
          `url.https://${ssh.host}/.insteadOf=${ssh.prefix}`,
          "-c",
          `credential.https://${ssh.host}.helper=!gh auth git-credential`,
          ...args,
        ]);
        if (answered(retry)) return { pushed: true, problems: "" };
      }
    }
  }

  return { pushed: false, problems: `\`git push\` was refused: ${firstProblem}` };
});

export type Existing =
  | {
      readonly kind: "open";
      readonly number: number;
      readonly title: string;
      readonly body: string;
    }
  | { readonly kind: "none" }
  | { readonly kind: "unreadable"; readonly problems: string };

type Row = { readonly number?: unknown; readonly title?: unknown; readonly body?: unknown };

export const openPullRequest = Effect.fn("spectre.pr.read.open")(function* (
  cwd: string,
  branch: string,
) {
  const found = yield* spawn(cwd, "gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--state",
    "open",
    "--limit",
    "1",
    "--json",
    "number,title,body",
  ]);
  if (!answered(found))
    return { kind: "unreadable" as const, problems: `\`gh pr list\` failed: ${why(found)}` };

  let parsed: unknown;
  try {
    parsed = JSON.parse(found.out === "" ? "[]" : found.out);
  } catch {
    return {
      kind: "unreadable" as const,
      problems: "`gh pr list` returned output that is not JSON",
    };
  }
  if (!Array.isArray(parsed))
    return {
      kind: "unreadable" as const,
      problems: "`gh pr list` returned JSON that is not a list",
    };

  const first = parsed[0] as Row | undefined;
  if (first === undefined) return { kind: "none" as const };
  if (typeof first.number !== "number")
    return { kind: "unreadable" as const, problems: "`gh pr list` returned a row with no number" };

  return {
    kind: "open" as const,
    number: first.number,
    title: typeof first.title === "string" ? first.title : "",
    body: typeof first.body === "string" ? first.body : "",
  };
});

export type Draft = { readonly title: string; readonly body: string };

type Confirmed = {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly body: string;
  readonly isDraft: boolean;
};

const carries = (row: Confirmed, draft: Draft) =>
  row.title === draft.title && row.body === draft.body;

const confirm = Effect.fn("spectre.pr.read.confirm")(function* (cwd: string, selector: string) {
  const view = yield* spawn(cwd, "gh", [
    "pr",
    "view",
    selector,
    "--json",
    "number,url,title,body,isDraft",
  ]);
  if (!answered(view)) return `\`gh pr view ${selector}\` failed: ${why(view)}`;

  let parsed: unknown;
  try {
    parsed = JSON.parse(view.out);
  } catch {
    return "`gh pr view` returned output that is not JSON";
  }
  const row = parsed as Record<string, unknown> | null;
  if (
    row === null ||
    typeof row !== "object" ||
    typeof row.number !== "number" ||
    typeof row.url !== "string"
  )
    return "`gh pr view` returned a pull request this tool does not accept";

  return {
    number: row.number,
    url: row.url,
    title: typeof row.title === "string" ? row.title : "",
    body: typeof row.body === "string" ? row.body : "",
    isDraft: row.isDraft === true,
  };
});

const create = Effect.fn("spectre.pr.read.create")(function* (
  cwd: string,
  draft: Draft,
  base: string,
) {
  const made = yield* spawn(cwd, "gh", [
    "pr",
    "create",
    "--title",
    draft.title,
    "--body",
    draft.body,
    "--base",
    base,
  ]);
  if (!answered(made))
    return { ok: false as const, problems: `\`gh pr create\` failed: ${why(made)}` };

  const url = made.out.match(/https:\/\/\S+/)?.[0];
  if (url === undefined)
    return {
      ok: false as const,
      problems:
        "`gh pr create` reported success without a URL, so the pull request could not be identified",
    };

  const readBack = yield* confirm(cwd, url);
  if (typeof readBack === "string")
    return { ok: false as const, problems: `the pull request was created but ${readBack}` };

  return {
    ok: true as const,
    number: readBack.number,
    url: readBack.url,
    draft: readBack.isDraft,
    changed: true,
    problems: "",
  };
});

// REST PATCH via `--input -` avoids `gh pr edit`'s `read:org` GraphQL query and `gh api -f`'s `{owner}`/`@file` interpolation.
const edit = Effect.fn("spectre.pr.read.edit")(function* (
  cwd: string,
  number: number,
  draft: Draft,
  base: string,
) {
  const before = yield* confirm(cwd, String(number));
  if (typeof before === "string")
    return {
      ok: false as const,
      problems: `#${number} could not be read, so nothing was edited: ${before}`,
    };

  if (!carries(before, draft)) {
    const payload = JSON.stringify({ title: draft.title, body: draft.body, base });
    const edited = yield* spawn(
      cwd,
      "gh",
      ["api", `repos/{owner}/{repo}/pulls/${number}`, "-X", "PATCH", "--input", "-"],
      payload,
    );
    if (!answered(edited))
      return { ok: false as const, problems: `updating PR #${number} failed: ${why(edited)}` };

    const after = yield* confirm(cwd, String(number));
    if (typeof after === "string")
      return {
        ok: false as const,
        problems: `#${number} was edited but could not be read back: ${after}`,
      };
    if (!carries(after, draft))
      return {
        ok: false as const,
        problems: `#${after.number} does not carry the composed title and body`,
      };

    return {
      ok: true as const,
      number: after.number,
      url: after.url,
      draft: after.isDraft,
      changed: true,
      problems: "",
    };
  }

  return {
    ok: true as const,
    number: before.number,
    url: before.url,
    draft: before.isDraft,
    changed: false,
    problems: "",
  };
});

export const write = Effect.fn("spectre.pr.read.write")(function* (
  cwd: string,
  draft: Draft,
  base: string,
  existing: Existing,
) {
  return existing.kind === "open"
    ? yield* edit(cwd, existing.number, draft, base)
    : yield* create(cwd, draft, base);
});

export type CloseFacts = {
  readonly number: number;
  readonly state: string;
  readonly title: string;
  readonly url: string;
  readonly headRefName: string;
  readonly isDraft: boolean;
  readonly commits: ReadonlyArray<string>;
};

export type CloseRead =
  | { readonly ok: true; readonly facts: CloseFacts }
  | { readonly ok: false; readonly problems: string };

export const pullRequestForClose = Effect.fn("spectre.pr.read.forClose")(function* (
  cwd: string,
  number: number,
) {
  const view = yield* spawn(cwd, "gh", [
    "pr",
    "view",
    String(number),
    "--json",
    "number,state,title,url,headRefName,isDraft,commits",
  ]);
  if (!answered(view))
    return {
      ok: false as const,
      problems: `\`gh pr view ${number}\` failed: ${why(view)}`,
    } satisfies CloseRead;

  let parsed: unknown;
  try {
    parsed = JSON.parse(view.out);
  } catch {
    return {
      ok: false as const,
      problems: `\`gh pr view ${number}\` returned output that is not JSON`,
    } satisfies CloseRead;
  }
  const row = parsed as Record<string, unknown> | null;
  if (
    row === null ||
    typeof row !== "object" ||
    typeof row.number !== "number" ||
    typeof row.state !== "string" ||
    typeof row.headRefName !== "string" ||
    !Array.isArray(row.commits)
  )
    return {
      ok: false as const,
      problems: `\`gh pr view ${number}\` returned a pull request this tool does not accept`,
    } satisfies CloseRead;

  const commits: Array<string> = [];
  for (const one of row.commits) {
    const oid = (one as Record<string, unknown> | null)?.oid;
    if (typeof oid === "string") commits.push(oid);
  }

  return {
    ok: true as const,
    facts: {
      number: row.number,
      state: row.state,
      title: typeof row.title === "string" ? row.title : "",
      url: typeof row.url === "string" ? row.url : "",
      headRefName: row.headRefName,
      isDraft: row.isDraft === true,
      commits,
    },
  } satisfies CloseRead;
});

export const prClose = Effect.fn("spectre.pr.read.close")(function* (
  cwd: string,
  number: number,
  comment: string,
) {
  const closed = yield* spawn(cwd, "gh", ["pr", "close", String(number), "--comment", comment]);
  if (!answered(closed))
    return {
      ok: false as const,
      problems: `\`gh pr close ${number}\` failed: ${why(closed)}`,
    };
  return { ok: true as const, problems: "" };
});

export const findingsText = (found: ReadonlyArray<Finding>) =>
  found.map((one) => `${one.rule}: ${one.detail}`).join("\n");
