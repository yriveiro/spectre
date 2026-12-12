import { Effect } from "effect";
import { Process } from "#tools/process";
import { type Blame, type Commit, FORMAT, parse, parsePorcelain } from "./parse";

export type Ownership = {
  readonly commits: number;
  readonly authors: number;
  readonly major: {
    readonly author: string;
    readonly commits: number;
    readonly share: number;
  };
  readonly minor: number;
};

const ownershipOf = (commits: ReadonlyArray<{ readonly author: string }>): Ownership | null => {
  if (commits.length === 0) return null;
  const byAuthor = new Map<string, number>();
  for (const commit of commits) byAuthor.set(commit.author, (byAuthor.get(commit.author) ?? 0) + 1);
  const ranked = [...byAuthor].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = commits.length;
  const share = (count: number) => count / total;
  const top = ranked[0];
  if (top === undefined) return null;
  return {
    commits: total,
    authors: ranked.length,
    major: { author: top[0], commits: top[1], share: share(top[1]) },
    minor: ranked.filter(([, count]) => share(count) < 0.05).length,
  };
};

export type Report = {
  readonly path: string;
  readonly found: boolean;
  readonly introducedBy: Commit | null;
  readonly commits: ReadonlyArray<Commit>;
  readonly blame: Blame | null;
  readonly ownership: Ownership | null;
  readonly reverts: number;
  readonly authors: ReadonlyArray<string>;
  readonly first: string | null;
  readonly last: string | null;
  readonly bodies: number;
  readonly problems: ReadonlyArray<string>;
};

const run = Effect.fn("spectre.history.git")(function* (cwd: string, args: ReadonlyArray<string>) {
  const process = yield* Process;
  const ran = yield* Effect.result(process.run({ command: "git", args, cwd }));
  if (ran._tag === "Failure") return { ran: false as const, err: `${cwd}: ${ran.failure.message}` };
  return {
    ran: true as const,
    out: ran.success.out,
    err: ran.success.err.trim(),
    code: ran.success.code,
  };
});

const emptyReport = (path: string, found: boolean, problems: ReadonlyArray<string>): Report => ({
  path,
  found,
  introducedBy: null,
  commits: [],
  blame: null,
  ownership: null,
  reverts: 0,
  authors: [],
  first: null,
  last: null,
  bodies: 0,
  problems,
});

const log = Effect.fn("spectre.history.log")(function* (
  cwd: string,
  file: string,
  args: ReadonlyArray<string>,
  problems?: Array<string>,
) {
  const found = yield* run(cwd, ["log", `--format=${FORMAT}`, ...args, "--", file]);
  if (found.ran && found.code === 0) return parse(found.out);
  problems?.push(
    `the commit log could not be read: ${found.ran ? found.err || `git exited ${found.code}` : found.err}`,
  );
  return [];
});

export const DEFAULT_LIMIT = 20;
export const DEFAULT_MAX_BODY_CHARS = 2000;

type Header = {
  readonly author: string;
  readonly date: string;
};

const parseHeaders = (raw: string): ReadonlyArray<Header> =>
  raw
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line !== "")
    .flatMap((line) => {
      const at = line.lastIndexOf("\t");
      if (at <= 0) return [];
      const author = line.slice(0, at);
      const date = line.slice(at + 1);
      return author === "" || date === "" ? [] : [{ author, date }];
    });

const headers = Effect.fn("spectre.history.headers")(function* (
  cwd: string,
  file: string,
  args: ReadonlyArray<string>,
  problems?: Array<string>,
) {
  const found = yield* run(cwd, ["log", "--format=%an%x09%aI", ...args, "--", file]);
  if (found.ran && found.code === 0) return parseHeaders(found.out);
  problems?.push(
    `the commit log could not be read: ${found.ran ? found.err || `git exited ${found.code}` : found.err}`,
  );
  return [];
});

const truncateBody = (body: string, maxChars: number): string =>
  body.length <= maxChars ? body : `${body.slice(0, maxChars)}… [truncated]`;

