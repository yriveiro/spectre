import { Effect, Schema } from "effect";
import { Process } from "#tools/process";
import {
  type Cross,
  type LocalDiffSubject,
  type PullRequestSubject,
  prNumber,
  ref,
  type Subject,
  type Totals,
} from "../contract";
import { primaryMessage } from "../problem";
import { type ParsedFile, parseDiff } from "./parse";

export type { LocalDiffSubject, PullRequestSubject, Subject, Totals };
export type CrossCheck = Cross;

export type State = PullRequestSubject["state"];

export const stateOf = (raw: string): State | undefined =>
  raw === "OPEN" ? "open" : raw === "CLOSED" ? "closed" : raw === "MERGED" ? "merged" : undefined;

/**
 * A segment may not start with `-`. That is the whole injection surface here:
 * `Bun.spawn` passes argv, so there is no shell to break out of, but `gh` and
 * `git` parse their own argv and a leading dash reads as a flag — `--repo` is a
 * repository selector, not a repository named "repo".
 *
 * `~` and `^` are refused too, which costs `HEAD~1`. Deliberate: the same
 * allowlist covers a branch name, a tag and a SHA, and widening it to reach one
 * convenience spelling would widen it for every ref the tool ever takes.
 */
export const refOf = (raw: string): string | undefined => {
  const checked = ref(raw);
  return checked._tag === "Success" ? checked.success : undefined;
};

export const slugOf = (raw: string): string | undefined => {
  const parts = raw.split("/");
  if (parts.length !== 2) return undefined;
  const owner = refOf(parts[0] ?? "");
  const name = refOf(parts[1] ?? "");
  return owner === undefined || name === undefined ? undefined : `${owner}/${name}`;
};

const URL = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/([0-9]+)$/;

export type UrlRead =
  | { readonly ok: true; readonly repository: string; readonly number: number }
  | { readonly ok: false; readonly why: string };

export const pullRequestUrl = (url: string): UrlRead => {
  const found = URL.exec(url);
  const owner = ref(found?.[1] ?? "");
  const name = ref(found?.[2] ?? "");
  const number = prNumber(Number(found?.[3]));
  if (owner._tag === "Failure" || name._tag === "Failure" || number._tag === "Failure")
    return {
      ok: false,
      why: `not a GitHub pull request URL: ${url}. Expected https://github.com/OWNER/REPO/pull/NUMBER`,
    };
  return { ok: true, repository: `${owner.success}/${name.success}`, number: number.success };
};

export type PrTarget =
  | { readonly kind: "number"; readonly number: number }
  | { readonly kind: "url"; readonly url: string };

export type Input =
  | { readonly pr: number }
  | { readonly url: string }
  | { readonly base: string; readonly head: string };

const PR_FIELDS =
  "number,title,state,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles,url,author,body,isDraft";

/** `--patch` is never an argument here: its mail body is prose full of `-` bullets. */
export const viewArgs = (selector: string): ReadonlyArray<string> => [
  "pr",
  "view",
  selector,
  "--json",
  PR_FIELDS,
];

export const diffArgs = (selector: string): ReadonlyArray<string> => [
  "pr",
  "diff",
  selector,
  "--color",
  "never",
];

export const gitDiffArgs = (base: string, head: string): ReadonlyArray<string> => [
  "diff",
  "--no-color",
  `${base}...${head}`,
];

export const revParseArgs = (ref: string): ReadonlyArray<string> => [
  "rev-parse",
  "--verify",
  "--quiet",
  `${ref}^{commit}`,
];

type Facts = {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly baseRefName: string;
  readonly headRefName: string;
  readonly headRefOid: string;
  readonly additions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  readonly url: string;
  readonly author: { readonly login: string };
  readonly body: string;
  readonly isDraft: boolean;
};

const FactsSchema = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  state: Schema.String,
  baseRefName: Schema.String,
  headRefName: Schema.String,
  headRefOid: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
  changedFiles: Schema.Number,
  url: Schema.String,
  author: Schema.Struct({ login: Schema.String }),
  body: Schema.String,
  isDraft: Schema.Boolean,
});

export type Read =
  | {
      readonly status: "read";
      readonly subject: Subject;
      readonly files: ReadonlyArray<ParsedFile>;
      readonly cross: CrossCheck;
      readonly problems: ReadonlyArray<string>;
    }
  | { readonly status: "refused"; readonly problem: string };

