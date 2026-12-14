import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Layer } from "effect";
import { worktrees, worktreesLayer } from "#tools/definitions/worktrees";
import { Process } from "#tools/process";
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
 * This project's own shape: a bare repository, with the trunk and its siblings cut
 * from it. The bare entry is what the host used to be handed, because the tool passed
 * no `from` and the host fell back to the project row.
 *
 * `branch` is the trunk's name, because a project's trunk is not reliably `main`.
 */
const bareLayout = async (branch = "main") => {
  const base = `${TMP}/spectre-start-${process.pid}-${seq++}`;
  roots.push(base);
  const bare = `${base}/spectre`;
  const main = `${base}/spectre-worktrees/${branch}`;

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
  await git(main, ["update-ref", `refs/remotes/origin/${branch}`, "HEAD"]);
  await Bun.$`rm -rf ${`${base}/seed`}`.quiet();

  // `base` as the shell spells it, and as git reports it. On macOS TMPDIR is
  // `/var/...` and git resolves that to `/private/var/...`, and the tool builds its
  // root from git's own paths, so the guard below has to compare resolved spellings.
  return { base, resolved: realpathSync(base), bare, main, trunk: main };
};

/**
 * The host's discovery step at v2.1.1 (`packages/core/src/git.ts`): walk up from the
 * source directory for a `.git` entry, then `rev-parse` in its parent. A bare
 * repository has no `.git`, so the walk leaves the repository and the parse fails.
 * Reproduced here rather than stubbed, because the whole point is which directory the
 * tool hands over.
 */
const discover = (start: string) => {
  let at = start;
  while (true) {
    if (existsSync(join(at, ".git"))) return at;
    const up = dirname(at);
    if (up === at) return undefined;
    at = up;
  }
};

type CreateInput = {
  readonly from?: string;
  readonly directory: string;
  readonly name?: string;
  readonly branch?: string;
};

/**
 * The host's create, with the fallback it applies when `from` is absent
 * (`packages/core/src/worktree.ts` at v2.1.1: `input.from ?? row.worktree`). The
 * project row for a bare-backed project is the bare repository, so a tool that omits
 * `from` gets the failure this file exists to catch.
 */
const host = (
  projectRow: string,
  inside: string,
  options: { blind?: boolean; refuseMove?: boolean } = {},
) => {
  const asked: Array<CreateInput> = [];
  const create = (input: CreateInput) =>
    Effect.suspend(() => {
      asked.push(input);
      // `blind` drops `from` the way the tool did before it passed one, so the
      // failure being fixed is exercised rather than described.
      const source = options.blind === true ? projectRow : (input.from ?? projectRow);
      const found = discover(source);
      if (found === undefined)
        return Effect.fail({
          _tag: "Worktree.DirectoryUnavailableError",
          directory: AbsolutePath.make(source),
        });

      const at = join(input.directory, input.name ?? "unnamed");
      // The tool hands this path straight back to `attachBranch`, which spawns git
      // with it as a cwd. A fake that returned the wrong directory once made this
      // suite create a branch in the repository it was run from, so the path is
      // checked here rather than trusted.
      if (!at.startsWith(`${inside}/`))
        return Effect.fail({
          _tag: "Worktree.OperationError",
          message: `refusing to create ${at}: outside the fixture ${inside}`,
          directory: AbsolutePath.make(at),
        });

      return Effect.promise(async () => {
        const added = await git(found, [
          "worktree",
          "add",
          "--detach",
          "-q",
          at,
          input.branch ?? "HEAD",
        ]);
        return added.code === 0 ? { directory: AbsolutePath.make(at) } : undefined;
      }).pipe(
        Effect.flatMap((made) =>
          made === undefined
            ? Effect.fail({
                _tag: "Worktree.OperationError",
                message: "git worktree add failed",
                directory: AbsolutePath.make(at),
              })
            : Effect.succeed(made),
        ),
      );
    });

  const moved: Array<string> = [];

  return {
    asked,
    create,
    moved,
    context: (sessionDirectory: string) =>
      ({
        permission: allowPermission(),
        location: {
          project: {
            id: "test",
            directory: AbsolutePath.make(projectRow),
            canonical: AbsolutePath.make(projectRow),
          },
        },
        session: {
          get: () => Effect.succeed({ location: { directory: sessionDirectory } }),
          move: ({ directory }: { directory: string }) =>
            options.refuseMove === true
              ? Effect.fail(new Error("the host refused the move"))
              : Effect.sync(() => {
                  moved.push(directory);
                  return {};
                }),
        },
        worktree: { create },
      }) as unknown as Plugin.Context,
  };
};

