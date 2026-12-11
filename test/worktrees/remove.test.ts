import { afterAll, describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect } from "effect";
import { worktrees } from "#tools/definitions/worktrees";
import { isDirectory } from "#tools/definitions/worktrees/return/standing";
import { allowPermission } from "../permission";

const TMP = Bun.env.TMPDIR ?? "/tmp";
const roots: Array<string> = [];
let seq = 0;

const context = { progress: () => Effect.void } as unknown as Tool.Context;

const git = async (cwd: string, args: ReadonlyArray<string>) => {
  const proc = Bun.spawn(["git", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { out: out.trim(), err: err.trim(), code };
};

/**
 * This project's own shape: a bare repository, the trunk cut from it, and one feature
 * worktree beside. Two sessions' worth of directories, because the question this file
 * asks is what happens to the caller when the directory it is standing in goes away.
 *
 * `branch` is the trunk's name, because a project's trunk is not reliably `main`.
 */
const layout = async (branch = "main") => {
  const base = `${TMP}/spectre-remove-${process.pid}-${seq++}`;
  roots.push(base);
  const bare = `${base}/spectre`;
  const main = `${base}/spectre-worktrees/${branch}`;
  const other = `${base}/spectre-worktrees/other`;

  await Bun.write(`${base}/.keep`, "");
  await git(base, ["init", "-q", "--bare", `--initial-branch=${branch}`, bare]);
  await git(base, ["clone", "-q", bare, `${base}/seed`]);
  await Bun.write(`${base}/seed/a.txt`, "one\n");
  await git(`${base}/seed`, ["add", "."]);
  await git(`${base}/seed`, [
    "-c",
    "user.email=t@t",
    "-c",
    "user.name=t",
    "commit",
    "-q",
    "-m",
    "first",
  ]);
  await git(`${base}/seed`, ["push", "-q", bare, `HEAD:refs/heads/${branch}`]);
  await git(bare, ["worktree", "add", "-q", main, branch]);
  await git(bare, ["worktree", "add", "-q", "-b", "fix-login", other]);
  await Bun.$`rm -rf ${`${base}/seed`}`.quiet();

  // Git's spelling, not the shell's. On macOS TMPDIR is `/var/...` with a trailing
  // slash and git reports `/private/var/...`, and the tool compares the directory it is
  // given against the paths git prints, so a fixture that mixes the two would be
  // testing the comparison instead of the bug.
  return { bare, main: await toplevel(main), other: await toplevel(other) };
};

/**
 * The host's remove as v2.1.1 shapes it (`packages/core/src/worktree.ts` delegating to
 * `packages/core/src/git.ts`): `git worktree remove` is spawned with the repository's
 * common directory as its cwd, so the removal itself works whatever the caller's cwd
 * is. That is why this test needs a tool-side fix and not a git workaround.
 *
 * The session is a location, not a call log, so the assertions below can be about where
 * the session ended up rather than about which methods were invoked.
 */
/** git's own spelling of a worktree's top level, which is not the spelling TMPDIR hands out. */
const toplevel = async (path: string) => {
  const found = await git(path, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
  return found.out;
};

type Held =
  | { readonly id: string; readonly status: "active" | "paused" | "complete" }
  | { readonly status: "failed" }
  | null;

const host = (
  projectRow: string,
  sessionDirectory: string,
  held: Held = null,
  unreadable = false,
) => {
  const session = { where: sessionDirectory };

  return {
    session,
    context: () =>
      ({
        permission: allowPermission(),
        location: {
          project: { id: "test", directory: AbsolutePath.make(projectRow) },
          location: { directory: AbsolutePath.make(session.where) },
        },
        session: {
          get: () =>
            unreadable
              ? Effect.fail(new Error("session down"))
              : Effect.succeed({ location: { directory: session.where } }),
          move: ({ directory }: { directory: string }) =>
            Effect.sync(() => {
              session.where = directory;
              return {};
            }),
        },
        rpc: Object.assign(
          () => ({
            get: () => {
              if (held === null) return Effect.succeed(null);
              if (held.status === "failed") return Effect.fail(new Error("rpc down"));
              return Effect.succeed({
                id: held.id,
                status: held.status,
                objective: "held",
                rounds: 0,
                maxRounds: 50,
                boot: "boot",
                updatedAt: 0,
              });
            },
          }),
          { register: () => Effect.die("unused") },
        ),
        worktree: {
          remove: ({ directory, force }: { directory: string; force: boolean }) =>
            Effect.promise(async () =>
              git(projectRow, ["worktree", "remove", ...(force ? ["--force"] : []), directory]),
            ).pipe(
              Effect.flatMap((done) =>
                done.code === 0
                  ? Effect.void
                  : Effect.fail({
                      _tag: "Worktree.OperationError",
                      message: done.err || `exit ${done.code}`,
                    }),
              ),
            ),
        },
      }) as unknown as Plugin.Context,
  };
};

type Outcome =
  | { readonly status: "removed"; readonly directory: string; readonly branch?: string }
  | {
      readonly status: "already-gone" | "rejected" | "failed" | "unverified" | "opened";
      readonly problems: string;
    };

const remove = async (fake: ReturnType<typeof host>, directory: string) => {
  const result = await Effect.runPromise(
    worktrees(fake.context()).execute(
      { action: "remove", directory },
      { ...context, sessionID: "test" as never },
    ),
  );
  return result.output as Outcome;
};

const phases = (fake: ReturnType<typeof host>) => {
  const found = Tool.durablePhases(worktrees(fake.context()).execute);
  if (found === undefined) throw new Error("expected durable phases");
  return found as unknown as {
    start: (
      input: { action: "remove"; directory: string },
      context: Tool.Context,
    ) => Effect.Effect<never, Tool.Error>;
    wait: (data: never, context: Tool.Context) => Effect.Effect<{ output: Outcome }, Tool.Error>;
  };
};

afterAll(async () => {
  for (const one of roots) await Bun.$`rm -rf ${one}`.quiet();
});

describe("removing the worktree the session is standing in", () => {
  test("the session ends up in the main worktree, not in the directory that was deleted", async () => {
    const { bare, main, other } = await layout();
    const fake = host(bare, other);

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("removed");
    if (outcome.status === "removed") expect(outcome.branch).toBe("fix-login");
    // Asserted as the session's location rather than as a recorded call: the defect is
    // that `removed` used to leave the caller pointing at a directory with no inode.
    expect(fake.session.where).toBe(main);
    // The place it landed has to be a place. A session moved onto a path that is not
    // there has been moved nowhere.
    expect(await Effect.runPromise(isDirectory(fake.session.where))).toBe(true);
  });

  test("a master trunk worktree receives the session when its own is removed", async () => {
    const { bare, main: master, other } = await layout("master");
    const fake = host(bare, other);

    const outcome = await remove(fake, other);

    // The trunk is the branch git reports, not a row whose branch is exactly `main`.
    expect(outcome.status).toBe("removed");
    expect(fake.session.where).toBe(master);
    expect(await Effect.runPromise(isDirectory(fake.session.where))).toBe(true);
  });

  test("the directory is gone either way, so the move is not a way of keeping it", async () => {
    const { bare, other } = await layout();
    const fake = host(bare, other);

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("removed");
    expect(await Effect.runPromise(isDirectory(other))).toBe(false);
  });

  test("removing somebody else's worktree leaves the session where it was", async () => {
    const { bare, main, other } = await layout();
    const fake = host(bare, main);

    const outcome = await remove(fake, other);

    // The over-reach this guards: a `remove` that drags the caller home even when the
    // caller is not in the way costs the caller its working directory for nothing.
    expect(outcome.status).toBe("removed");
    expect(fake.session.where).toBe(main);
  });

  test("an active goal holds the worktree it was armed in", async () => {
    const { bare, other } = await layout();
    const fake = host(bare, other, { id: "goal-1", status: "active" });

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") {
      expect(outcome.problems).toContain("active");
      expect(outcome.problems).toContain("/goal clear first");
    }
    expect(await Effect.runPromise(isDirectory(other))).toBe(true);
  });

  test("a paused goal holds the worktree until the user resumes or clears it", async () => {
    const { bare, other } = await layout();
    const fake = host(bare, other, { id: "goal-1", status: "paused" });

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") expect(outcome.problems).toContain("paused");
    expect(await Effect.runPromise(isDirectory(other))).toBe(true);
  });

  test("a complete goal does not hold the worktree", async () => {
    const { bare, main, other } = await layout();
    const fake = host(bare, other, { id: "goal-1", status: "complete" });

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("removed");
    expect(fake.session.where).toBe(main);
  });

  test("a goal read that fails refuses rather than guesses", async () => {
    const { bare, other } = await layout();
    const fake = host(bare, other, { status: "failed" });

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") expect(outcome.problems).toContain("could not be read");
    expect(await Effect.runPromise(isDirectory(other))).toBe(true);
  });

  test("a session read that fails refuses rather than guesses", async () => {
    const { bare, other } = await layout();
    const fake = host(bare, other, null, true);

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected")
      expect(outcome.problems).toContain("session could not be read");
    expect(await Effect.runPromise(isDirectory(other))).toBe(true);
  });

  test("removes cleanly when .spectre/run.md is the only untracked file", async () => {
    const { bare, main, other } = await layout();
    await Bun.write(`${other}/.spectre/run.md`, "# completed goal\n");
    const fake = host(bare, other);

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("removed");
    expect(fake.session.where).toBe(main);
    expect(await Effect.runPromise(isDirectory(other))).toBe(false);
  });

  test("does not delete .spectre/run.md when other untracked files exist", async () => {
    const { bare, main, other } = await layout();
    await Bun.write(`${other}/.spectre/run.md`, "# completed goal\n");
    await Bun.write(`${other}/scratch.txt`, "keep me\n");
    const fake = host(bare, main);

    const outcome = await remove(fake, other);

    expect(outcome.status).toBe("failed");
    expect(await Effect.runPromise(isDirectory(other))).toBe(true);
    expect(await Bun.file(`${other}/.spectre/run.md`).exists()).toBe(true);
  });

  test("removes a detached worktree cleanly", async () => {
    const { bare, main } = await layout();
    const detached = `${main}/../detached-wt`;
    await git(bare, ["worktree", "add", "-q", "--detach", detached, "main"]);
    const detachedTop = await toplevel(detached);
    const fake = host(bare, detachedTop);

    const outcome = await remove(fake, detachedTop);

    expect(outcome.status).toBe("removed");
    if (outcome.status === "removed") expect(outcome.branch).toBeUndefined();
    expect(fake.session.where).toBe(main);
    expect(await Effect.runPromise(isDirectory(detachedTop))).toBe(false);
  });

  test("refuses a detached worktree whose only ref is its own unmerged commit", async () => {
    const { bare, main } = await layout();
    const detached = `${main}/../detached-unmerged`;
    await git(bare, ["worktree", "add", "-q", "--detach", detached, "main"]);
    await Bun.write(`${detached}/only-here.txt`, "unique\n");
    expect((await git(detached, ["add", "."])).code).toBe(0);
    const made = await git(detached, [
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-q",
      "-m",
      "only on this detached head",
    ]);
    expect(made.code).toBe(0);
    const unique = (await git(detached, ["rev-parse", "HEAD"])).out;
    const detachedTop = await toplevel(detached);
    const fake = host(bare, main);

    const outcome = await remove(fake, detachedTop);

    expect(outcome.status).toBe("rejected");
    if (outcome.status === "rejected") {
      expect(outcome.problems).toContain(unique.slice(0, 7));
      expect(outcome.problems.toLowerCase()).toContain("branch");
    }
    // The commit was reached only from this worktree's HEAD, so the directory staying is
    // what keeps the commit: `git rev-parse` in it is the proof it still exists.
    expect(await Effect.runPromise(isDirectory(detachedTop))).toBe(true);
    expect((await git(detachedTop, ["rev-parse", "HEAD"])).out).toBe(unique);
    expect(fake.session.where).toBe(main);
  });
  test("a trailing slash does not defeat the main-worktree refusal", async () => {
    const { bare, main } = await layout();
    const fake = host(bare, main);

    const outcome = await remove(fake, `${main}/`);

    expect(outcome.status).toBe("rejected");
    expect(await Effect.runPromise(isDirectory(main))).toBe(true);
  });

  test("a dot segment does not defeat the main-worktree refusal", async () => {
    const { bare, main } = await layout();
    const fake = host(bare, main);

    const outcome = await remove(fake, `${main}/./`);

    expect(outcome.status).toBe("rejected");
    expect(await Effect.runPromise(isDirectory(main))).toBe(true);
  });
});

describe("remove through the durable start and wait phases", () => {
  test("wait returns the removal start made, and a second remove is already-gone", async () => {
    const { bare, other } = await layout();
    const fake = host(bare, other);
    const found = phases(fake);
    const durable = { ...context, sessionID: "test" as never } as Tool.Context;

    const data = await Effect.runPromise(
      found.start({ action: "remove", directory: other }, durable),
    );
    const done = await Effect.runPromise(found.wait(data, durable));

    expect(done.output.status).toBe("removed");
    expect(await Effect.runPromise(isDirectory(other))).toBe(false);

    const again = await Effect.runPromise(
      found.start({ action: "remove", directory: other }, durable),
    );
    const second = await Effect.runPromise(found.wait(again, durable));

    expect(second.output.status).toBe("already-gone");
  });
});