const withBoundedBody = (commit: Commit, maxChars: number): Commit =>
  commit.body.length <= maxChars
    ? commit
    : { ...commit, body: truncateBody(commit.body, maxChars) };

export interface HistoryInput {
  readonly path: string;
  readonly limit?: number;
  readonly line?: number;
  readonly contains?: string;
  readonly matches?: string;
  readonly maxBodyChars?: number;
}

export const history = Effect.fn("spectre.history.read")(function* (
  directory: string,
  input: HistoryInput,
) {
  const limit = input.limit ?? DEFAULT_LIMIT;
  const maxBodyChars =
    input.maxBodyChars !== undefined && Number.isFinite(input.maxBodyChars)
      ? Math.max(0, Math.floor(input.maxBodyChars))
      : DEFAULT_MAX_BODY_CHARS;
  const problems: Array<string> = [];

  const tracked = yield* run(directory, ["ls-files", "--error-unmatch", input.path]);
  if (!tracked.ran) return emptyReport(input.path, false, [`git could not be run: ${tracked.err}`]);
  if (tracked.code !== 0) {
    const onDiskFound = yield* Effect.result(
      Effect.tryPromise({
        try: () =>
          Bun.file(input.path.startsWith("/") ? input.path : `${directory}/${input.path}`).exists(),
        catch: (cause) => cause,
      }),
    );
    const onDisk = onDiskFound._tag === "Success" && onDiskFound.success;
    return emptyReport(input.path, false, [
      onDisk
        ? `${input.path} exists but git does not track it, so it has no history`
        : `${input.path} is not in the repository`,
    ]);
  }

  if (!Number.isInteger(limit) || limit <= 0)
    return emptyReport(input.path, true, [`limit must be a positive integer: ${limit}`]);

  // `contains` asks the message. `matches` asks the diff, which is the
  // pickaxe: the commits that added or removed this exact text. The second is
  // how you find the commit that introduced a line nobody wrote a message about.
  const filter: Array<string> = [];
  if (input.contains !== undefined) filter.push(`--grep=${input.contains}`, "--fixed-strings");
  if (input.matches !== undefined) filter.push(`-S${input.matches}`);
  const rawCommits = yield* log(
    directory,
    input.path,
    [`--max-count=${limit}`, ...filter],
    problems,
  );
  const commits = rawCommits.map((one) => withBoundedBody(one, maxBodyChars));

  const added = yield* log(directory, input.path, ["--diff-filter=A", "--max-count=1"], problems);
  const introducedBy = added[0] ? withBoundedBody(added[0], maxBodyChars) : null;

  let blame: Blame | null = null;
  if (input.line !== undefined) {
    // Porcelain, not `-s`. The short form is `<sha> <line>) <text>`: no author,
    // no date, and a caret-prefixed sha on a boundary commit. The long form has
    // the two fields this reports on and is line-oriented key/value, so a name
    // containing spaces cannot move a field boundary.
    const found = yield* run(directory, [
      "blame",
      "--line-porcelain",
      "-L",
      `${input.line},${input.line}`,
      input.path,
    ]);
    if (found.ran && found.code === 0) {
      const read = parsePorcelain(found.out, input.line);
      if (read === null) problems.push(`line ${input.line} came back without a commit header`);
      else blame = read;
    } else
      problems.push(
        `line ${input.line} could not be blamed: ${found.ran ? found.err || `git exited ${found.code}` : found.err}`,
      );
  }

  const total = yield* headers(directory, input.path, ["--max-count=100000"], problems);
  const cut = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const recent = total.filter((one) => one.date >= cut);
  if (recent.length > 0 && total.length > recent.length)
    problems.push(
      `${recent.length} of the last ${total.length} commits to this file are under 90 days old, so its shape is still moving`,
    );

  return {
    path: input.path,
    found: true,
    introducedBy,
    commits,
    blame,
    ownership: ownershipOf(total),
    reverts: commits.filter((one) => one.reverts).length,
    authors: [...new Set(commits.map((one) => one.author))],
    first: total.at(-1)?.date ?? null,
    last: commits[0]?.date ?? null,
    bodies: rawCommits.filter((one) => one.body !== "").length,
    problems,
  };
});