type Outcome =
  | {
      readonly status: "opened";
      readonly directory: string;
      readonly branch: string;
      readonly cut: string;
      readonly head: string;
    }
  | {
      /**
       * Its own arm rather than one of the refusals below, because the tool returns the
       * directory with it. `Unverified` in the tool's schema carries `directory` for the same
       * reason: the worktree exists and it is the evidence a reader needs, so a test typing
       * this as a bare refusal cannot ask where it is.
       */
      readonly status: "unverified";
      readonly directory: string;
      readonly problems: string;
    }
  | {
      readonly status: "rejected" | "failed" | "removed" | "already-gone";
      readonly problems: string;
    };

const start = async (
  fake: ReturnType<typeof host>,
  sessionDirectory: string,
  name: string,
  options: { base?: string; branch?: string; detached?: boolean } = {},
) => {
  const { base, branch, detached } = options;
  const result = await Effect.runPromise(
    worktrees(fake.context(sessionDirectory)).execute(
      {
        action: "start",
        name,
        ...(base === undefined ? {} : { base }),
        ...(branch === undefined ? {} : { branch }),
        ...(detached === undefined ? {} : { detached }),
      },
      { ...context, sessionID: "test" as never },
    ),
  );
  return result.output as Outcome;
};

const phases = (fake: ReturnType<typeof host>, sessionDirectory: string) => {
  const found = Tool.durablePhases(worktrees(fake.context(sessionDirectory)).execute);
  if (found === undefined) throw new Error("expected durable phases");
  return found as unknown as {
    start: (
      input: { action: "start"; name: string },
      context: Tool.Context,
    ) => Effect.Effect<never, Tool.Error>;
    wait: (data: never, context: Tool.Context) => Effect.Effect<{ output: Outcome }, Tool.Error>;
  };
};

const durableContext = { ...context, sessionID: "test" as never } as Tool.Context;

afterAll(async () => {
  for (const one of roots) await Bun.$`rm -rf ${one}`.quiet();
});

