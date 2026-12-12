import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { canonicalPath } from "#tools/paths";
import { Process } from "#tools/process";
import { degradeOr } from "#tools/result";
import type { Place } from "./contract";

type Git =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

const git = Effect.fn("spectre.goal.git")(function* (cwd: string, args: ReadonlyArray<string>) {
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

const why = (result: Git, fallback: string): string =>
  result.ran ? result.err || `${fallback} exited ${result.code}` : result.err;

const trunk = Effect.fn("spectre.goal.trunk")(function* (directory: string) {
  const head = yield* git(directory, [
    "symbolic-ref",
    "--quiet",
    "--short",
    "refs/remotes/origin/HEAD",
  ]);
  if (head.ran && head.code === 0 && head.out.startsWith("origin/"))
    return head.out.slice("origin/".length);
  return "main";
});

const fromGit = Effect.fn("spectre.goal.fromGit")(function* (directory: string) {
  const top = yield* git(directory, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
  if (!top.ran || top.code !== 0 || top.out === "")
    return {
      kind: "not-a-repository" as const,
      directory,
      why: why(top, "git rev-parse --show-toplevel"),
    };

  const root = top.out;
  const dirs = yield* git(root, [
    "rev-parse",
    "--path-format=absolute",
    "--git-dir",
    "--git-common-dir",
  ]);
  if (!dirs.ran || dirs.code !== 0)
    return {
      kind: "not-a-repository" as const,
      directory: root,
      why: why(dirs, "git rev-parse --git-dir"),
    };

  const [gitDir, commonDir] = dirs.out.split("\n").map((line) => line.trim());
  if (gitDir === undefined || commonDir === undefined || gitDir === "" || commonDir === "")
    return {
      kind: "not-a-repository" as const,
      directory: root,
      why: "git did not report both the git directory and the common directory",
    };

  if (gitDir === commonDir) return { kind: "main-worktree" as const, directory: root };

  const branch = yield* git(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (!branch.ran || branch.code !== 0)
    return {
      kind: "not-a-repository" as const,
      directory: root,
      why: why(branch, "git rev-parse --abbrev-ref HEAD"),
    };

  const name = branch.out.trim();
  if (name === "" || name === "HEAD") return { kind: "detached" as const, directory: root };
  if (name === (yield* trunk(root)))
    return { kind: "main-branch" as const, directory: root, branch: name };
  return { kind: "feature" as const, directory: root, branch: name };
});

export type PlaceContext = Pick<Plugin.Context, "vcs" | "location">;

const fromHost = (ctx: PlaceContext, directory: string): Effect.Effect<Place | undefined> =>
  degradeOr(
    Effect.gen(function* () {
      const canonical = ctx.location?.project?.canonical;
      if (canonical === undefined) return undefined;
      const branch = (yield* ctx.vcs.get({ location: { directory } })).data.branch;
      const [at, main] = yield* Effect.all(
        [
          Effect.tryPromise({
            try: () => canonicalPath(directory),
            catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
          }),
          Effect.tryPromise({
            try: () => canonicalPath(canonical),
            catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
          }),
        ],
        { concurrency: "unbounded" },
      );
      if (at === main) return { kind: "main-worktree" as const, directory: at };
      const current = branch.current;
      if (current === undefined || current === "" || current === "HEAD")
        return { kind: "detached" as const, directory: at };
      if (branch.default !== undefined && current === branch.default)
        return { kind: "main-branch" as const, directory: at, branch: current };
      return { kind: "feature" as const, directory: at, branch: current };
    }),
    () => Effect.succeed(undefined),
  );

export const place = (ctx: PlaceContext, directory: string) =>
  Effect.fn("spectre.goal.place")(function* () {
    const host = yield* fromHost(ctx, directory);
    return host ?? (yield* fromGit(directory));
  })();