export type Spawned =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

/**
 * `Bun.spawn` throws `ENOENT` from `posix_spawn` for a `cwd` that is not there
 * rather than exiting non-zero, measured on Bun 1.4.2. A missing checkout is an
 * answer here and not an exception, so it comes back as `ran: false`.
 */
export const run = Effect.fn("spectre.canvas.read.run")(function* (
  cwd: string,
  argv: ReadonlyArray<string>,
) {
  const process = yield* Process;
  const [binary, ...rest] = argv;
  if (binary === undefined) return { ran: false as const, err: `? in ${cwd}: no program given` };
  const ran = yield* Effect.result(process.run({ command: binary, args: rest, cwd }));
  if (ran._tag === "Failure")
    return { ran: false as const, err: `${binary} in ${cwd}: ${ran.failure.message}` };
  return {
    ran: true as const,
    out: ran.success.out.trim(),
    err: ran.success.err.trim(),
    code: ran.success.code,
  };
});

export const firstLine = (err: string, code: number): string => {
  const line = err.split("\n").find((one) => one.trim() !== "");
  return line === undefined ? `exited ${code} with no message` : line.trim();
};

export const totalsOf = (files: ReadonlyArray<ParsedFile>): Totals => ({
  files: files.length,
  additions: files.reduce((sum, one) => sum + (one.status === "read" ? one.additions : 0), 0),
  deletions: files.reduce((sum, one) => sum + (one.status === "read" ? one.deletions : 0), 0),
});

export const crossChecked = (parsed: Totals, reported: Totals): CrossCheck => {
  if (parsed.additions !== reported.additions || parsed.deletions !== reported.deletions)
    return {
      kind: "mismatched",
      parsed,
      reported,
      why: `parsed ${parsed.additions}/${parsed.deletions} against gh's ${reported.additions}/${reported.deletions}`,
    };
  if (parsed.files !== reported.files)
    return {
      kind: "mismatched",
      parsed,
      reported,
      why: `parsed ${parsed.files} files against gh's ${reported.files}`,
    };
  return { kind: "matched", parsed, reported };
};

const readPullRequest = Effect.fn("spectre.canvas.read.pullRequest")(function* (
  cwd: string,
  target: PrTarget,
) {
  const selector = target.kind === "number" ? String(target.number) : target.url;

  const viewed = yield* run(cwd, ["gh", ...viewArgs(selector)]);
  if (!viewed.ran) return { status: "refused" as const, problem: viewed.err };
  if (viewed.code !== 0)
    return {
      status: "refused" as const,
      problem: `gh pr view: ${firstLine(viewed.err, viewed.code)}`,
    };

  const facts = factsOf(viewed.out);
  if (facts === undefined)
    return {
      status: "refused" as const,
      problem: "gh pr view returned output this reader does not accept",
    };

  const state = stateOf(facts.state);
  if (state === undefined)
    return {
      status: "refused" as const,
      problem: `gh reported a pull request state this reader does not know: ${facts.state}`,
    };

  const headSha = facts.headRefOid;

  const diffed = yield* run(cwd, ["gh", ...diffArgs(selector)]);
  if (!diffed.ran) return { status: "refused" as const, problem: diffed.err };
  if (diffed.code !== 0)
    return {
      status: "refused" as const,
      problem: `gh pr diff: ${firstLine(diffed.err, diffed.code)}`,
    };

  const parsed = parseDiff(diffed.out);
  if (parsed.status === "unreadable") return { status: "refused" as const, problem: parsed.reason };

  // The pin, checked. `gh pr diff` describes whatever the head is at the moment
  // it runs, so the head is read again afterwards: a pull request that moved
  // mid-gather would otherwise be described as one commit while the diff on the
  // table is another.
  const after = yield* run(cwd, ["gh", ...viewArgs(selector)]);
  const reread = after.ran && after.code === 0 ? factsOf(after.out) : undefined;
  const problems =
    reread !== undefined && reread.headRefOid === headSha
      ? []
      : [
          `the head moved while the diff was read: pinned ${headSha}, now ${reread?.headRefOid ?? "unknown"}`,
        ];

  const read: Read = {
    status: "read" as const,
    subject: {
      kind: "pull-request" as const,
      number: facts.number,
      repository: repositoryOf(target, facts.url),
      url: facts.url,
      title: facts.title,
      author: facts.author.login,
      state,
      headSha,
      baseRef: facts.baseRefName,
      headRef: facts.headRefName,
      additions: facts.additions,
      deletions: facts.deletions,
      changedFiles: facts.changedFiles,
      isDraft: facts.isDraft,
      body: facts.body,
    },
    files: parsed.files,
    cross: crossChecked(totalsOf(parsed.files), {
      files: facts.changedFiles,
      additions: facts.additions,
      deletions: facts.deletions,
    }),
    problems,
  };
  return read;
});