describe("start against a bare repository", () => {
  test("a base one commit behind the checkout still opens", async () => {
    const { resolved, bare, main } = await bareLayout();
    // Move the checkout on, so `main` and the checkout's HEAD are different
    // commits. A worktree cut one behind is correct, and reading the checkout's
    // HEAD as the expectation called that a mismatch and left it `unverified`.
    await Bun.write(`${main}/a.txt`, "two\n");
    await git(main, ["add", "."]);
    await git(main, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "second"]);
    await git(main, ["push", "-q", bare, "HEAD:refs/heads/main"]);

    const fake = host(bare, resolved);
    const outcome = await start(fake, main, "fix-login", { base: "main~1" });

    expect(outcome.status).toBe("opened");
  });

  test("it hands the host a source the host can find a repository in", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "fix-login");

    expect(fake.asked.length).toBe(1);
    // The oracle is the host's own command, not a spelling of the path: this is the
    // `rev-parse` `discover` runs once it has walked up to a `.git`.
    const asked = fake.asked[0]!;
    const probe = await git(asked.from!, [
      "rev-parse",
      "--git-dir",
      "--git-common-dir",
      "--show-toplevel",
    ]);
    expect(probe.code).toBe(0);
    expect(outcome.status).toBe("opened");
  });

  test("the bare repository is the one directory the host cannot use", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);
    await start(fake, main, "fix-login");

    // Without this, the first test would also pass against a tool that handed over
    // something useless, because the fixture's own discovery is never consulted.
    expect(discover(bare)).toBeUndefined();
    const fromBare = await git(bare, [
      "rev-parse",
      "--git-dir",
      "--git-common-dir",
      "--show-toplevel",
    ]);
    expect(fromBare.code).not.toBe(0);
  });

  test("the worktree it opens is on the branch it was asked for", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "fix-login");

    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.problems}`);
    const branch = await git(outcome.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(branch.out).toBe("fix-login");
    expect(fake.moved).toEqual([outcome.directory]);
  });

  test("the reflog it leaves names a branch, not HEAD", async () => {
    const { resolved, bare, main } = await bareLayout();
    // `origin/HEAD` is the first ref the base resolver tries, so it is what a
    // worktree opened without a named base is cut from. OpenCode reads a new
    // branch's reflog to recover the review base and refuses a hint of `HEAD`
    // or anything ending in `/HEAD`
    // (`packages/core/src/plugin/vcs/git.ts` at v2.1.1). Switching off the
    // detached HEAD the host leaves behind records exactly `HEAD`, so every
    // worktree this tool opened had an unrecoverable base until one was chosen
    // by hand.
    await git(main, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "fix-login");

    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.problems}`);
    expect(outcome.cut).toBe("origin/HEAD");
    const reflog = await git(outcome.directory, [
      "reflog",
      "show",
      "--format=%gs",
      `refs/heads/${outcome.branch}`,
    ]);
    expect(reflog.code).toBe(0);
    expect(reflog.out.split("\n")[0]).toBe("branch: Created from refs/remotes/origin/main");
  });

  test("a base that names no branch still opens the worktree", async () => {
    const { resolved, bare, main } = await bareLayout();
    // `main~1` needs a parent commit to name, and it is a revision expression
    // rather than a branch, so it cannot become a reflog hint either way.
    await Bun.write(`${main}/a.txt`, "two\n");
    await git(main, ["add", "."]);
    await git(main, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "second"]);
    await git(main, ["push", "-q", bare, "HEAD:refs/heads/main"]);
    const fake = host(bare, resolved);

    // The worktree is still the thing that matters: refusing here would cost a
    // directory to save one reflog line, and the reflog is only ever a
    // convenience for the diff viewer.
    const outcome = await start(fake, main, "fix-login", { base: "main~1" });

    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.problems}`);
    const branch = await git(outcome.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(branch.out).toBe("fix-login");
  });

  test("a supplied base that does not resolve is refused naming it, not the defaults", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "fix-login", { base: "no-such-base-xyz" });

    expect(outcome.status).toBe("rejected");
    if (outcome.status !== "rejected") throw new Error("expected rejected");
    // The lie this fixes: the old message claimed the four defaults were tried
    // and told the caller to pass `base` explicitly, after it just did.
    expect(outcome.problems).toContain('"no-such-base-xyz"');
    expect(outcome.problems).not.toContain("origin/HEAD");
    expect(outcome.problems).not.toContain("pass `base` explicitly");
    // Nothing was created for a refusal.
    expect(fake.asked.length).toBe(0);
  });

  test("it refuses the same call when the project row is the bare repository and no source is named", async () => {
    const { resolved, bare, main } = await bareLayout();
    const named = await start(host(bare, resolved), main, "with-from");
    expect(named.status).toBe("opened");

    // The regression this fixes, run as its own case: a host that gets the project
    // row and no `from` cannot find a repository, so the start cannot be opened.
    const blind = await start(host(bare, resolved, { blind: true }), main, "without-from");
    expect(blind.status).toBe("failed");
  });
});

const startWithPr = async (
  fake: ReturnType<typeof host>,
  sessionDirectory: string,
  name: string,
  options: {
    base?: string;
    dependsOn?: string | number;
    allowUnmergedReason?: string;
  },
  pr: Record<string, unknown>,
) => {
  const real = await Effect.runPromise(
    Effect.gen(function* () {
      return yield* Process;
    }).pipe(Effect.provide(Process.layer)),
  );
  const layer = Layer.succeed(Process)({
    available: () => Effect.succeed(true),
    run: (input) =>
      input.command === "gh"
        ? Effect.succeed({ out: JSON.stringify(pr), err: "", code: 0 })
        : real.run(input),
  });
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const built = yield* Layer.build(
          worktreesLayer(fake.context(sessionDirectory)).pipe(Layer.provideMerge(layer)),
        );
        const tool = worktrees(fake.context(sessionDirectory), built);
        const result = yield* tool.execute(
          {
            action: "start",
            name,
            ...(options.base === undefined ? {} : { base: options.base }),
            ...(options.dependsOn === undefined ? {} : { dependsOn: options.dependsOn }),
            ...(options.allowUnmergedReason === undefined
              ? {}
              : { allowUnmergedReason: options.allowUnmergedReason }),
          },
          { ...context, sessionID: "test" as never },
        );
        return result.output as Outcome;
      }),
    ),
  );
};

const open227 = { number: 227, state: "OPEN", headRefName: "low-level-review" };

/** The dependency branch with a commit the trunk does not hold. */
const depBranch = async (main: string) => {
  await git(main, ["switch", "-qc", "low-level-review"]);
  await Bun.write(`${main}/dep.txt`, "dep\n");
  await git(main, ["add", "dep.txt"]);
  await git(main, [
    "-c",
    "user.email=t@t",
    "-c",
    "user.name=t",
    "commit",
    "-q",
    "-m",
    "dependency work",
  ]);
  await git(main, ["switch", "-q", "main"]);
};

describe("a start that declares an unmerged dependency", () => {
  test("cut from the trunk it is refused naming the dependency and the stack fix", async () => {
    const { resolved, bare, main } = await bareLayout();
    await depBranch(main);
    const fake = host(bare, resolved);

    const outcome = await startWithPr(fake, main, "open-in-trace-bdd", { dependsOn: 227 }, open227);

    expect(outcome.status).toBe("rejected");
    if (outcome.status !== "rejected") throw new Error("expected rejected");
    expect(outcome.problems).toContain("227");
    expect(outcome.problems).toContain('base: "low-level-review"');
    expect(fake.asked.length).toBe(0);
  });

  test("cut from the dependency branch it opens stacked on it", async () => {
    const { resolved, bare, main } = await bareLayout();
    await depBranch(main);
    const fake = host(bare, resolved);

    const outcome = await startWithPr(
      fake,
      main,
      "open-in-trace-bdd",
      { dependsOn: 227, base: "low-level-review" },
      open227,
    );

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.problems}`);
    expect(outcome.cut).toBe("low-level-review");
  });

  test("a stated reason for independent work opens off the trunk", async () => {
    const { resolved, bare, main } = await bareLayout();
    await depBranch(main);
    const fake = host(bare, resolved);

    const outcome = await startWithPr(
      fake,
      main,
      "open-in-trace-bdd",
      { dependsOn: 227, allowUnmergedReason: "bug reproduced on trunk" },
      open227,
    );

    expect(outcome.status).toBe("opened");
  });

  test("a merged dependency opens off the trunk", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);

    const outcome = await startWithPr(
      fake,
      main,
      "open-in-trace-bdd",
      { dependsOn: 227 },
      { ...open227, state: "MERGED" },
    );

    expect(outcome.status).toBe("opened");
  });
});

