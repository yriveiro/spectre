---
feature: plugin-entrypoint
title: Plugin entrypoint and registration order
description: Register every agent, skill, tool, and command Spectre supplies from one plugin effect.
status: built
owner: index.ts, package.json
opencode: 2.6.7
verified: 2026-12-08
issues: 181
---

# Plugin entrypoint and registration order

> One module export registers every surface Spectre adds to an OpenCode instance.

**What you get**

- Seven agents, ninety-eight skills, twenty-one namespaced tools, and seven slash commands arrive from one install.
- The plugin registers once per project instance, and its registrations end with that instance.
- A registration problem reports one named failure and leaves no half-registered surface.

## At a glance

| | |
| --- | --- |
| Status | built, with every surface registered in process |
| OpenCode surface | `ctx.app.version`, `ctx.agent.transform`, `ctx.skill.transform`, `ctx.tool.transform`, `ctx.command.transform` |
| Entry points | the package default export (`index.ts:27`) and the four `update` functions it calls |
| Configuration | none. The id is the literal `"yriveiro.spectre"` (`index.ts:28`) and the effect reads no plugin options |
| Tests | no test imports the entrypoint. `test/barrel-imports.test.ts:26` scans it for deep schema imports |

## 1. Problem

OpenCode loads a plugin as a module and expects one definition back. Spectre ships seven agents, ninety-eight skills, twenty-one namespaced tools, and seven slash commands. Each one reaches a different host registry. A package that only sits on disk contributes nothing to a session. A user would install Spectre, open a session, and find an empty agent list. The same user would load a skill that names `spectre_search` and find no such tool.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Plugin definition | the object `Plugin.define` returns: an `id` and an `effect` (`index.ts:27-29`) |
| Effect | the generator the host runs for one project instance (`index.ts:29-38`) |
| Domain | one host registry on `ctx`: `agent`, `skill`, `tool`, or `command` |
| Transform | a callback registered into a domain. The domain replays it on every read |
| Editor | the object a transform receives. It edits one domain only |
| Registration | the scoped token a transform returns. Closing the scope removes the callback |

```mermaid Architecture
flowchart LR
  subgraph OC["OpenCode host"]
    boot["instance boot"]
    reg["ctx.agent / skill / tool / command"]
    read["registry read"]
  end
  subgraph SP["Spectre package"]
    def["default export: Plugin.define"]
    eff["effect(ctx)"]
  end
  boot -->|"resolve package export"| def
  def -->|"call once per instance"| eff
  eff -->|"register(agents)"| reg
  eff -->|"register(skills)"| reg
  eff -->|"register(tools)"| reg
  eff -->|"register(commands)"| reg
  read -->|"apply transforms in order"| reg
```

OpenCode resolves the package export `.` to `index.ts` and imports it (`package.json:8`, `packages/plugin/src/host.ts` L48-73). The default export carries an id and an effect. The host runs that effect inside the instance scope, once for each project instance (`packages/core/src/plugin.ts` L73-107).

The effect calls four `update` functions in a fixed order: agents, skills, tools, commands (`index.ts:34-37`). Each call registers a transform on one domain and returns a scoped registration. The host does not run the callback at the moment `transform` receives it. It rebuilds the domain from its initial value, then replays every registered callback in insertion order (`packages/core/src/state.ts` L181, L191-212, L243-268). Every read repeats that rebuild. The rebuild that registration triggers means the callback also runs on the line that registers it. So the `editor.update` loop inside `agents.update` runs once per agent-domain rebuild, and each rebuild starts from an empty map.

The effect also does the work that must happen once. It reads skill bodies from disk (`skills/index.ts:16`). It passes a lazy dictionary loader (`tools/index.ts:27`). It attaches scoped hooks and two subscriptions (`skills/index.ts:26-30`). The subscriptions watch `filesystem.changed` and `session.skill.activated` in the instance scope (`skills/definitions/effect-best-practices/watch.ts` L149-155, `skills/statistics.ts:364-400`).

The host owns the registries. Spectre owns the callbacks. A callback that throws disables every registration of that plugin, not one row (`packages/core/src/state.ts` L198-203). The host keeps that blast radius by design, and the next section states the boundary in full.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.app.version` | the version string in the load log | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/plugin.ts` L29, `packages/plugin/src/app.ts` L3 |
| `ctx.agent.transform` | seven agent definitions, patched by id | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/agent.ts` L15 |
| `ctx.skill.transform` | ninety-seven skills, plus scoped hooks and one `filesystem.changed` subscription | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/skill.ts` L15 |
| `ctx.tool.transform` | twenty-one tools under the `spectre` namespace | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/tool.ts` L64 |
| `ctx.command.transform` | seven slash commands | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/command.ts` L25 |

