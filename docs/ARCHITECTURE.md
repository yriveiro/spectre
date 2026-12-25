# Architecture

Spectre is an OpenCode plugin. Everything it adds reaches OpenCode through one
entrypoint and the host's own registries. This page states that boundary once, so
every feature page can point here instead of restating it.

## The one entrypoint

OpenCode resolves the package export `.` to `index.ts` and calls `Plugin.define`
once per project instance:

```ts
export default Plugin.define({
  id: "yriveiro.spectre",
  effect: (ctx) =>
    Effect.gen(function* () {
      yield* agents.update(ctx);
      yield* skills.update(ctx);
      yield* tools.update(ctx);
      yield* commands.update(ctx);
    }),
});
```

The effect runs inside a scope. Registrations live for the scope of that project
instance and disappear when it ends. The order above is the load order. A tool that a
skill names by id must exist after the skill registers, which is why tools load
third and commands last.

The TUI is a second entrypoint. `package.json` exports `./tui` to
`tui/index.tsx`, and that file calls `Plugin.define` from `@opencode/plugin/tui`.
The TUI plugin owns panels and keymaps. It owns no feature logic, and it never
mutates the server registries.

## What OpenCode owns

OpenCode supplies the session loop, the model call, the tool runtime, the skill
loader, the agent registry, the permission engine, storage, events, and the TUI
host. A plugin contributes values and hooks to those systems. The plugin does not
replace them.

| Host system | Plugin surface | Spectre use |
| --- | --- | --- |
| Agent registry | `ctx.agent.transform` | 7 agent definitions |
| Skill registry | `ctx.skill.transform` | 97 skill definitions |
| Tool registry | `ctx.tool.transform` | 20 tools, 19 of them Code Mode |
| Command registry | `ctx.command.transform` | 7 prompt commands |
| Session hooks | `ctx.session.hook` | skill preload, trigger guard, skill statistics, search guard, session return |
| Tool hooks | `ctx.tool.hook` | search telemetry, refusal guards, skill statistics |
| Event stream | `ctx.event.subscribe` | TUI data, lifecycle observation, skill activations |
| Storage | `ctx.storage` | nocturna watermarks, skill statistics, TUI state |
| Permission engine | agent `permissions` | data-root allows, the brain deny, and the `mnemonic` allow |
| TUI host | `context.keymap`, `context.ui`, `context.data` | 5 panels and the opener |

Every row cites a host contract at the pin. The feature page for each row carries
the exact source line.

## The extension boundary

Three rules decide where code belongs.

1. **A host primitive wins.** When OpenCode exposes a typed hook, event, or
   registry entry for the job, the feature uses it. A prompt reminder that
   repeats a host rule is a defect, and so is a polling loop over data that
   `ctx.event` already delivers.
2. **A registry value is typed.** Agents, skills, tools, and commands are values
   annotated against the host `Info` type. A typo is a compile error. The plugin
   does not patch a registry after startup and does not shadow a built-in id.
3. **Configuration is read where it is needed.** `spectre.json` and
   `spectre.jsonc` are read on the call that needs a value, not at startup. A
   bad key fails that call with a named problem. It does not stop a session that
   never used the feature.

## Where a feature lives

A feature has up to five surfaces, and each one has one home:

| Surface | Home | Contract |
| --- | --- | --- |
| A tool the model calls | `tools/definitions/<id>/` | `Tool.Info` through `ctx.tool.transform` |
| A skill the model loads | `skills/definitions/<id>/` | `Skill.Info` through `ctx.skill.transform` |
| A slash command | `commands/definitions/<id>/` | `Command.Info` through `ctx.command.transform` |
| An agent | `agents/definitions/<id>.ts` | `Agent.Info` through `ctx.agent.transform` |
| A TUI panel | `tui/<id>/` | `@opencode/plugin/tui` context |

A feature that needs several surfaces puts each one in its own home and names the
others in its documentation. It does not build a private registry beside the host
one.

## The page set

This page documents the architecture once. Each capability has one page in
`docs/features/`, against the contract in `docs/TEMPLATE.md`. A feature page
states what OpenCode supplies and what Spectre adds. A claim without a probe is a
gap in the page, and section 8 of the template is where the probe lives.

## Evidence

```sh
sed -n '1,40p' index.ts
# export default Plugin.define({ id: "yriveiro.spectre", effect: (ctx) => ...
# yield* agents.update(ctx); yield* skills.update(ctx);
# yield* tools.update(ctx); yield* commands.update(ctx);

grep -n '"\./tui"' package.json
# 10:    "./tui": "./tui/index.tsx"

git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/plugin/src/effect/plugin.ts | sed -n '28,73p'
# export interface Context {
#   ... readonly agent: AgentDomain ...
# }
# export interface Plugin<R = Scope.Scope> {
#   readonly id: string
#   readonly effect: (context: Context) => Effect.Effect<void, never, R>
# }
```

## References

- **Entrypoint:** `index.ts:27`
- **TUI entrypoint:** `tui/index.tsx:39`
- **Package exports:** `package.json:8-10`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/plugin.ts:28`
- **Contract:** [TEMPLATE.md](./TEMPLATE.md)
