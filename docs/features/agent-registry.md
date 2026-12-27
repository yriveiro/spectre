---
feature: agent-registry
title: Agent registry
description: Declare seven OpenCode agents in TypeScript and apply shared permission rules to each.
status: built
owner: agents/index.ts, agents/definitions/definition.ts, agents/definitions/spectre.ts, agents/definitions/spectre-lean.ts, agents/definitions/wraith.ts, agents/definitions/operator.ts, agents/definitions/sicko.ts, agents/definitions/mnemonic.ts, agents/definitions/nocturna.ts
opencode: 2.6.7
verified: 2026-12-11
issues: 183
---

# Agent registry

> Declare Spectre's seven agents in TypeScript and give every one the same data-root rules and the same brain deny.

**What you get**

- Seven agent ids that a session, the `subagent` tool, and model routing can name.
- Three data-root rules on every agent, including the subagents that never inherit a parent ruleset.
- One writer, `mnemonic`, for `.spectre/brain`, held by rule order rather than by prompt text.

## At a glance

| | |
| --- | --- |
| Status | built, with no stated limit |
| OpenCode surface | `ctx.agent.transform` at registration, `Agent.Info` and the permission engine at run time |
| Entry points | the `spectre`, `spectre-lean`, `wraith`, `operator`, `sicko`, `mnemonic`, and `nocturna` agents |
| Configuration | none. The data root comes from `$HOME/.local/share/spectre` (`agents/index.ts:17`) |
| Tests | `test/agents/permissions.test.ts`, `test/agents/wraith.test.ts`, `test/skills/catalog.test.ts`, `test/skills/delegation-contract.test.ts`, `test/skills/resume-rule.test.ts` |

## 1. Problem

Seven roles carry Spectre's behaviour: a hub, a lean hub, a contract enforcer, a worker, a comment auditor, a memory curator, and a session auditor. A role reaches a session only as an OpenCode agent definition. OpenCode reads markdown agents from a config directory, and an installed plugin cannot ship one there. A project that copies those files keeps seven permission lists in sync by hand, and the copies drift. The subagent boundary makes the drift costly. A child session carries its own agent rules and never the parent's. A rule that only the hub holds stops at the first delegated task.

## 2. Mental model

| Term | Meaning | Source |
| --- | --- | --- |
| Definition | the `Agent.Info` fields Spectre may set, without `permissions` and with a required `id` | `agents/definitions/definition.ts:3` |
| Registry | the `definitions` array of seven entries, and `agentIds` derived from it | `agents/index.ts:12`, `agents/index.ts:16` |
| Editor | the `AgentEditor` that `ctx.agent.transform` passes to a callback | `packages/plugin/src/effect/agent.ts` line 6 |
| Mode | `all` for a selectable agent, `subagent` for one that only a parent may spawn | `packages/schema/src/agent.ts` line 39 |
| Postscript | `dataPermissions` and `brainDeny`, appended to every agent's ruleset | `agents/index.ts:37`, `agents/index.ts:64` |
| Brain allow | the single `allow` that follows the deny, for `mnemonic` alone | `agents/index.ts:65`, `agents/index.ts:100` |
| Issues gate | the `issues-file` deny on every agent and the allow after it for the two that may file findings. The `issues` label stays open | `agents/index.ts:74`, `agents/index.ts:75`, `agents/index.ts:101` |

```mermaid Architecture
flowchart LR
  subgraph OpenCode
    transform["ctx.agent.transform"]
    registry["agent registry"]
    matcher["permission matcher"]
  end
  subgraph Spectre
    definitions["agents/definitions/*.ts"] --> list["definitions, seven entries"]
    list --> ids["agentIds"]
    list --> update["update(ctx)"]
    update -->|"editor.update(id, mutate)"| transform
    transform -->|"apply seven definitions"| registry
    postscript["dataPermissions + brainDeny"] -->|"push(dataPermissions, brainDeny)"| transform
    brainAllow["mnemonic brainAllow"] -->|"push after deny"| transform
    registry -->|"evaluate(action, resource)"| matcher
    ids -->|"refuse(non-Spectre caller)"| guard["routing guard"]
  end
```

