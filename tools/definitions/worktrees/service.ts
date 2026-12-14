import { basename, join, sep } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import { Goal } from "@opencode/schema/goal";
import { AbsolutePath } from "@opencode/schema/schema";
import type { Session } from "@opencode/schema/session";
import { Context, Effect, Layer } from "effect";
import { FILE_NAME, inheritedConfigPath } from "#tools/definitions/routing/locate";
import { canonical } from "#tools/paths";
import { Process } from "#tools/process";
import {
  BASES,
  branchState as branchStateOf,
  type Dependency,
  escort,
  isLedgerOnlyPorcelain,
  LEDGER_PATH,
  mismatch,
  refusal as policyRefusal,
  prFor,
  type Reads,
  startProblem,
  type Tracked,
  trackedChanges,
  trackedOf,
} from "./classify";
import {
  type BeginResult,
  encodeOutput,
  encodeStart,
  type OutputValue,
  type RemoveInput,
  rejected,
  type StartData,
  type StartInput,
} from "./contract";
import {
  answered,
  attachBranch,
  bareOf,
  branchExists,
  commitOf,
  currentBranch,
  dependencyOf,
  detachHead,
  firstResolving,
  git,
  head,
  hostRefusal,
  isAncestor,
  isWorktree,
  type ListedWorktree,
  listed,
  type PullRequest,
  pullRequests,
  resolves,
  rootFor,
  stacksOn,
  statusPorcelain,
  takeBranch,
  toplevel,
  trunkOf,
} from "./read";
import type { Branch, Landing, Standing } from "./return/home";
import { isDirectory } from "./return/standing";
import { audit, type Report } from "./survey";

interface WorktreesInterface {
  readonly begin: (
    input: StartInput,
    sessionID: Session.ID | undefined,
  ) => Effect.Effect<BeginResult, never, Process>;
  readonly finish: (data: StartData) => Effect.Effect<OutputValue, never, Process>;
  readonly audit: (repo: string) => Effect.Effect<Report, never, Process>;
  readonly remove: (
    input: RemoveInput,
    sessionID: Session.ID | undefined,
  ) => Effect.Effect<OutputValue, never, Process>;
  readonly standing: (sessionID: Session.ID) => Effect.Effect<Standing | undefined, never, Process>;
}

export class Worktrees extends Context.Service<Worktrees, WorktreesInterface>()(
  "spectre/Worktrees",
) {}

type Where =
  | { readonly kind: "found"; readonly directory: string }
  | { readonly kind: "no-session" }
  | { readonly kind: "unreadable" };

const whereIs = (
  ctx: Plugin.Context,
  sessionID: Session.ID | undefined,
): Effect.Effect<Where, never, Process> =>
  Effect.gen(function* () {
    if (sessionID === undefined) return { kind: "no-session" } satisfies Where;
    const found = yield* Effect.result(ctx.session.get({ sessionID }));
    if (found._tag === "Failure") return { kind: "unreadable" } satisfies Where;
    const directory = yield* toplevel(found.success.location.directory);
    return directory === undefined ? { kind: "unreadable" } : { kind: "found", directory };
  });

const prepareWorktree = Effect.fn("spectre.worktrees.prepare")(function* (
  directory: string,
  cut: string,
  branch: string,
  existing: boolean,
  detached: boolean,
) {
  const attached = detached
    ? yield* detachHead(directory, cut)
    : existing
      ? yield* takeBranch(directory, branch)
      : yield* attachBranch(directory, branch, cut);
  if (attached.ran && attached.code === 0) return undefined;
  const detail = attached.err || (attached.ran ? attached.out : "");
  return detached
    ? `created worktree but could not detach HEAD at ${cut}: ${detail}. Left intact, and this session has not moved.`
    : `created on a detached HEAD and could not get onto ${branch}: ${detail}. Left intact, and this session has not moved.`;
});

const verifyWorktree = Effect.fn("spectre.worktrees.verify")(function* (
  projectDirectory: string,
  directory: string,
  expected: string,
  branch: string,
  detached: boolean,
) {
  const [after, gotHead, gotBranch] = yield* Effect.all(
    [listed(projectDirectory), head(directory), currentBranch(directory)],
    { concurrency: "unbounded" },
  );
  const reads: Reads = {
    listed: after.kind === "listed" && after.rows.some((one) => one.directory === directory),
    head: gotHead.kind === "read" ? gotHead.value : undefined,
    expected,
    branch: gotBranch.kind === "read" ? gotBranch.value : undefined,
    wanted: detached ? "HEAD" : branch,
  };
  return {
    wrong: mismatch(reads),
    head: gotHead.kind === "read" ? gotHead.value : gotHead.why,
  };
});