/**
 * A `master`-default repository is the same shape with one word changed, and the tool
 * used to refuse it because every guard looked for a row whose branch is exactly
 * `main`. The trunk is whatever `origin/HEAD` names, or the branch that is there.
 */
describe("start against a master-default repository", () => {
  test("it opens a worktree instead of refusing to place the session on main", async () => {
    const { resolved, bare, trunk } = await bareLayout("master");
    const fake = host(bare, resolved);

    const outcome = await start(fake, trunk, "fix-login");

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.problems}`);
    expect(fake.moved).toEqual([outcome.directory]);
    const on = await git(outcome.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(on.out).toBe("fix-login");
  });
});

/**
 * A branch that exists and that no worktree holds is work waiting to be picked up.
 * This used to be a refusal, and the refusal is why `playbook-opening-a-pr` taught a
 * raw `git worktree add` as the way round it — a command that makes the directory and
 * leaves the session in main, which is the mess this whole rule exists to prevent.
 */
describe("start picking up a branch that already exists", () => {
  /**
   * A branch that is one commit ahead of main and that nothing has checked out.
   * Detached, because a commit on a detached HEAD is on no branch, so the branch ref
   * can be moved to it without any worktree ever holding the branch.
   */
  const orphaned = async () => {
    const layout = await bareLayout();
    await git(layout.main, ["checkout", "-q", "--detach"]);
    await Bun.write(`${layout.main}/a.txt`, "three\n");
    await git(layout.main, ["add", "."]);
    await git(layout.main, [
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-q",
      "-m",
      "third",
    ]);
    const tip = (await git(layout.main, ["rev-parse", "HEAD"])).out;
    await git(layout.bare, ["branch", "-f", "pick-up", tip]);
    await git(layout.main, ["checkout", "-q", "main"]);
    return { ...layout, tip, mainTip: (await git(layout.main, ["rev-parse", "HEAD"])).out };
  };

  test("it opens a worktree on the branch and moves this session into it", async () => {
    const { resolved, bare, main, tip, mainTip } = await orphaned();
    // The two tips differ, so a tool that cut the worktree from main instead of from
    // the branch reads a head that is not the expected one and cannot call it opened.
    expect(tip).not.toBe(mainTip);
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "pick-up", { branch: "pick-up" });

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.problems}`);
    expect(outcome.cut).toBe("pick-up");
    expect(outcome.head).toBe(tip);
    expect(fake.moved).toEqual([outcome.directory]);
    const on = await git(outcome.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(on.out).toBe("pick-up");
  });

  test("it needs no base, because a migration is cut from the branch", async () => {
    const { resolved, bare, main } = await orphaned();
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "pick-up", {
      branch: "pick-up",
      base: "no-such-base-xyz",
    });

    expect(outcome.status).toBe("opened");
  });

  test("a branch a worktree already holds is refused, and the message says where it is", async () => {
    const { resolved, bare, main } = await orphaned();
    const holding = `${resolved}/spectre-worktrees/other`;
    await git(bare, ["worktree", "add", "-q", holding, "pick-up"]);
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "pick-up", { branch: "pick-up" });

    expect(outcome.status).toBe("rejected");
    if (outcome.status !== "rejected") throw new Error("expected rejected");
    expect(outcome.problems).toContain("already checked out");
    expect(outcome.problems).toContain(holding);
    expect(fake.asked.length).toBe(0);
  });
});

