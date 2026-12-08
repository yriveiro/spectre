import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import type { Vcs } from "@opencode/plugin/effect";
import { Effect } from "effect";
import type { CommandContext } from "../../definition";

const TIMEOUT_MS = 2_500;

type CmdResult = { readonly ok: boolean; readonly out: string };

const git = async (cwd: string, args: ReadonlyArray<string>): Promise<CmdResult> => {
  let proc: Bun.Subprocess<"ignore", "pipe", "ignore">;
  try {
    proc = Bun.spawn(["git", ...args], {
      cwd,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      env: { ...Bun.env, GIT_TERMINAL_PROMPT: "0" },
    });
  } catch {
    return { ok: false, out: "" };
  }

  const timer = Bun.sleep(TIMEOUT_MS).then(() => {
    proc.kill();
    return "timeout" as const;
  });

  const winner = await Promise.race([
    Promise.all([new Response(proc.stdout).text(), proc.exited]),
    timer,
  ]);

  if (winner === "timeout") return { ok: false, out: "" };
  const [out, code] = winner;
  return { ok: code === 0, out: out.trim() };
};

const host = <A>(run: () => Effect.Effect<A, unknown>): Promise<A | undefined> =>
  Effect.runPromise(
    Effect.suspend(run).pipe(
      Effect.timeout(TIMEOUT_MS),
      Effect.catchCause(() => Effect.succeed(undefined as A | undefined)),
    ),
  );

const absolute = async (path: string): Promise<string> => {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
};

const samePath = (left: string, right: string): boolean => resolve(left) === resolve(right);

const isMainWorktree = (
  root: string,
  directory: string,
  canonical: string | undefined,
  worktrees: ReadonlyArray<{ readonly directory: string }> | undefined,
): boolean =>
  canonical !== undefined &&
  samePath(root, canonical) &&
  (worktrees === undefined || worktrees.some((entry) => samePath(entry.directory, directory)));

const capLines = (text: string, max: number): string => {
  if (text === "") return "(none)";
  const lines = text.split("\n");
  if (lines.length <= max) return text;
  return `${lines.slice(0, max).join("\n")}\n... (${lines.length - max} more lines)`;
};

export const forgeOf = (remoteUrl: string): "github" | "gitlab" | "unknown" => {
  const lower = remoteUrl.toLowerCase();
  if (lower.includes("gitlab")) return "gitlab";
  if (lower.includes("github") || lower.includes(".ghe.")) return "github";
  return "unknown";
};

const statusCode = (status: Vcs.FileStatus["status"]): string =>
  status === "added" ? "A" : status === "deleted" ? "D" : "M";

const rows = <A>(items: ReadonlyArray<A> | undefined, line: (one: A) => string): string =>
  items === undefined ? "" : items.map(line).join("\n");

export const collectPreflight = async (
  directory: string,
  ctx: CommandContext,
): Promise<string | undefined> => {
  const location = { directory };
  const [branchRead, baseRead, statusRead, worktrees, root, remoteRun, gpgRun] = await Promise.all([
    host(() => ctx.vcs.get({ location })),
    host(() => ctx.vcs.base({ location })),
    host(() => ctx.vcs.status({ location })),
    host(() => ctx.worktree.list({ projectID: ctx.location.project.id })),
    absolute(directory),
    git(directory, ["remote", "get-url", "origin"]),
    git(directory, ["config", "--bool", "--get", "commit.gpgsign"]),
  ]);

  if (branchRead === undefined) return undefined;

  const branch = branchRead.data.branch.current ?? "HEAD";
  const base = baseRead?.data ?? null;

  const [commitsRun, branchDiff, worktreeDiff, canonical] = await Promise.all([
    base === null
      ? Promise.resolve({ ok: true, out: "" })
      : git(directory, ["log", "--oneline", `${base.ref}...HEAD`]),
    base === null
      ? Promise.resolve(undefined)
      : host(() => ctx.vcs.diff({ location, mode: "branch", base: base.ref })),
    host(() => ctx.vcs.diff({ location, mode: "working" })),
    ctx.location?.project?.canonical === undefined
      ? Promise.resolve(undefined)
      : absolute(ctx.location.project.canonical),
  ]);

  const forge = remoteRun.ok ? forgeOf(remoteRun.out) : "unknown";
  const gpgsign = gpgRun.ok && gpgRun.out === "true";
  const mainCheckout = isMainWorktree(root, directory, canonical, worktrees);
  const ripwire = Bun.which("ripwire") !== null ? "installed" : "absent";

  return [
    "<pr-preflight>",
    `directory: ${root}`,
    `branch: ${branch}`,
    `main-worktree: ${mainCheckout}`,
    `base: ${base?.name ?? "unresolved"}`,
    `forge: ${forge}`,
    `gpgsign: ${gpgsign}`,
    `ripwire: ${ripwire}`,
    "status:",
    capLines(rows(statusRead?.data, (one) => `${statusCode(one.status)} ${one.file}`), 40),
    "commits-ahead:",
    capLines(commitsRun.out, 25),
    "branch-diff-stat:",
    capLines(
      rows(branchDiff?.data, (one) => `${one.file} | +${one.additions} -${one.deletions}`),
      35,
    ),
    "uncommitted-diff-stat:",
    capLines(
      rows(worktreeDiff?.data, (one) => `${one.file} | +${one.additions} -${one.deletions}`),
      35,
    ),
    "</pr-preflight>",
  ].join("\n");
};