const clearLedgerScratch = Effect.fn("spectre.worktrees.ledger.clear")(function* (
  directory: string,
) {
  const treeStatus = yield* statusPorcelain(directory);
  if (!answered(treeStatus) || !isLedgerOnlyPorcelain(treeStatus.out)) return undefined;
  const file = Bun.file(`${directory}/${LEDGER_PATH}`);
  const present = yield* Effect.result(
    Effect.tryPromise({ try: () => file.exists(), catch: (cause) => cause }),
  );
  if (present._tag === "Failure" || !present.success) return undefined;
  const saved = yield* Effect.result(
    Effect.tryPromise({ try: () => file.bytes(), catch: (cause) => cause }),
  );
  if (saved._tag === "Failure") return undefined;
  yield* Effect.result(Effect.tryPromise({ try: () => file.delete(), catch: (cause) => cause }));
  return saved.success;
});

const resumeCut = Effect.fn("spectre.worktrees.start.resumeCut")(function* (
  projectDirectory: string,
  directory: string,
  requested: string | undefined,
) {
  if (requested !== undefined) return requested;
  const at = yield* head(directory);
  if (at.kind !== "read") return "HEAD";
  for (const candidate of BASES) {
    const resolved = yield* commitOf(projectDirectory, candidate);
    if (resolved.kind === "read" && resolved.value === at.value) return candidate;
  }
  return at.value;
});

type Resume = {
  readonly input: StartInput;
  readonly sessionID: Session.ID | undefined;
  readonly projectDirectory: string;
  readonly root: string;
  readonly main: string | undefined;
  readonly rows: ReadonlyArray<ListedWorktree>;
  readonly branch: string;
  readonly detached: boolean;
};

const resumeOwned = (ctx: Plugin.Context, resume: Resume) =>
  Effect.gen(function* () {
    const mine = resume.rows.find((one) => one.directory === join(resume.root, resume.input.name));
    if (
      mine === undefined ||
      mine.directory === resume.main ||
      !mine.directory.startsWith(`${resume.root}${sep}`)
    )
      return undefined;

    const placed = yield* whereIs(ctx, resume.sessionID);
    if (
      resume.sessionID !== undefined &&
      (placed.kind !== "found" || placed.directory !== resume.main)
    )
      return undefined;

    const on = yield* currentBranch(mine.directory);
    const where = on.kind === "read" ? on.value : undefined;
    if (where !== "HEAD" && where !== resume.branch) return undefined;

    const cut =
      where === resume.branch
        ? resume.branch
        : yield* resumeCut(resume.projectDirectory, mine.directory, resume.input.base);
    const expected = yield* commitOf(resume.projectDirectory, cut);
    return {
      kind: "start" as const,
      input: encodeStart(resume.input),
      sessionID: resume.sessionID ?? null,
      directory: mine.directory,
      branch: resume.branch,
      cut,
      detached: resume.detached,
      expected: expected.kind === "read" ? expected.value : "",
    } satisfies BeginResult;
  });

const answer = (output: OutputValue): BeginResult => ({
  kind: "answer",
  output: encodeOutput(output),
});

