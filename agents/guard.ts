import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { mnemonic } from "./definitions/mnemonic";

const BRAIN = ".spectre/brain";

/** Resolves symlinks and dot segments, falling back to a lexical resolve when the path does not exist. */
const canonicalPath = async (path: string): Promise<string> =>
  realpath(path).catch(() => resolve(path));

const inBrain = (brain: string, target: string): boolean =>
  target === brain || target.startsWith(`${brain}${sep}`);

/**
 * The brain deny at v2.5.1 is a rule pushed onto the agents the agent transform
 * can see. A config-defined agent registered by a later `post` transform never
 * receives it and keeps the host's blanket allow, so the rule is re-asserted per
 * evaluation here, after the base policy and before the host reads `event.effect`
 * (`packages/core/src/permission.ts:258`, at `v2.5.1`).
 *
 * `resources` are relative to the directory the edit was written in
 * (`packages/core/src/file-access.ts:274`, at `v2.5.1`), which is the session's
 * location, not the plugin's. The brain tool asserts the relative
 * `.spectre/brain/synapses.ndjson` itself (`tools/definitions/brain/index.ts`).
 */
export const registerBrainWriteGuard = (
  ctx: Pick<Plugin.Context, "permission" | "location" | "session">,
) =>
  ctx.permission.hook("evaluate", (event) =>
    Effect.gen(function* () {
      if (event.action !== "edit" && event.action !== "brain") return;
      if (event.agent === mnemonic.id) return;

      const session =
        typeof ctx.session?.get === "function"
          ? yield* Effect.result(ctx.session.get({ sessionID: event.sessionID }))
          : undefined;
      const root =
        session !== undefined && session._tag === "Success"
          ? session.success.location.directory
          : ctx.location.directory;

      const canonicalRoot = yield* Effect.promise(() => canonicalPath(root));
      const brain = resolve(canonicalRoot, BRAIN);
      for (const resource of event.resources) {
        const target = yield* Effect.promise(() => canonicalPath(resolve(canonicalRoot, resource)));
        if (inBrain(brain, target)) {
          event.effect = "deny";
          event.message = `Only ${mnemonic.id} may write the brain`;
          return;
        }
      }
    }),
  );