/**
 * A worktree that exists but that this session did not enter is the state nobody plans for,
 * and it is the only status that says so without lying. `mismatch` is unit-tested in
 * `lifecycle.test.ts`; what had no test is the tool's reaction to a read that disagreed, which
 * is the claim the tool description makes in bold: the session was not moved.
 */
describe("start when the session cannot follow it in", () => {
  test("it says unverified, names the refusal, and leaves the directory for a reader", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved, { refuseMove: true });

    const outcome = await start(fake, main, "fix-login");

    expect(outcome.status).toBe("unverified");
    if (outcome.status !== "unverified")
      throw new Error(`expected unverified, got ${outcome.status}`);
    expect(outcome.problems).toContain("could not move into it");
    expect(outcome.problems).toContain("the host refused the move");
    // The directory is the evidence, so it stays. A tool that removed it here would destroy
    // the only thing a reader needs in order to decide what to do.
    expect(fake.asked).toHaveLength(1);
  });

  test("the worktree it refused to enter is on the branch and at the base commit", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved, { refuseMove: true });

    const outcome = await start(fake, main, "fix-login");

    // A bare `unverified` would pass against a tool that created a broken directory and then
    // reported the same status. This is what makes the status honest.
    if (outcome.status !== "unverified")
      throw new Error(`expected unverified, got ${outcome.status}`);
    const listing = await git(bare, ["worktree", "list", "--porcelain"]);
    const directory = outcome.directory;
    expect(listing.out).toContain(directory);
    const branch = await git(directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(branch.out).toBe("fix-login");
    const head = await git(directory, ["rev-parse", "HEAD"]);
    const base = await git(main, ["rev-parse", "HEAD"]);
    expect(head.out).toBe(base.out);
  });

  test("a refusal to move is not an opened, because opened means the session moved", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved, { refuseMove: true });

    const outcome = await start(fake, main, "fix-login");

    // The two statuses a caller branches on. A session that reads `opened` and assumes it is
    // in the worktree is standing in the old one, writing files nowhere.
    expect(outcome.status).not.toBe("opened");
    expect(fake.moved).toEqual([]);
  });
});