const beginStart = (ctx: Plugin.Context) =>
  Effect.fn("spectre.worktrees.start")(function* (
    input: StartInput,
    sessionID: Session.ID | undefined,
  ) {
    const projectDirectory = ctx.location.project.directory;
    const detached = input.detached === true;
    const branch = input.branch ?? input.name;

    // The resume shortcut below answers on a path match alone, so the name and branch
    // are checked before it can. The same check runs again inside `policyRefusal`, and
    // this one is what keeps an invalid name from reaching the shortcut first.
    const invalid = startProblem(input.name, branch);
    if (invalid !== undefined) return answer(rejected(invalid));

    const listing = yield* listed(projectDirectory);
    if (listing.kind === "no-repository") return answer(rejected(listing.why));
    const rows = listing.rows;
    const bare = bareOf(rows);
    const root = rootFor(bare ?? projectDirectory);

    const resumed = yield* resumeOwned(ctx, {
      input,
      sessionID,
      projectDirectory,
      root,
      main: trunkOf(rows)?.directory,
      rows,
      branch,
      detached,
    });
    if (resumed !== undefined) return resumed;

    const requestedBase = input.base;
    const [branchTaken, base, sessionWhere] = yield* Effect.all(
      [
        detached ? Effect.succeed(false) : branchExists(projectDirectory, branch),
        requestedBase === undefined
          ? firstResolving(projectDirectory, BASES)
          : Effect.flatMap(resolves(projectDirectory, requestedBase), (ok) =>
              Effect.succeed(ok ? requestedBase : undefined),
            ),
        whereIs(ctx, sessionID),
      ],
      { concurrency: "unbounded" },
    );

    if (sessionWhere.kind === "unreadable")
      return answer(
        rejected(
          "this session could not be read, so its directory is unknown. Open a session in the project's trunk worktree and call it again.",
        ),
      );
    const sessionDirectory = sessionWhere.kind === "found" ? sessionWhere.directory : undefined;

    const state = detached ? { kind: "new" as const } : branchStateOf(branch, branchTaken, rows);

    let dependency: Dependency | undefined;
    let dependencyStacks = false;
    if (input.dependsOn !== undefined && state.kind === "new") {
      dependency = yield* dependencyOf(projectDirectory, input.dependsOn);
      dependencyStacks =
        dependency.kind === "unmerged"
          ? yield* stacksOn(projectDirectory, base, dependency.branch)
          : false;
    }

    const blocked = policyRefusal({
      name: input.name,
      branch,
      root,
      rows,
      branchState: state,
      base,
      requestedBase: input.base,
      sessionDirectory,
      dependency,
      dependencyStacks,
      allowUnmergedReason: input.allowUnmergedReason,
    });
    if (blocked !== undefined) return answer(rejected(blocked.why));

    // A worktree is cut from the ref it is going to sit on, and that ref is the branch
    // when the branch is already there. Cutting a migration from `base` and switching to
    // the branch afterwards would work, and every read below would then be comparing the
    // branch's head against a commit that has nothing to do with it.
    const cut = state.kind === "existing" ? branch : base;
    if (cut === undefined)
      return answer(
        rejected(
          input.base === undefined
            ? `no base ref resolved; tried ${BASES.join(", ")}. Fetch, or pass \`base\` explicitly.`
            : `base "${input.base}" does not resolve; check the ref name, fetch, or pass a base that resolves.`,
        ),
      );

    if (sessionDirectory === undefined)
      return answer(
        rejected(
          "this call has no session, so there is nothing to move into the worktree. Open a session in the project's trunk worktree and call it again.",
        ),
      );

    // The worktree is cut from `cut`, so `cut` is what its head has to equal.
    // Reading the calling checkout's HEAD instead reports a mismatch for every
    // worktree cut anywhere but HEAD, so a base one commit behind came back
    // `unverified` with the worktree perfectly correct.
    const gotExpected = yield* commitOf(projectDirectory, cut);
    if (gotExpected.kind !== "read")
      return answer(rejected(`${cut} does not resolve to a commit in ${projectDirectory}`));

    const made = yield* Effect.result(
      ctx.worktree.create({
        projectID: ctx.location.project.id,
        directory: root,
        name: input.name,
        branch: cut,
        // `from` is the only field that names the repository to cut from, and the host
        // falls back to the project row when it is absent. That row is the bare
        // repository in this layout, and the host finds a repository by walking up for
        // a `.git` entry, which a bare repository does not have
        // (`packages/core/src/git.ts` at v2.5.1). Naming the session's own worktree
        // gives it a `.git` file pointing back at the bare one, and for an ordinary
        // checkout this is the same path the fallback would have used.
        from: AbsolutePath.make(sessionDirectory),
      }),
    );

    if (made._tag === "Failure") {
      // The host makes the parent directory before it creates anything and runs
      // the project's start command after the row is written, so a failure here
      // can still have landed a directory. Look before reporting nothing.
      const after = yield* listed(projectDirectory);
      const landed =
        after.kind === "listed"
          ? after.rows.find((one) => one.directory.endsWith(`/${input.name}`))
          : undefined;
      return answer({
        status: "failed",
        ...(landed === undefined ? {} : { directory: landed.directory }),
        problems: `the host failed to create the worktree: ${hostRefusal(made.failure).message}`,
      });
    }

    return {
      kind: "start" as const,
      input: encodeStart(input),
      sessionID: sessionID ?? null,
      directory: made.success.directory,
      branch,
      cut,
      detached,
      expected: gotExpected.value,
    } satisfies BeginResult;
  });

