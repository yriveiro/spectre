import { join } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import type { Session } from "@opencode/schema/session";
import { Effect } from "effect";
import { canonical } from "#tools/paths";

export type FleetLayout = {
  readonly worktreeRoot: string;
  readonly boardRoot: string;
  readonly profilePath: string;
  readonly agentsDir: string;
  readonly backend: "local";
};

export const layoutFor = (worktreeRoot: string, canonicalRoot?: string): FleetLayout => {
  const boardRoot = canonicalRoot ?? worktreeRoot;
  return {
    worktreeRoot,
    boardRoot,
    profilePath: join(worktreeRoot, ".spectre", "fleet.jsonc"),
    agentsDir: join(worktreeRoot, ".opencode", "agents"),
    backend: "local",
  };
};

export const resolveLayout = (
  ctx: Pick<Plugin.Context, "location" | "session">,
  sessionID: Session.ID,
): Effect.Effect<FleetLayout> =>
  Effect.gen(function* () {
    const found = yield* Effect.result(ctx.session.get({ sessionID }));
    const worktree =
      found._tag === "Success" ? found.success.location.directory : ctx.location.directory;
    const board = ctx.location.project?.canonical ?? worktree;
    const [worktreeRoot, boardRoot] = yield* Effect.all([canonical(worktree), canonical(board)]);
    return layoutFor(worktreeRoot, boardRoot);
  });