describe("start in detached mode", () => {
  test("opens on detached HEAD at base, creates zero local branches, and moves session", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);
    const branchesBefore = await git(bare, [
      "for-each-ref",
      "--format=%(refname:short)",
      "refs/heads",
    ]);

    const outcome = await start(fake, main, "audit-check", { detached: true });

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.status}`);
    expect(outcome.branch).toBe("(detached)");
    expect(fake.moved).toEqual([outcome.directory]);

    const headRef = await git(outcome.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(headRef.out).toBe("HEAD");

    const branchesAfter = await git(bare, [
      "for-each-ref",
      "--format=%(refname:short)",
      "refs/heads",
    ]);
    expect(branchesAfter.out).toBe(branchesBefore.out);
    expect(branchesAfter.out.split("\n")).toEqual(["main"]);
  });
});

/**
 * The resume shortcut answers on `join(root, name)` alone, and it runs before every
 * refusal. So anything a row happens to sit at under that path came back `opened`,
 * with no name check, no main-worktree rule, no one-worktree-per-session rule, and no
 * taken-name refusal. Each case below is a shape that shortcut used to accept.
 */
describe("start before the resume shortcut validates", () => {
  test("naming the main worktree detached is refused and leaves main on its branch", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "main", { detached: true });

    // The damage the shortcut did, read before the result it returned.
    const on = await git(main, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(on.out).toBe("main");
    expect(outcome.status).toBe("rejected");
    if (outcome.status !== "rejected") throw new Error("expected rejected");
    expect(outcome.problems).toContain("already exists");
    expect(fake.moved).toEqual([]);
    expect(fake.asked).toHaveLength(0);
  });

  test("naming the main worktree on a branch is refused, not opened", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "main");

    expect(outcome.status).toBe("rejected");
    expect(fake.moved).toEqual([]);
    expect(fake.asked).toHaveLength(0);
  });

  test("a name that climbs out of the root is refused before the host creates anything", async () => {
    const { resolved, bare } = await bareLayout();
    const third = `${resolved}/spectre-worktrees/third`;
    await git(bare, ["worktree", "add", "-q", third, "-b", "third", "main"]);
    // `join(root, "../other")` is this row, so the shortcut resumed it rather than
    // treating the name as invalid. It also sits outside the tool's root.
    const outside = `${resolved}/other`;
    await git(bare, ["worktree", "add", "--detach", "-q", outside, "main"]);
    const fake = host(bare, resolved);

    const outcome = await start(fake, third, "../other", { detached: true });

    expect(outcome.status).toBe("rejected");
    if (outcome.status !== "rejected") throw new Error("expected rejected");
    expect(outcome.problems).toContain("lowercase kebab-case");
    expect(fake.asked).toHaveLength(0);
    expect(fake.moved).toEqual([]);
  });

  test("a session in a third worktree naming that worktree is wrong-session", async () => {
    const { resolved, bare } = await bareLayout();
    const third = `${resolved}/spectre-worktrees/third`;
    await git(bare, ["worktree", "add", "-q", third, "-b", "third", "main"]);
    const fake = host(bare, resolved);

    const outcome = await start(fake, third, "third");

    expect(outcome.status).toBe("rejected");
    if (outcome.status !== "rejected") throw new Error("expected rejected");
    expect(outcome.problems).toContain("not the main worktree");
    expect(fake.asked).toHaveLength(0);
    expect(fake.moved).toEqual([]);
  });

  test("a worktree this tool owns still resumes when the session is in main", async () => {
    const { resolved, bare, main } = await bareLayout();
    const owned = `${resolved}/spectre-worktrees/fix-login`;
    await git(bare, ["worktree", "add", "-q", owned, "-b", "fix-login", "main"]);
    const fake = host(bare, resolved);

    const outcome = await start(fake, main, "fix-login");

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.status}`);
    expect(outcome.directory).toBe(owned);
    expect(fake.asked).toHaveLength(0);
    expect(fake.moved).toEqual([owned]);
  });
});