const copySessionConfig = (
  ctx: Plugin.Context,
  data: StartData,
): Effect.Effect<string | undefined, never, Process> =>
  Effect.gen(function* () {
    if (data.sessionID === null) return undefined;
    const origin = yield* whereIs(ctx, data.sessionID as Session.ID);
    const sourcePath =
      origin.kind === "found" ? yield* inheritedConfigPath(origin.directory) : undefined;
    if (sourcePath === undefined) return undefined;
    const source = yield* Effect.result(
      Effect.tryPromise({ try: () => Bun.file(sourcePath).text(), catch: (cause) => cause }),
    );
    if (source._tag === "Failure")
      return `the worktree is ready but the session configuration in ${sourcePath} could not be read, so it was not copied into the worktree. Left intact, and this session has not moved.`;

    const target = join(data.directory, FILE_NAME);
    const targetFile = Bun.file(target);
    const present = yield* Effect.result(
      Effect.tryPromise({ try: () => targetFile.exists(), catch: (cause) => cause }),
    );
    const exists = present._tag === "Success" && present.success;
    let identical = false;
    let dirtyTarget = false;
    if (exists) {
      const current = yield* Effect.result(
        Effect.tryPromise({ try: () => targetFile.text(), catch: (cause) => cause }),
      );
      identical = current._tag === "Success" && current.success === source.success;
      const treeStatus = yield* statusPorcelain(data.directory);
      dirtyTarget =
        answered(treeStatus) &&
        treeStatus.out.split("\n").some((line) => line.slice(3) === FILE_NAME);
    }
    if (identical || dirtyTarget) return undefined;
    const wrote = yield* Effect.result(
      Effect.tryPromise({
        try: () => Bun.write(target, source.success),
        catch: (cause) => cause,
      }),
    );
    if (wrote._tag === "Failure")
      return `the worktree is ready but the session configuration could not be copied to ${target}: ${String(wrote.failure)}. Left intact, and this session has not moved.`;
    return undefined;
  });

const finishStart = (ctx: Plugin.Context) =>
  Effect.fn("spectre.worktrees.start.finish")(function* (data: StartData) {
    const projectDirectory = ctx.location.project.directory;
    const { directory, cut, branch, detached, expected } = data;

    const on = yield* currentBranch(directory);
    const already = on.kind === "read" && (detached ? on.value === "HEAD" : on.value === branch);

    if (!already) {
      const existing = detached ? false : yield* branchExists(projectDirectory, branch);
      const prepError = yield* prepareWorktree(directory, cut, branch, existing, detached);
      if (prepError !== undefined)
        return {
          status: "unverified" as const,
          directory,
          problems: prepError,
        } satisfies OutputValue;
    }

    const verified = yield* verifyWorktree(projectDirectory, directory, expected, branch, detached);
    if (verified.wrong !== undefined)
      return {
        status: "unverified" as const,
        directory,
        problems: `${verified.wrong}. Left intact, and this session has not moved.`,
      } satisfies OutputValue;

    const copyProblem = yield* copySessionConfig(ctx, data);
    if (copyProblem !== undefined)
      return {
        status: "unverified" as const,
        directory,
        problems: copyProblem,
      } satisfies OutputValue;

    if (data.sessionID !== null) {
      const moved = yield* Effect.result(
        ctx.session.move({
          sessionID: data.sessionID as Session.ID,
          directory: AbsolutePath.make(directory),
        }),
      );
      if (moved._tag === "Failure")
        return {
          status: "unverified" as const,
          directory,
          problems: `the worktree is ready but this session could not move into it: ${String(moved.failure)}. Work in it explicitly rather than assuming the move happened.`,
        } satisfies OutputValue;
    }

    return {
      status: "opened" as const,
      directory,
      branch: detached ? "(detached)" : branch,
      cut,
      head: verified.head,
    } satisfies OutputValue;
  });

