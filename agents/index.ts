import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { mnemonic } from "./definitions/mnemonic";
import { nocturna } from "./definitions/nocturna";
import { operator } from "./definitions/operator";
import { sicko } from "./definitions/sicko";
import { spectre } from "./definitions/spectre";
import { spectreLean } from "./definitions/spectre-lean";
import { wraith } from "./definitions/wraith";
import { registerBrainWriteGuard } from "./guard";

const definitions = [spectre, spectreLean, wraith, operator, sicko, mnemonic, nocturna];

/** The only agents model routing may name. Read from the same list that registers them. */
export const agentIds = definitions.map((one) => one.id);

const dataRoot = `${Bun.env.HOME ?? Bun.env.USERPROFILE}/.local/share/spectre`;

/**
 * Granted to every definition rather than to one of them, because a subagent
 * session carries only its own agent's rules and never the parent's, so a
 * permission held by `spectre` alone stops at the subagent boundary.
 *
 * The resource is spelled out in full because `~` is expanded by the config
 * loader, on its way in from `opencode.json` and agent markdown, and by nothing
 * downstream of it. A rule pushed here through `editor.update` arrives at the
 * matcher unexpanded, where `~` is an ordinary character, so writing
 * `~/.local/share/spectre/*` here reads as a directory named `~` and never
 * matches a request for the real path.
 *
 * `bash` is absent and stays that way. The shell only offers a path to
 * `external_directory` for the `cd` family; every other command, a redirect
 * included, is asserted against its own raw text, which no path-shaped rule
 * matches. Ruling on it here could only allow or deny whole command strings, so
 * the redirection is left to the default rather than half-ruled.
 */
const dataPermissions = ["external_directory", "read", "edit"].map((action) => ({
  action,
  resource: `${dataRoot}/*`,
  effect: "allow" as const,
}));

/**
 * Invariant 8 of `features/brain.md`: only `mnemonic` may write the brain, and
 * the mechanism is order, not a separate field. The deny is pushed onto every
 * agent and the allow is pushed after it for `mnemonic` alone, because the
 * matcher is `findLast` over the flattened ruleset (`packages/core/src/
 * permission/policy.ts:111`, `evaluate` at `:133`, at `v2.5.1`): the last
 * matching rule wins, so a deny written after the allow would silence the one
 * writer the brain has.
 *
 * The resource is the relative glob `.spectre/brain/*`, for the same reason a
 * rule here never spells `~`. `FileAccess.resolve` sends
 * `path.relative(location.directory, absolute)` as the resource for a file
 * inside the project (`packages/core/src/file-access.ts:274`, at `v2.5.1`), so an
 * absolute-path rule matches nothing. `read` is denied to nobody: a brain the
 * reader cannot read is not a memory.
 *
 * The `edit` pair gates a direct file write, and the `brain` pair gates the
 * tool's write actions. Both land on every registered agent, including host
 * built-ins. The tool's `read` label keeps `recall` and `status` out of that
 * deny.
 */
const brainDeny = { action: "edit", resource: ".spectre/brain/*", effect: "deny" as const };
const brainAllow = { action: "edit", resource: ".spectre/brain/*", effect: "allow" as const };
const brainToolDeny = { action: "brain", resource: ".spectre/brain/*", effect: "deny" as const };
const brainToolAllow = { action: "brain", resource: ".spectre/brain/*", effect: "allow" as const };

/**
 * The issues tool's `issues` policy label stays open so `view`, `edit`,
 * `comment`, `close`, and `project` work for every agent. Only `file` asserts
 * `issues-file`, which this deny/allow pair restricts to nocturna and wraith.
 */
const issuesFileDeny = { action: "issues-file", resource: "*", effect: "deny" as const };
const issuesFileAllow = { action: "issues-file", resource: "*", effect: "allow" as const };

/**
 * The one chokepoint shared by every host path that starts a child session.
 * The `subagent` tool and Code Mode's `agent()` both assert the `subagent`
 * permission with the parent's rules before they create anything, so a deny
 * here covers both. The deny lands first and the allows after it, because the
 * matcher takes the last rule that matches (`packages/core/src/permission/
 * policy.ts:111`, `evaluate` at `:133`, at `v2.5.1`). Any id without an allow
 * falls through to the deny, host built-ins such as `general` included.
 */
const subagentDeny = { action: "subagent", resource: "*", effect: "deny" as const };
const subagentAllows = agentIds.map((id) => ({
  action: "subagent",
  resource: id,
  effect: "allow" as const,
}));

const permissionPostscript = (id: string) => [
  ...dataPermissions,
  brainDeny,
  brainToolDeny,
  issuesFileDeny,
  subagentDeny,
  ...subagentAllows,
  ...(id === mnemonic.id ? [brainAllow, brainToolAllow] : []),
  ...(id === nocturna.id || id === wraith.id ? [issuesFileAllow] : []),
];

export const update = (
  ctx: Pick<Plugin.Context, "agent" | "permission" | "location" | "session">,
) =>
  Effect.gen(function* () {
    yield* ctx.agent.transform((editor) => {
      const own = new Set(definitions.map((definition) => definition.id));
      for (const definition of definitions) {
        editor.update(definition.id, (agent) => {
          Object.assign(agent, definition);
          agent.permissions.push(...permissionPostscript(definition.id));
        });
      }
      for (const agent of editor.list()) {
        if (own.has(agent.id)) continue;
        editor.update(agent.id, (item) =>
          item.permissions.push(brainDeny, brainToolDeny, issuesFileDeny),
        );
      }
    });

    yield* registerBrainWriteGuard(ctx);

    yield* Effect.logInfo("Registered agents", {
      agents: definitions.map((item) => item.id),
    });
  });