The seven definitions live in one array, and every other consumer reads that array. `agentIds` derives from it, so the routing guard cannot allow an id that the registry does not register. `update` takes the same array and calls `editor.update` once per entry, which is the only edge that crosses into OpenCode. The callback assigns the definition onto the agent and then pushes the shared rules, so the postscript arrives after the definition's own fields. The brain allow is a second push, and only for `mnemonic`. OpenCode keeps the registry and evaluates every request against the flattened ruleset. The routing guard sits on the `subagent` tool and reads `agentIds` before it nudges a delegation. Nothing in the diagram writes a file.

## 3. How it integrates with OpenCode

Every OpenCode source below is at `v2.6.7` in the reference checkout, and every Spectre path is at `HEAD`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.agent.transform` | `update(ctx)` registers one callback that applies the seven definitions | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/agent.ts` line 15 |
| `AgentEditor.update` | one call per definition, with an object assignment and a rules push | `packages/plugin/src/effect/agent.ts` line 10 |
| `Agent.Info` | the `Definition` type, which drops `permissions` and requires `id` | `packages/schema/src/agent.ts` line 23 |
| `Agent.Info.default` | the seed for a new id: name, request, `mode: "primary"`, `hidden: false`, and four default rules | `packages/core/src/agent.ts` line 81 |
| `Permission.Rule` | three data-root allows, one brain deny, and the mnemonic allow | `packages/schema/src/permission.ts` line 60 |
| `PermissionPolicy.evaluate` | the last-match rule that makes the mnemonic allow effective | `packages/core/src/permission/policy.ts` line 100 |
| `FileAccess.resolve` | the project-relative `.spectre/brain/*` resource | `packages/core/src/file-access.ts` line 283 |
| `subagent` tool | the seven ids, resolved by name and refused when unknown | `packages/core/src/tool/plugin/subagent.ts` line 98 |

OpenCode owns the registry, the seed every new agent starts from, and the matcher. Spectre owns the seven definitions, the shared postscript, and the brain allow. The editor has no `add` method, so `update` is the registration path. A missing id is created from `Agent.Info.default` before the callback runs (`packages/core/src/agent.ts` line 81). That seed carries `mode: "primary"`, which is why every Spectre definition sets `mode` itself. An id that already exists takes the callback mutation and keeps its own fields. Spectre never calls `editor.default`, so the user's default agent stays in place. `update` runs first in the plugin effect (`index.ts:34`), before skills, tools, and commands register.

## 4. Using it

### Spawn a worker

```ts
subagent({ agent: "operator", description: "docs check", prompt: "Fix the failing reference in docs/features/agent-registry.md." })
```

The host tool takes `agent` as a string, resolves the id, then asserts the `subagent` permission on it (`packages/core/src/tool/plugin/subagent.ts` lines 30 and 98). An id outside the registry fails with `Unknown agent: <id>`. The permission ruleset keeps a Spectre session inside the registry. Each one carries a `subagent` deny on `*` and an allow for every id in `agentIds`. The host takes the last matching rule (`agents/index.ts:82`). A name such as `general`, `build`, or a user-defined agent matches only the deny. The host refuses it with `Subagent denied: <id>` before a child exists. The same ruleset covers Code Mode's `agent()` because that path asserts the same permission. Config rules and saved approvals cannot outrank the deny. A session-level permission rule set through the server API is the one exception, and the subagent guard still refuses the tool path.

### Choose a hub

Select `spectre` when the session needs the skill catalog in the prompt, and `spectre-lean` when it does not. Both use `mode: "all"`, so either one runs as a primary agent. Model routing treats `spectre` as the default and maps the mechanical, search, and worker profiles to `operator` (`tools/definitions/routing/types.ts:216`).

### Call the finisher

