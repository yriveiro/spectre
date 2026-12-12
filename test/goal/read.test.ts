import { afterAll, describe, expect, test } from "bun:test";
import { Cause, Effect, Exit, Fiber, Layer } from "effect";
import { Process } from "#tools/process";
import { place } from "../../tools/definitions/goal/read";
import { cleanup, layout, normal } from "./fixture";

afterAll(cleanup);

/**
 * Only the two domains `place` reads from the host. No `Bun.spawn` shim: a test
 * that answers the four kinds through this context proves the host path runs
 * first.
 */
const host = (
  canonical: string,
  branch: { readonly current?: string; readonly default?: string },
  fails = false,
) => ({
  location: { directory: canonical, project: { id: "project", directory: canonical, canonical } },
  vcs: {
    get: () =>
      fails
        ? Effect.fail(new Error("the host vcs read failed"))
        : Effect.succeed({ location: { directory: canonical }, data: { branch } }),
  },
});

const failing = (canonical: string) => host(canonical, {}, true);

const at = (ctx: unknown, directory: string) =>
  Effect.runPromise(place(ctx as never, directory).pipe(Effect.provide(Process.layer)));

describe("the place a goal may arm", () => {
  test("the canonical main checkout is refused from the host's canonical directory", async () => {
    const canonical = "/tmp/spectre-host-facts/main";
    expect(await at(host(canonical, { current: "main", default: "main" }), canonical)).toEqual({
      kind: "main-worktree",
      directory: canonical,
    });
  });

  test("a linked worktree on the trunk is refused from the host's default branch", async () => {
    const canonical = "/tmp/spectre-host-facts/main";
    const directory = "/tmp/spectre-host-facts/spectre-worktrees/main";
    expect(await at(host(canonical, { current: "main", default: "main" }), directory)).toEqual({
      kind: "main-branch",
      directory,
      branch: "main",
    });
  });

  test("a linked worktree on a feature branch is the one accepted place", async () => {
    const canonical = "/tmp/spectre-host-facts/main";
    const directory = "/tmp/spectre-host-facts/spectre-worktrees/feat";
    expect(await at(host(canonical, { current: "feat", default: "main" }), directory)).toEqual({
      kind: "feature",
      directory,
      branch: "feat",
    });
  });

  test("an absent current branch is a detached HEAD", async () => {
    const canonical = "/tmp/spectre-host-facts/main";
    const directory = "/tmp/spectre-host-facts/spectre-worktrees/detached";
    expect(await at(host(canonical, { default: "main" }), directory)).toEqual({
      kind: "detached",
      directory,
    });
  });

  test("the literal HEAD current branch is a detached HEAD", async () => {
    const canonical = "/tmp/spectre-host-facts/main";
    const directory = "/tmp/spectre-host-facts/spectre-worktrees/head";
    expect(await at(host(canonical, { current: "HEAD", default: "main" }), directory)).toEqual({
      kind: "detached",
      directory,
    });
  });

  test("a failing host read still reaches the git fallback", async () => {
    const { feature } = await layout();
    expect(await at(failing(feature), feature)).toEqual({
      kind: "feature",
      directory: feature,
      branch: "feat",
    });
  });

  test("a linked worktree on the trunk is refused through the git fallback", async () => {
    const { main } = await layout();
    expect(await at(failing(main), main)).toEqual({
      kind: "main-branch",
      directory: main,
      branch: "main",
    });
  });

  test("the main working tree of an ordinary repository is refused through the git fallback", async () => {
    const { root } = await normal();
    expect(await at(failing(root), root)).toEqual({ kind: "main-worktree", directory: root });
  });

  test("a detached HEAD is refused through the git fallback", async () => {
    const { detached } = await layout();
    expect(await at(failing(detached), detached)).toEqual({
      kind: "detached",
      directory: detached,
    });
  });

  test("a bare repository is not a working tree when the host cannot answer", async () => {
    const { bare } = await layout();
    const found = await at(failing(bare), bare);
    expect(found.kind).toBe("not-a-repository");
    if (found.kind === "not-a-repository") expect(found.why).not.toBe("");
  });

  test("a directory that does not exist is not a working tree when the host cannot answer", async () => {
    const { base } = await layout();
    const found = await at(failing(base), `${base}/missing`);
    expect(found.kind).toBe("not-a-repository");
  });
});

describe("place defect semantics", () => {
  test("a dying vcs.get degrades to the git fallback", async () => {
    const { feature } = await layout();
    const dying = {
      location: {
        directory: feature,
        project: { id: "p", directory: feature, canonical: feature },
      },
      vcs: { get: () => Effect.die(new Error("vcs crashed")) },
    };
    const result = await at(dying as never, feature);
    expect(result.kind).toBe("feature");
  });

  test("interrupting the git fallback propagates as interruption", async () => {
    const { feature } = await layout();
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(true),
      run: () => Effect.never,
    });
    const fiber = await Effect.runPromise(
      Effect.forkDetach(place(failing(feature) as never, feature).pipe(Effect.provide(stub))),
    );
    await Effect.runPromise(Fiber.interrupt(fiber));
    const exit = await Effect.runPromise(Fiber.await(fiber));
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  });
});