const escortSession = (ctx: Plugin.Context) =>
  Effect.fn("spectre.worktrees.escort")(function* (
    sessionID: Session.ID | undefined,
    target: string,
    rows: ReadonlyArray<ListedWorktree>,
  ) {
    const placed = yield* whereIs(ctx, sessionID);
    const plan = escort({
      sessionDirectory: placed.kind === "found" ? placed.directory : undefined,
      target,
      rows,
    });
    if (plan.kind === "nowhere") return { kind: "refused" as const, problems: plan.why };
    if (plan.kind === "stay" || sessionID === undefined) return { kind: "clear" as const };

    const moved = yield* Effect.result(
      ctx.session.move({ sessionID, directory: AbsolutePath.make(plan.to) }),
    );
    return moved._tag === "Failure"
      ? {
          kind: "refused" as const,
          problems: `this session is in ${target}, which is the directory being removed, and it could not be moved to ${plan.to}: ${String(moved.failure)}. Nothing was removed.`,
        }
      : { kind: "moved" as const, to: plan.to };
  });

const goalHolding = (ctx: Plugin.Context) =>
  Effect.fn("spectre.worktrees.goal")(function* (
    sessionID: Session.ID | undefined,
    target: string,
  ) {
    if (sessionID === undefined) return undefined;

    const session = yield* Effect.result(ctx.session.get({ sessionID }));
    if (session._tag === "Failure")
      return "This session could not be read, and a read that did not answer is not proof that it is not standing in the target. Run /goal to inspect it, then remove. Nothing was removed.";

    const where = yield* toplevel(session.success.location.directory);
    if (where === undefined)
      return "This session's working directory could not be placed, and a place that did not answer is not proof that it is not the target. Run /goal to inspect it, then remove. Nothing was removed.";
    if (where !== target) return undefined;

    const read = yield* Effect.result(ctx.rpc(Goal.Definition).get({ sessionID }));
    if (read._tag === "Failure")
      return "This session's goal could not be read, and a read that did not answer is not proof that no goal is running. Run /goal to inspect it, then remove. Nothing was removed.";

    const goal = read.success;
    if (goal?.status === "active")
      return `This session's goal ${goal.id} is active in ${target}. Run /goal clear first: removing the worktree under a live goal would move the loop to the trunk and lose the tree it was working in. Nothing was removed.`;
    if (goal?.status === "paused")
      return `This session's goal ${goal.id} is paused in ${target}. Run /goal resume to continue in this tree, or /goal clear to abandon the goal before removing it. Nothing was removed.`;
    return undefined;
  });

const standingReads = (directory: string, rows: ReadonlyArray<ListedWorktree>) =>
  Effect.gen(function* () {
    const [onDisk, named] = yield* Effect.all([isWorktree(directory), currentBranch(directory)], {
      concurrency: "unbounded",
    });
    return {
      onDisk,
      listed: rows.some((one) => one.directory === directory),
      branch: named.kind === "read" && named.value !== "HEAD" ? named.value : undefined,
    };
  });

/**
 * A detached HEAD is the only ref to the commits made on it. `git worktree remove`
 * deletes the directory and leaves no branch behind, so a clean worktree whose HEAD
 * carries commits no branch holds loses them, and "clean" only ever said the tree had
 * no edits. The removal proceeds only when git proves the commit is already on the
 * trunk; a check that did not answer is not that proof.
 */
const detachedRefusal = (directory: string, rows: ReadonlyArray<ListedWorktree>) =>
  Effect.gen(function* () {
    const target = rows.find((one) => one.directory === directory);
    const at = target?.head;
    const trunk = trunkOf(rows)?.directory;
    if (at === undefined || trunk === undefined) {
      const missing =
        at === undefined
          ? "git lists no HEAD commit for it"
          : "git lists no worktree on main to compare it against";
      return `This worktree is detached, and ${missing}, so whether its commit is already on the trunk could not be read. A detached HEAD is the only ref to the commits made on it, and an unread answer is not proof that it holds none. Nothing was removed.`;
    }

    const short = at.slice(0, 7);
    const trunkHead = yield* head(trunk);
    if (trunkHead.kind !== "read")
      return `This worktree is detached at ${short}, and HEAD could not be read in ${trunk}: ${trunkHead.why}. An unread trunk is not proof that the commit is merged. Nothing was removed.`;

    const ancestry = yield* git(trunk, ["merge-base", "--is-ancestor", at, trunkHead.value]);
    if (!ancestry.ran)
      return `This worktree is detached at ${short}, and \`git merge-base --is-ancestor\` could not run in ${trunk}: ${ancestry.err}. An unread answer is not proof that the commit is merged. Nothing was removed.`;
    if (ancestry.code === 0) return undefined;
    if (ancestry.code !== 1)
      return `This worktree is detached at ${short}, and \`git merge-base --is-ancestor\` could not answer in ${trunk}: ${ancestry.err || `exit ${ancestry.code}`}. An unread answer is not proof that the commit is merged. Nothing was removed.`;

    return `${directory} is detached at ${short}, and no branch contains that commit, so removing it would delete the only ref to it. Name a branch for the work first (\`git -C ${directory} switch -c <name>\`) and remove it again. Nothing was removed.`;
  });