Select `wraith` when the work must be made correct and proven, not merely changed. It is `mode: "all"`, carries the shared rules, and may file a contract defect because `issuesFileAllow` covers it. The same agent can be spawned for a bounded contract pass:

```ts
subagent({ agent: "wraith", description: "contract pass", prompt: "Make the parser honor the documented input contract and prove it." })
```

### Delegate memory and audits

```ts
subagent({ agent: "mnemonic", description: "brain sweep", prompt: "Seed claims for the agents feature." })
```

Use `sicko` for a comment pass and `nocturna` for a session audit. All four delegation targets use `mode: "subagent"`, so they appear in no agent list and only a parent can start them.

### Name an agent in a routing profile

A profile's `agent` must appear in `agentIds`, or validation rejects the profile (`tools/definitions/routing/service.ts:403`). The refusal names the profile, not the registry, so a typo reads as a bad config entry.

## 5. Contract

### `agents`

- **Kind:** agent registry
- **Signature:**

```ts
const definitions = [spectre, spectreLean, wraith, operator, sicko, mnemonic, nocturna];
export const agentIds = definitions.map((one) => one.id);
const issuesFileDeny = { action: "issues-file", resource: "*", effect: "deny" };
const issuesFileAllow = { action: "issues-file", resource: "*", effect: "allow" };
const subagentDeny = { action: "subagent", resource: "*", effect: "deny" };
const subagentAllows = agentIds.map((id) => ({
  action: "subagent",
  resource: id,
  effect: "allow",
}));
export const update = (
  ctx: Pick<Plugin.Context, "agent" | "permission" | "location" | "session">,
) =>
  Effect.gen(function* () {
    yield* ctx.agent.transform((editor) => {
      for (const definition of definitions) {
        editor.update(definition.id, (agent) => {
          Object.assign(agent, definition);
          agent.permissions.push(
            ...dataPermissions,
            brainDeny,
            brainToolDeny,
            issuesFileDeny,
            subagentDeny,
            ...subagentAllows,
          );
          if (definition.id === mnemonic.id) agent.permissions.push(brainAllow, brainToolAllow);
          if (definition.id === nocturna.id || definition.id === wraith.id)
            agent.permissions.push(issuesFileAllow);
        });
      }
    });

    yield* registerBrainWriteGuard(ctx);

    yield* Effect.logInfo("Registered agents", { agents: definitions.map((item) => item.id) });
  });
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `ctx` | `Pick<Plugin.Context, "agent" \| "permission" \| "location" \| "session">` | yes | none | the agent domain, plus the permission, location, and session domains the brain write guard reads |
| `agentIds` | `Agent.ID[]` | n/a | derived from `definitions` | the seven ids, read by routing and the guard |

- **Returns / effects:** registers one scoped transform, applies seven definitions on every registry rebuild, registers the brain write guard, and logs `Registered agents` with the seven ids. Each definition gets the data-root allows, the brain deny, the `issues-file` deny, and the `subagent` deny/allow pair, so a Spectre session can start only the seven registered agents. Every other agent, host built-ins included, gets the brain and `issues-file` denies. The `issues` tool label stays open. A blanket deny on that label removes the tool from the Code Mode runtime for every agent. The effect carries no failure channel and needs a `Scope`, the shape `ctx.agent.transform` declares (`packages/plugin/src/effect/registration.ts` line 27).
- **Errors:** none at registration. A spawn of an unknown id fails in the host with `Unknown agent: <id>`, a primary-only id with `Agent <id> cannot run as a subagent`, and a non-Spectre id with `Subagent denied: <id>` (`packages/core/src/tool/plugin/subagent.ts` lines 99, 101, 109). The guard adds an earlier refusal with a retry line: `Agent "<id>" is not a Spectre agent. Call tools.spectre.routing in execute and pass agent: profile.agent.` (`tools/definitions/routing/guard.ts:145`).

### `spectre`

- **Kind:** agent
- **Signature:** `{ id, description, mode, color, system }`, with `id: Agent.ID.make("spectre")` and `mode: "all"`.
- **Parameters / properties:** all five fields, with their types, required flags, and defaults in [the reference](./agent-registry.references.md#spectre).

- **Returns / effects:** registers the default routing target. The prompt names `spectre-mode`, `model-router`, and the catalog, which `renderCatalog` builds from every skill definition (`agents/definitions/spectre.ts:26`).
- **Errors:** none in this file. The host refuses a spawn of an unknown id, as above.

### `spectre-lean`

- **Kind:** agent
- **Signature:** `{ id, description, mode, color, system }`, with `id: Agent.ID.make("spectre-lean")` and `mode: "all"`.
- **Parameters / properties:** all five fields, with their types, required flags, and defaults in [the reference](./agent-registry.references.md#spectre-lean).

- **Returns / effects:** registers a hub whose prompt asks for `tools.spectre.skills` on demand. The catalog test asserts the prompt carries no catalog heading and does name that tool (`test/skills/catalog.test.ts:101-104`).
- **Errors:** none in this file.

### `wraith`

- **Kind:** agent
- **Signature:** `{ id, description, mode, system }`, with `id: Agent.ID.make("wraith")` and `mode: "all"`.
- **Parameters / properties:** all four fields, with their types, required flags, and defaults in [the reference](./agent-registry-wraith.references.md#wraith).

- **Returns / effects:** registers the contract enforcer. Its prompt fixes the verdict words, the five-field contract-issue report, and the failing-test-first rule. `permissionPostscript` pushes `issuesFileAllow` for this id and `nocturna` (`agents/index.ts:101`), and its prompt files the five-field report with `source: "wraith"`, so the issue is not attributed to Nocturna.
- **Errors:** none in this file. The brain deny applies, as it does for every agent except `mnemonic`.

### `operator`

- **Kind:** agent
- **Signature:** `{ id, description, mode, system }`, with `id: Agent.ID.make("operator")` and `mode: "subagent"`.
- **Parameters / properties:** all four fields, with their types, required flags, and defaults in [the reference](./agent-registry.references.md#operator).

- **Returns / effects:** registers the worker that routing names for mechanical, search, and worker profiles. Its prompt carries `STATUS: DONE`, `STATUS: ESCALATE`, and the three escalation reasons, and the delegation test asserts all of them (`test/skills/delegation-contract.test.ts`).
- **Errors:** the brain rule denies `edit` under `.spectre/brain/*` to this agent, so a brain write fails as a permission denial.

### `sicko`

- **Kind:** agent
- **Signature:** `{ id, description, mode, system }`, with `id: Agent.ID.make("sicko")` and `mode: "subagent"`.
- **Parameters / properties:** all four fields, with their types, required flags, and defaults in [the reference](./agent-registry.references.md#sicko).

- **Returns / effects:** registers a report-only auditor. Its prompt fixes the first line of output, marks refactor targets `MUST KILL`, and states that it never writes application code (`agents/definitions/sicko.ts:10-12`, `agents/definitions/sicko.ts:57`).
- **Errors:** none in this file. The brain deny applies as it does for every agent except `mnemonic`.

### `mnemonic`

- **Kind:** agent
- **Signature:** `{ id, description, mode, system }`, with `id: Agent.ID.make("mnemonic")` and `mode: "subagent"`.
- **Parameters / properties:** all four fields, with their types, required flags, and defaults in [the reference](./agent-registry.references.md#mnemonic).

- **Returns / effects:** registers the only agent that may write the brain. `permissionPostscript` pushes `brainAllow` after `brainDeny` for this id alone (`agents/index.ts:100`), and the matcher takes the last matching rule (`packages/core/src/permission/policy.ts` line 100).
- **Errors:** none in this file. A refused claim comes from the brain tool, not from registration.

### `nocturna`

- **Kind:** agent
- **Signature:** `{ id, description, mode, system }`, with `id: Agent.ID.make("nocturna")` and `mode: "subagent"`.
- **Parameters / properties:** all four fields, with their types, required flags, and defaults in [the reference](./agent-registry.references.md#nocturna).

- **Returns / effects:** registers a read-only auditor. The prompt forbids edits unless it asks for them, and names the tools it calls through `execute` (`agents/definitions/nocturna.ts:13`).
- **Errors:** none in this file. The brain deny applies.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Entry as index.ts effect
  participant Registry as agents.update
  participant Transform as ctx.agent.transform
  participant Editor as AgentEditor
  participant Host as Agent registry
  participant Spawn as subagent tool
  Entry->>Registry: yield* agents.update(ctx)
  Registry->>Transform: transform(callback)
  Transform->>Host: register scoped transform
  Host->>Editor: rebuild from initial state
  Registry->>Editor: update(id, mutate) for each definition
  Editor->>Editor: seed from Agent.Info.default(id)
  Editor->>Editor: Object.assign(agent, definition)
  Editor->>Editor: push(dataPermissions, brainDeny)
  Editor->>Editor: push(brainAllow) when id is mnemonic
  Registry->>Host: logInfo("Registered agents")
  Spawn->>Host: resolve(agent id)
  Host-->>Spawn: Agent.Info or undefined
  Spawn->>Host: permission.assert("subagent", id)
  Host-->>Spawn: allow, ask, or deny
```

The transform is scoped, and the finalizer removes it when the plugin scope closes (`packages/core/src/state.ts` line 263). Every read rebuilds the registry from `options.initial()`, then applies each transform in order (`packages/core/src/state.ts` lines 195-199). A rebuild starts from clean state, so the pushes never accumulate. That makes the callback idempotent without a guard. The log line fires once per application, not once per definition. No state is durable: the seven agents exist only while the project instance lives, and `git` and the host config own the rest. `agentIds` is a module constant, so a tool that imports it reads the same list the registry applies.

## 7. Failure modes

| Failure | Surface | Recovery |
| --- | --- | --- |
| A definition omits `mode` | the seed supplies `mode: "primary"` (`packages/core/src/agent.ts` line 81), and the host refuses the spawn with `Agent <id> cannot run as a subagent` | set `mode` in the definition |
| A rule spells `~` | the matcher sees a literal `~` character, and the probe returns false for a real path | build the absolute data root from `$HOME` (`agents/index.ts:17`) |
| A rule uses an absolute path for the brain | a project file resolves to a relative resource, and the probe returns false | use `.spectre/brain/*` (`agents/index.ts:64`) |
| `HOME` and `USERPROFILE` are both unset | `dataRoot` reads `undefined/.local/share/spectre`, and every data-root allow names a path that does not exist | set `HOME` before the plugin loads |
| A configured agent shares one of the seven ids | `editor.update` mutates the existing agent, so the shared rules append to that agent's own ruleset | choose an id outside the seven |

## 8. Evidence

```sh
grep -n 'mode:' agents/definitions/*.ts
# agents/definitions/mnemonic.ts:8:  mode: "subagent",
# agents/definitions/nocturna.ts:8:  mode: "subagent",
# agents/definitions/operator.ts:8:  mode: "subagent",
# agents/definitions/sicko.ts:7:  mode: "subagent",
# agents/definitions/spectre-lean.ts:8:  mode: "all",
# agents/definitions/spectre.ts:10:  mode: "all",
# agents/definitions/wraith.ts:8:  mode: "all",
```

```sh
bun test test/agents/permissions.test.ts
# 15 pass
# 0 fail
# 418 expect() calls
# Ran 15 tests across 1 file. [143.00ms]
```

The next probe reruns `update` against an editor that seeds each id the way `Agent.Info.default` does, then prints the resolved ruleset.

```sh
bun run /tmp/probe-agents.ts
# spectre | mode: all | hidden: false | color: primary | name: spectre
#     * * allow
#     read *.env ask
#     read *.env.* ask
#     read *.env.example allow
#     external_directory /Users/yriveiro/.local/share/spectre/* allow
#     read /Users/yriveiro/.local/share/spectre/* allow
#     edit /Users/yriveiro/.local/share/spectre/* allow
#     edit .spectre/brain/* deny
# mnemonic | mode: subagent | hidden: false | color: - | name: mnemonic
#     ... four seed rules, three data-root rules, then:
#     edit .spectre/brain/* deny
#     edit .spectre/brain/* allow
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/util/wildcard.ts > /tmp/wildcard.ts
bun run /tmp/probe-wildcard.ts
# tilde rule vs absolute path: false
# absolute rule vs absolute path: true
# brain rule vs relative path: true
# brain rule vs absolute path: false
```

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/feature-docs
env -u HOME -u USERPROFILE bun -e 'console.log(`${Bun.env.HOME ?? Bun.env.USERPROFILE}/.local/share/spectre`)'
# undefined/.local/share/spectre
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/agent.ts | sed -n '80,85p'
#         update: (id, fn) => {
#           const current = editor.agents.get(id) ?? (Info.default(id) as Types.DeepMutable<Info>)
#           if (!editor.agents.has(id)) editor.agents.set(id, current)
#           fn(current)
#           current.id = id
#         },
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/permission/policy.ts | sed -n '104,112p'
# function matchLast(
#   rules: Permission.Ruleset,
#   action: string,
#   resource: string,
#   options?: EvaluateOptions,
# ): Permission.Rule | undefined {
#   const ignoreCase = ignoresCase(action, resource, options)
#   return rules.findLast((rule) => matchesAction(rule, action) && Wildcard.match(resource, rule.resource, ignoreCase))
# }
```

```sh
bun -e 'import { render } from "pele"; console.log(render(`flowchart LR\n  A[ctx.agent.transform] --> B[agent registry]`).svg.length)'
# 7756
```

Both diagrams in this page render through `pele` at that version. One claim lacks a runtime probe. The statement that the transform is removed at scope close reads `State.transform` and its finalizer, and no probe tears a scope down.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| `agents/index.ts` cites the OpenCode matcher at `v2.1.1` in `permission.ts`, and the file-access resource at lines 100 to 120 of `file-access.ts`. At the pin, `findLast` is in `permission/policy.ts` and the relative resource is at line 283 | `agents/index.ts:47-54` against `git show v2.6.7:packages/core/src/permission/policy.ts` and `file-access.ts` line 283 | #183 |

Checks 1 to 6 from the gap lens return `pass` or `n/a`. The registry uses the host transform, registers inside a scope, and puts the refusal in a permission rule.

## 10. References

- **Entry points:** `agents/index.ts:104`, `agents/index.ts:16`, `agents/index.ts:12`
- **Internals:** `agents/definitions/definition.ts:3`, `agents/definitions/spectre.ts:6`, `agents/definitions/spectre-lean.ts:4`, `agents/definitions/wraith.ts:4`, `agents/definitions/operator.ts:4`, `agents/definitions/sicko.ts:4`, `agents/definitions/mnemonic.ts:4`, `agents/definitions/nocturna.ts:4`
- **Tests:** `test/agents/permissions.test.ts`, `test/agents/wraith.test.ts`, `test/skills/catalog.test.ts`, `test/skills/delegation-contract.test.ts`, `test/skills/resume-rule.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/agent.ts` lines 6 and 15, `packages/schema/src/agent.ts` line 23, `packages/core/src/agent.ts` line 81, `packages/core/src/permission/policy.ts` line 100, `packages/core/src/state.ts` line 263, `packages/core/src/tool/plugin/subagent.ts` line 98
- **Full signatures:** [agent-registry.references.md](./agent-registry.references.md) holds six source literals and their property tables; [agent-registry-wraith.references.md](./agent-registry-wraith.references.md) holds the seventh
- **Related:** [Architecture](../ARCHITECTURE.md), [Delegation to subagents](./delegation.md), [Model routing](./model-routing.md), [Project memory](./brain.md)