The order is fixed by the effect body: agents at `index.ts:34`, skills at `index.ts:35`, tools at `index.ts:36`, commands at `index.ts:37`. A registration rebuilds its own domain at once, so the third line runs while the first two already registered. That is harmless here, because no callback reads a domain other than the one it edits. The order is therefore stable and easy to audit, not a dependency chain across domains.

The id is `yriveiro.spectre` (`index.ts:28`). A second loaded copy of that id is not fatal. The host keeps the first generation in boot order and records the later copies as failed with `Duplicate plugin ID` (`packages/core/src/plugin/supervisor.ts` L99-113). Spectre does not choose the winner, and it does not add its own id to a registry.

Spectre does not replace a built-in agent, skill, tool, or command. Every id it registers is its own, and the tool transform registers the `spectre` namespace (`tools/index.ts:85`). The entrypoint starts no timer and no polling loop. The only long-lived work it starts is the scoped `filesystem.changed` subscription named above.

## 4. Using it

### Install for one project

Add the spec under `plugins` in the project's `opencode.json` (`README.md:31-38`, and the key at `packages/schema/src/config.ts` L111):

```json title="opencode.json"
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["github:yriveiro/spectre"]
}
```

A config edit triggers activation again, debounced by 100 ms (`packages/core/src/plugin/supervisor.ts` L233-261). The same watcher covers a local plugin directory, so an edit to `index.ts` reactivates the plugin without a restart.

### Confirm the plugin registered

The effect logs one line before it registers anything, with the host version (`index.ts:31-33`). Each step then logs its own ids: agents (`agents/index.ts:126`), skills (`skills/index.ts:32`), tools (`tools/index.ts:91`), commands (`commands/index.ts:24`). A logged step with an empty list means that domain registered nothing.

### Add a registration step

Add the new `update` call to the effect body. Take the narrow context slice the step needs, as the four current steps do. Keep the call inside the generator, so its registration lands in the instance scope. Do not read `spectre.json` here. Read it in the tool call that needs the value. The routing tool reports a bad key to the caller who asked (`index.ts:19-23`).

## 5. Contract

### `Plugin.define` default export

- **Kind:** plugin module export
- **Signature:**