describe("start through the durable start and wait phases", () => {
  test("start creates and wait finishes it, then moves the session", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);
    const found = phases(fake, main);

    const data = await Effect.runPromise(
      found.start({ action: "start", name: "fix-login" }, durableContext),
    );
    const wire = JSON.parse(JSON.stringify(data));
    const done = await Effect.runPromise(found.wait(wire as never, durableContext));

    expect(done.output.status).toBe("opened");
    if (done.output.status !== "opened")
      throw new Error(`expected opened, got ${done.output.status}`);
    expect(fake.asked).toHaveLength(1);
    expect(fake.moved).toEqual([done.output.directory]);
    const on = await git(done.output.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(on.out).toBe("fix-login");
  });

  test("a second start after a suspend during start resumes its own worktree", async () => {
    const { resolved, bare, main } = await bareLayout();
    const fake = host(bare, resolved);
    const found = phases(fake, main);

    const first = (await Effect.runPromise(
      found.start({ action: "start", name: "fix-login" }, durableContext),
    )) as unknown as { directory: string };
    const second = await Effect.runPromise(
      found.start({ action: "start", name: "fix-login" }, durableContext),
    );
    const done = await Effect.runPromise(found.wait(second, durableContext));

    expect(done.output.status).toBe("opened");
    if (done.output.status !== "opened")
      throw new Error(`expected opened, got ${done.output.status}`);
    expect(done.output.directory).toBe(first.directory);
    expect(fake.asked).toHaveLength(1);
    const listing = await git(bare, ["worktree", "list", "--porcelain"]);
    const rows = listing.out.split("\n").filter((line) => line === `worktree ${first.directory}`);
    expect(rows).toHaveLength(1);
    const on = await git(done.output.directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(on.out).toBe("fix-login");
  });

  test("a new worktree receives the session spectre.json when the committed one differs", async () => {
    const { resolved, bare, main } = await bareLayout();
    const committed = JSON.stringify({ models: { old: "acme/falcon-mini" } });
    const session = JSON.stringify({ models: { current: "acme/falcon-max" } });
    await Bun.write(`${main}/spectre.json`, committed);
    await git(main, ["add", "spectre.json"]);
    await git(main, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "config"]);
    await git(main, ["push", "-q", bare, "HEAD:refs/heads/main"]);
    // The session configuration now differs from the committed file.
    await Bun.write(`${main}/spectre.json`, session);

    const fake = host(bare, resolved);
    const outcome = await start(fake, main, "cfg-copy", { base: "main" });

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.status}`);
    expect(await Bun.file(`${outcome.directory}/spectre.json`).text()).toBe(session);
    const dirty = await git(outcome.directory, ["status", "--porcelain", "--", "spectre.json"]);
    expect(dirty.out).not.toBe("");
  });

  test("a new worktree keeps a committed spectre.json that already matches the session one", async () => {
    const { resolved, bare, main } = await bareLayout();
    const body = JSON.stringify({ models: { same: "acme/falcon-mini" } });
    await Bun.write(`${main}/spectre.json`, body);
    await git(main, ["add", "spectre.json"]);
    await git(main, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "config"]);
    await git(main, ["push", "-q", bare, "HEAD:refs/heads/main"]);

    const fake = host(bare, resolved);
    const outcome = await start(fake, main, "cfg-same", { base: "main" });

    expect(outcome.status).toBe("opened");
    if (outcome.status !== "opened") throw new Error(`expected opened, got ${outcome.status}`);
    const dirty = await git(outcome.directory, ["status", "--porcelain", "--", "spectre.json"]);
    expect(dirty.out).toBe("");
  });
});
