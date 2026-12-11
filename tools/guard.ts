import type { Plugin, Tool } from "@opencode/plugin/effect";
import type { Effect } from "effect";

/** Ask the host permission engine before a mutation. */
export const assertPermission = (
  ctx: Pick<Plugin.Context, "permission">,
  context: Tool.Context,
  action: string,
  resources: ReadonlyArray<string>,
): Effect.Effect<void, Tool.Error> =>
  ctx.permission.assert({
    sessionID: context.sessionID,
    agent: context.agent,
    action,
    resources,
    source: { type: "tool", messageID: context.messageID, id: context.id },
  });
