import { describe, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect } from "effect";
import { layoutFor, resolveLayout } from "../../tools/definitions/fleet/layout";
import { canonicalPath } from "../../tools/paths";
import { useTempDirs } from "../fixture";

const temp = useTempDirs("fleet-layout");

const fakeContext = (
  directory: string,
  canonical: string | undefined,
  sessionDirectory?: string,
): Plugin.Context =>
  ({
    location: {
      directory,
      project: canonical === undefined ? undefined : { canonical },
    },
    session: {
      get: () =>
        sessionDirectory === undefined
          ? Effect.fail(new Error("no session"))
          : Effect.succeed({ location: { directory: sessionDirectory } }),
    },
  }) as unknown as Plugin.Context;

describe("fleet layout", () => {
  test("layoutFor resolves profile and agents from the session and board from canonical root", () => {
    const layout = layoutFor("/repo/worktrees/feature", "/repo/main");
    expect(layout.worktreeRoot).toBe("/repo/worktrees/feature");
    expect(layout.boardRoot).toBe("/repo/main");
    expect(layout.profilePath).toBe("/repo/worktrees/feature/.spectre/fleet.jsonc");
    expect(layout.agentsDir).toBe("/repo/worktrees/feature/.opencode/agents");
    expect(layout.backend).toBe("local");
  });

  test("layoutFor without canonical uses the session root for both", () => {
    const layout = layoutFor("/tmp/only");
    expect(layout.boardRoot).toBe("/tmp/only");
  });

  test("resolveLayout prefers the session directory and host canonical root", async () => {
    const sessionDir = temp("session");
    const mainDir = temp("main");
    await mkdir(sessionDir, { recursive: true });
    await mkdir(mainDir, { recursive: true });
    const ctx = fakeContext(mainDir, mainDir, sessionDir);
    const layout = await Effect.runPromise(resolveLayout(ctx, Session.ID.make("ses_test")));
    expect(layout.boardRoot).toBe(await canonicalPath(mainDir));
    expect(layout.worktreeRoot).toBe(await canonicalPath(sessionDir));
  });

  test("resolveLayout falls back to the plugin directory when session lookup fails", async () => {
    const dir = temp("fallback");
    await mkdir(dir, { recursive: true });
    const ctx = fakeContext(dir, undefined, undefined);
    const layout = await Effect.runPromise(resolveLayout(ctx, Session.ID.make("ses_test")));
    expect(layout.worktreeRoot).toBe(await canonicalPath(dir));
    expect(layout.boardRoot).toBe(layout.worktreeRoot);
  });
});