const removeWithLedgerRollback = (
  ctx: Plugin.Context,
  directory: string,
  kept: { readonly branch?: string; readonly moved?: string },
) =>
  Effect.gen(function* () {
    const savedLedger = yield* clearLedgerScratch(directory);
    const removed = yield* Effect.result(
      ctx.worktree.remove({
        projectID: ctx.location.project.id,
        directory: AbsolutePath.make(directory),
        force: false,
      }),
    );
    if (removed._tag === "Failure") {
      if (savedLedger !== undefined) {
        yield* Effect.result(
          Effect.tryPromise({
            try: () => Bun.write(`${directory}/${LEDGER_PATH}`, savedLedger),
            catch: (cause) => cause,
          }),
        );
      }
      const why = hostRefusal(removed.failure);
      return {
        status: "failed" as const,
        directory,
        ...kept,
        problems: why.forceRequired
          ? `${why.message} Nothing was deleted — that refusal is the guard.`
          : `${why.message}`,
      } satisfies OutputValue;
    }
    return { status: "removed" as const, directory, ...kept } satisfies OutputValue;
  });

const runRemove = (ctx: Plugin.Context) =>
  Effect.fn("spectre.worktrees.remove")(function* (
    input: RemoveInput,
    sessionID: Session.ID | undefined,
  ) {
    const projectDirectory = ctx.location.project.directory;
    const target = yield* canonical(input.directory);
    const listing = yield* listed(projectDirectory);
    if (listing.kind === "no-repository") return rejected(listing.why);

    const rows = listing.rows;
    if (rows.length === 0)
      return rejected(`${projectDirectory} is not a git repository, or has no worktrees`);

    const trunk = trunkOf(rows);
    if (trunk?.directory === target)
      return rejected(
        `${target} is the ${trunk.branch ?? "trunk"} worktree, and it is never removed here`,
      );

    const standing = yield* standingReads(target, rows);

    if (standing.onDisk) {
      const holding = yield* goalHolding(ctx)(sessionID, target);
      if (holding !== undefined) return rejected(holding);
    }

    if (!standing.onDisk)
      return {
        status: "already-gone" as const,
        directory: input.directory,
        ...(standing.listed
          ? {
              problems: `${input.directory} is gone from disk but git still lists it; run \`git worktree prune\``,
            }
          : {}),
      } satisfies OutputValue;

    if (standing.branch === undefined) {
      const refusal = yield* detachedRefusal(target, rows);
      if (refusal !== undefined) return rejected(refusal);
    }

    const escorted = yield* escortSession(ctx)(sessionID, target, rows);
    if (escorted.kind === "refused") return rejected(escorted.problems);

    // One tail for both outcomes below: the branch that was kept, and this session's new
    // address when it had to move out of the way.
    const kept = {
      ...(standing.branch === undefined ? {} : { branch: standing.branch }),
      ...(escorted.kind === "moved" ? { moved: escorted.to } : {}),
    };

    return yield* removeWithLedgerRollback(ctx, target, kept);
  });

const trackedStatus = (porcelain: string): Tracked => trackedOf(trackedChanges(porcelain));

