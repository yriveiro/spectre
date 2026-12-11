import type { Plugin } from "@opencode/plugin/effect";
import type { Session } from "@opencode/schema/session";
import { Effect } from "effect";

export interface SessionScope {
  readonly directory: string;
  readonly hasParent: boolean;
}

export const sessionScopeOf = (
  ctx: Plugin.Context,
  sessionID: Session.ID,
): Effect.Effect<SessionScope> =>
  Effect.gen(function* () {
    const fallback: SessionScope = { directory: ctx.location.directory, hasParent: false };
    const sessionDomain = (ctx as { readonly session?: Plugin.Context["session"] }).session;
    if (sessionDomain === undefined || typeof sessionDomain.get !== "function") return fallback;
    const found = yield* Effect.result(sessionDomain.get({ sessionID }));
    if (found._tag === "Failure") return fallback;
    const info = found.success;
    const directory = info?.location?.directory;
    return {
      directory: typeof directory === "string" && directory !== "" ? directory : fallback.directory,
      hasParent: info?.parentID !== undefined,
    };
  });

export const rootOf = (ctx: Plugin.Context, sessionID: Session.ID): Effect.Effect<string> =>
  sessionScopeOf(ctx, sessionID).pipe(Effect.map((scope) => scope.directory));