const factsOf = (raw: string): Facts | undefined => {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const facts = Schema.decodeUnknownOption(FactsSchema)(decoded);
  return facts._tag === "None" ? undefined : facts.value;
};

const HOST = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\//;

const repositoryOf = (target: PrTarget, reported: string): string => {
  const named = target.kind === "url" ? pullRequestUrl(target.url) : undefined;
  if (named?.ok) return named.repository;
  const host = HOST.exec(reported);
  const owner = host?.[1];
  const name = host?.[2];
  return (
    slugOf(owner === undefined || name === undefined ? "" : `${owner}/${name}`) ?? "unknown/unknown"
  );
};

const readLocalDiff = Effect.fn("spectre.canvas.read.localDiff")(function* (
  cwd: string,
  base: string,
  head: string,
) {
  const checkedBase = ref(base, `base ref is not an allowlisted ref: ${base}`);
  if (checkedBase._tag === "Failure")
    return { status: "refused" as const, problem: primaryMessage(checkedBase.failure) };
  const checkedHead = ref(head, `head ref is not an allowlisted ref: ${head}`);
  if (checkedHead._tag === "Failure")
    return { status: "refused" as const, problem: primaryMessage(checkedHead.failure) };
  const safeBase = checkedBase.success;
  const safeHead = checkedHead.success;

  const rev = yield* run(cwd, ["git", ...revParseArgs(safeHead)]);
  if (!rev.ran) return { status: "refused" as const, problem: rev.err };
  if (rev.code !== 0 || rev.out === "")
    return {
      status: "refused" as const,
      problem: `head ${safeHead} does not resolve to a commit in this repository`,
    };

  const diffed = yield* run(cwd, ["git", ...gitDiffArgs(safeBase, safeHead)]);
  if (!diffed.ran) return { status: "refused" as const, problem: diffed.err };
  if (diffed.code !== 0)
    return {
      status: "refused" as const,
      problem: `git diff ${safeBase}...${safeHead}: ${firstLine(diffed.err, diffed.code)}`,
    };

  const parsed = parseDiff(diffed.out);
  if (parsed.status === "unreadable") return { status: "refused" as const, problem: parsed.reason };

  const totals = totalsOf(parsed.files);
  return {
    status: "read" as const,
    subject: { kind: "local-diff" as const, base: safeBase, head: safeHead, headSha: rev.out },
    files: parsed.files,
    cross: {
      kind: "no-oracle" as const,
      parsed: totals,
      why: "a local diff has no pull request to check its counts against, so these are the parser's own",
    },
    problems: [],
  };
});

export const read = Effect.fn("spectre.canvas.read.diff")(function* (cwd: string, input: Input) {
  if (Bun.which("git") === null)
    return {
      status: "refused" as const,
      problem: "`git` is not on PATH, so no diff could be read",
    };

  if ("base" in input || "head" in input) {
    if (!("base" in input) || !("head" in input))
      return {
        status: "refused" as const,
        problem: "a local diff needs both `base` and `head`; neither is inferred",
      };
    return yield* readLocalDiff(cwd, input.base, input.head);
  }

  if (Bun.which("gh") === null)
    return {
      status: "refused" as const,
      problem: "`gh` is not on PATH, so no pull request could be read",
    };

  if ("pr" in input) {
    const checked = prNumber(input.pr);
    if (checked._tag === "Failure")
      return { status: "refused" as const, problem: primaryMessage(checked.failure) };
    return yield* readPullRequest(cwd, { kind: "number", number: checked.success });
  }

  const url = pullRequestUrl(input.url);
  if (!url.ok) return { status: "refused" as const, problem: url.why };
  return yield* readPullRequest(cwd, { kind: "url", url: input.url });
});