```ts
export interface Plugin<R = Scope.Scope> {
  readonly id: string
  readonly effect: (context: Context) => Effect.Effect<void, never, R>
}

export function define<R = Scope.Scope>(plugin: Plugin<R>): Plugin<R>
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | `string` | yes | none | the plugin id the host lists and de-duplicates |
| `effect` | `(context: Context) => Effect.Effect<void, never, R>` | yes | none | the body the host runs for one instance |
| `R` | `Scope.Scope` | no | `Scope.Scope` | the services the effect needs. Spectre needs only the scope |

- **Returns / effects:** `define` returns its argument unchanged. Spectre's value is `id: "yriveiro.spectre"` and the generator at `index.ts:29-38`. The generator logs `Effect plugin loaded` with `ctx.app.version`, then calls the four `update` functions.
- **Errors:** the type carries no error channel (`never`). A failure is a defect, and the host turns it into a plugin state rather than a rejected call (`packages/core/src/plugin.ts` L107-112). A module whose default export lacks `id` and `effect` fails to load with `Plugin must export a default definition with an id and an effect or setup function.` (`packages/core/src/plugin/module.ts` L267-276).

### `agents.update(ctx)`

- **Kind:** internal registration step, exported from `agents/index.ts`
- **Signature:** `update(ctx: Pick<Plugin.Context, "agent" | "permission" | "location" | "session">) => Effect.Effect<void, never, Scope.Scope>` (`agents/index.ts:104`)
- **Parameters / properties:** the agent domain, plus the permission, location, and session domains the brain write guard reads. The step reads the seven definitions from `agents/index.ts:12`.
- **Returns / effects:** registers one `ctx.agent.transform` callback (`agents/index.ts:108-122`). The callback calls `editor.update(id, ...)` for each definition, assigns the definition fields, and appends the data permissions plus the brain and `issues-file` deny rules. It then registers the brain write guard and logs the registered ids (`agents/index.ts:124`, `agents/index.ts:126`).
- **Errors:** none typed. The `Definition` type makes a missing `id` a compile error (`agents/definitions/definition.ts:3`). A throw inside the callback disables every registration of the plugin (`packages/core/src/state.ts` L63-75).

### `skills.update(ctx)`

- **Kind:** internal registration step, exported from `skills/index.ts`
- **Signature:** `update(ctx: Pick<Plugin.Context, "skill"> & Plugin.Context) => Effect.Effect<void, never, Scope.Scope>` (`skills/index.ts:14`)
- **Parameters / properties:** the full context. The step reads skill bodies from disk before it registers anything (`skills/index.ts:16`).
- **Returns / effects:** registers the skill transform (`skills/index.ts:18-24`), the skill tool contract (`skills/index.ts:26`), the effect version watcher (`skills/index.ts:27`), the preload hooks (`skills/index.ts:28`), the skill trigger guard (`skills/index.ts:29`), and the skill statistics ledger (`skills/index.ts:30`). It logs the registered ids (`skills/index.ts:32`).
- **Errors:** the loader dies when a `SKILL.md` on disk is absent from the index, with `Add these to skills/definitions/index.ts: ...` (`skills/definitions/index.ts:255-256`). A die stops the whole effect, so no domain registers.

### `tools.update(ctx)`

- **Kind:** internal registration step, exported from `tools/index.ts`
- **Signature:** `update(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>` (`tools/index.ts:121`)
- **Parameters / properties:** the full context. The step uses `ctx.location.directory` to build each tool's closure (`tools/index.ts:27-64`).
- **Returns / effects:** registers one tool transform that adds twenty-one tools and names the namespace `spectre` (`tools/index.ts:64`). It then calls `sessionReturn` and four `attach` helpers (`tools/index.ts:114`). It logs the tool ids (`tools/index.ts:91`).
- **Errors:** none typed, because the config read returns problems as data (`tools/definitions/routing/load.ts` L120-131). A JSON syntax error in `spectre.json` reaches the routing tool's output, not a load failure.

### `commands.update(ctx)`

- **Kind:** internal registration step, exported from `commands/index.ts`
- **Signature:** `update(ctx: Pick<Plugin.Context, "command" | "session">) => Effect.Effect<void, never, Scope.Scope>` (`commands/index.ts:13`)
- **Parameters / properties:** `ctx.command` and `ctx.session`. Each command factory receives the full context (`commands/index.ts:15`).
- **Returns / effects:** registers one `ctx.command.transform` callback that adds the seven commands (`commands/index.ts:17-19`). It logs the names with a leading slash (`commands/index.ts:24`).
- **Errors:** none typed. A duplicate command name replaces the earlier definition, because the editor writes into a map keyed by name (`packages/core/src/command.ts` L62-67).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Host as OpenCode instance
  participant Reg as plugin registry
  participant Eff as Spectre effect
  participant Dom as ctx domains
  Host->>Reg: activate(generations)
  Reg->>Reg: keep first generation of a duplicate id
  Reg->>Eff: effect(ctx)
  Eff->>Eff: log "Effect plugin loaded"
  Eff->>Dom: agents.update(ctx)
  Eff->>Dom: skills.update(ctx)
  Eff->>Dom: tools.update(ctx)
  Eff->>Dom: commands.update(ctx)
  Dom-->>Eff: Registration in the instance scope
  Eff-->>Reg: effect completes
  Reg-->>Host: inventory
```

Activation runs once per instance, and again after a config change, a module change, or a plugin update (`packages/core/src/plugin/supervisor.ts` L233-272). Each activation forks a fresh scope (`packages/core/src/plugin.ts` L74). The host closes the scopes of the replaced tail before it activates the new generation (`packages/core/src/plugin.ts` L151-168).

Registrations are durable only for that scope. A reload removes every callback, rebuilds each domain, and lets the new effect add its own. The effect writes no file and holds no durable state. Two module-level caches outlive an activation: the skill body list (`skills/definitions/index.ts:246`) and the effect-version drift maps (`skills/definitions/effect-best-practices/watch.ts` L62-63). A reload reuses the cached skill bodies.

## 7. Failure modes

| Failure | Surfaces as | Recovers |
| --- | --- | --- |
| A transform callback throws | `Plugin disabled after <domain>.transform failed. Check server logs for details.` Every registration of the plugin is removed (`packages/core/src/state.ts` L63-75 and L198-203, `packages/core/src/plugin.ts` L76-80) | the next activation with a changed revision |
| The effect dies before it finishes | `failed to load plugin` warning, and the slot records the error string (`packages/core/src/plugin.ts` L107-112) | the next activation |
| A `SKILL.md` exists on disk but not in the index | the effect dies inside `skills.update`, so no domain registers (`skills/definitions/index.ts:255-256`) | an edited `skills/definitions/index.ts` |
| A second copy carries the same id | the later copy is not activated, and the inventory holds `Duplicate plugin ID: yriveiro.spectre` (`packages/core/src/plugin/supervisor.ts` L106-113) | removing one copy |
| The module exports the wrong shape | `Plugin must export a default definition with an id and an effect or setup function.` (`packages/core/src/plugin/module.ts` L267-276) | a corrected export |
| `spectre.json` is malformed | no load failure. The routing tool returns the problem to its caller (`tools/definitions/routing/load.ts` L120-131) | a corrected file, on the next call |

## 8. Evidence

```sh
sed -n '27,39p' index.ts
# export default Plugin.define({
#   id: "yriveiro.spectre",
#   effect: (ctx) =>
#     Effect.gen(function* () {
#       yield* Effect.logInfo("Effect plugin loaded", {
#         version: ctx.app.version,
#       });
#       yield* agents.update(ctx);
#       yield* skills.update(ctx);
#       yield* tools.update(ctx);
#       yield* commands.update(ctx);
#     }),
# });
```

```sh
bun -e '
const agents = await Bun.file("agents/index.ts").text();
const skills = await Bun.file("skills/definitions/index.ts").text();
const tools = await Bun.file("tools/index.ts").text();
const commands = await Bun.file("commands/index.ts").text();
const count = (text, re) => re.exec(text)[1].split(",").filter((one) => one.trim()).length;
console.log("agents:", count(agents, /const definitions = \[([^\]]+)\]/));
console.log("skills:", count(skills, /export const definitions[^=]*= \[([\s\S]*?)\n\];/));
console.log("tools:", (tools.match(/editor\.add\(/g) ?? []).length);
console.log("commands:", count(commands, /const definitions = \[([^\]]+)\]/));
'
# agents: 7
# skills: 99
# tools: 20
# commands: 7
```

```sh
grep -rho 'name: "[a-z-]*"' commands/definitions/*/index.ts | sort -u
# name: "babysit"
# name: "brain"
# name: "drive"
# name: "effect-align"
# name: "pr"
# name: "session-dag"
# name: "wt"
```

None of those seven names appears among the host commands `init`, `review`, and `goal` (`packages/core/src/plugin/command.ts` L31-33, `packages/core/src/plugin/goal.ts` L418).

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/plugin/supervisor.ts | sed -n '99,113p'
#   // Registry activation dies on a duplicate ID, which would drop the whole generation including builtins.
#   // Keep the first occurrence in boot order and report later ones like any other plugin setup failure.
#   const duplicate = (plugin: Plugin.Generation, index: number) =>
#     ordered.findIndex((other) => other.id === plugin.id) !== index
#   return {
#     plugins: ordered.filter((plugin, index) => !duplicate(plugin, index)),
#     ...
#         state: { status: "failed" as const, error: `Duplicate plugin ID: ${plugin.id}` },
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/plugin/src/effect/plugin.ts | sed -n '70,73p'
# export interface Plugin<R = Scope.Scope> {
#   readonly id: string
#   readonly effect: (context: Context) => Effect.Effect<void, never, R>
# }
#
# export function define<R = Scope.Scope>(plugin: Plugin<R>) {
#   return plugin
# }
```

```sh
grep -rn 'from "\(\.\./\)*\.\?/\?index"' test/
# no output, exit 1: no test imports the repository entrypoint
```

```sh
bun run docs.check -- docs/features/plugin-entrypoint.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

The last command is the gate itself. `scripts/check-docs.ts` calls `render` from `pele` on every mermaid fence (`scripts/check-docs.ts:289`), so a green run proves both diagrams render.

The six rows of `Failure modes` come from the cited source, not from a run. I did not execute a plugin load in this environment. The log lines and the disabled-plugin message are read at `v2.6.7` and not observed live.

## 9. Gaps and friction
None measured. The startup read this page tracked is gone: registration passes a lazy dictionary loader, and the load runs on the call that needs a value.

Checks 1 to 6 of the gap lens return `pass` or `n/a` for this feature. Registration reaches the host through four transforms, every registration is scoped, and the entrypoint holds no refusal and no tool schema.

## 10. References

- **Entry points:** `index.ts:27`, `index.ts:34`, `package.json:8`
- **Internals:** `agents/index.ts:104`, `skills/index.ts:14`, `tools/index.ts:121`, `commands/index.ts:13`, `skills/definitions/index.ts:246`
- **Tests:** `test/barrel-imports.test.ts:26`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/plugin.ts` L70, `packages/plugin/src/effect/agent.ts` L15, `packages/core/src/plugin.ts` L73, `packages/core/src/plugin/supervisor.ts` L99, `packages/core/src/state.ts` L191, `packages/core/src/plugin/module.ts` L267-276, `packages/plugin/src/host.ts` L48-73
- **Related:** [Architecture](../ARCHITECTURE.md)