const countText = (out: string): number | undefined => {
  const n = Number(out);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

const nameOf = Effect.fn("spectre.worktrees.standing.name")(function* (
  rows: ReadonlyArray<{ readonly directory: string; readonly branch?: string }>,
  lost: string,
  main: string,
) {
  const row = rows.find((one) => one.directory === lost);
  if (row?.branch !== undefined) return { kind: "named-by-git" as const, name: row.branch };

  const guess = basename(lost);
  const ref = yield* git(main, ["show-ref", "--verify", "--quiet", `refs/heads/${guess}`]);
  if (answered(ref)) return { kind: "recovered-from-path" as const, name: guess };
  return {
    kind: "unrecoverable" as const,
    why: `git lists no row for ${lost} and has no branch named ${guess}`,
  };
});

const landed = Effect.fn("spectre.worktrees.standing.landed")(function* (
  branch: Branch,
  main: string,
  trunkRef: string,
  prs: ReadonlyArray<PullRequest>,
) {
  if (branch.kind === "unrecoverable") return { kind: "unknown" as const, why: branch.why };

  const ancestor = yield* isAncestor(main, `${branch.name}^{commit}`, trunkRef);
  if (ancestor === true) return { kind: "on-main" as const, by: "ancestor" as const };
  if (prFor(branch.name, prs).includes("MERGED"))
    return { kind: "on-main" as const, by: "merged-pr" as const };

  const ahead = yield* git(main, ["rev-list", "--count", `${trunkRef}..${branch.name}`]);
  if (!ahead.ran || ahead.code !== 0)
    return {
      kind: "unknown" as const,
      why: `git could not compare ${branch.name} with ${trunkRef}`,
    };

  const since = countText(ahead.out);
  if (since === undefined)
    return { kind: "unknown" as const, why: `git returned no count for ${branch.name}` };
  return since > 0
    ? { kind: "not-on-main" as const, since }
    : ({ kind: "on-main" as const, by: "ancestor" as const } satisfies Landing);
});

const nothingStanding = (session: Session.ID, lost: AbsolutePath, why: string): Standing => ({
  session,
  where: { lost, onDisk: false },
  main: { kind: "absent", why },
  behind: undefined,
  branch: { kind: "unrecoverable", why },
  landing: { kind: "unknown", why },
});

const sessionStanding = (ctx: Plugin.Context) =>
  Effect.fn("spectre.worktrees.standing")(function* (sessionID: Session.ID) {
    const found = yield* Effect.result(ctx.session.get({ sessionID }));
    if (found._tag === "Failure") return undefined;
    if (found.success.projectID !== ctx.location.project.id) return undefined;

    const lost = found.success.location.directory;
    if (yield* isDirectory(lost)) return undefined;

    const project = ctx.location.project.directory;
    const listing = yield* listed(project);
    if (listing.kind === "no-repository") return nothingStanding(sessionID, lost, listing.why);

    const rows = listing.rows;
    const trunk = trunkOf(rows);
    if (trunk === undefined)
      return nothingStanding(sessionID, lost, "git reports no worktree on main");
    const trunkRef = trunk.branch === undefined ? "origin/main" : `origin/${trunk.branch}`;

    const [prs, status, behind] = yield* Effect.all(
      [
        pullRequests(trunk.directory).pipe(Effect.map((pulled) => (pulled.ok ? pulled.prs : []))),
        git(trunk.directory, ["status", "--porcelain"]),
        git(trunk.directory, ["rev-list", "--count", `HEAD..${trunkRef}`]),
      ],
      { concurrency: "unbounded" },
    );

    const branch = yield* nameOf(rows, lost, trunk.directory);
    const landing: Landing = yield* landed(branch, trunk.directory, trunkRef, prs);

    return {
      session: sessionID,
      where: { lost, onDisk: false },
      main: {
        kind: "found" as const,
        directory: AbsolutePath.make(trunk.directory),
        dirty: answered(status) ? trackedStatus(status.out) : { kind: "unknown" as const },
      },
      behind: answered(behind) ? countText(behind.out) : undefined,
      branch,
      landing,
    } satisfies Standing;
  });

const layerFor = (ctx: Plugin.Context) =>
  Layer.succeed(Worktrees)({
    begin: (input, sessionID) => beginStart(ctx)(input, sessionID),
    finish: (data) => finishStart(ctx)(data),
    audit: (repo) => audit(repo),
    remove: (input, sessionID) => runRemove(ctx)(input, sessionID),
    standing: (sessionID) => sessionStanding(ctx)(sessionID),
  });

export const worktreesLayer = (ctx: Plugin.Context) => layerFor(ctx);

export const appLayer = (ctx: Plugin.Context) => Layer.mergeAll(layerFor(ctx), Process.layer);
