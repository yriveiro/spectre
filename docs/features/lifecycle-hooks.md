---
feature: lifecycle-hooks
title: Lifecycle hooks
description: Attach Spectre's session, tool, and event hooks for routing, search, memory, preloads, telemetry, and drift, each gated and scoped.
status: built
owner: tools/index.ts, skills/index.ts, tools/definitions/worktrees/return/index.ts, tools/definitions/routing/guard.ts, tools/definitions/search/apply.ts, tools/definitions/search/measure.ts, tools/definitions/brain/inject.ts, tools/definitions/nocturna/telemetry.ts, skills/preload.ts, skills/triggers.ts, skills/statistics.ts, skills/catalog.ts, skills/definitions/effect-best-practices/watch.ts, rpc.ts
opencode: 2.6.7
verified: 2026-12-08
issues: none
---

# Lifecycle hooks

> Spectre's twenty-four hook registrations, the host event each one answers, the identity gate that decides whether it acts, and the scope that removes it.

**What you get**

- Every rule that acts on a session arrives through a host hook, so no wrapper tool hides the call.
- Each rule names the sessions and agents it serves, so a Spectre rule stays silent in a foreign agent's session.
- A hook that breaks itself logs a warning and leaves the request intact.

## At a glance

| | |
| --- | --- |
| Status | built, 24 hook registrations and 3 event subscriptions |
| OpenCode surface | `ctx.session.hook` (`prompt`, `context`, `compaction`), `ctx.tool.hook` (`execute.before`, `execute.after`), `ctx.event.subscribe`, `ctx.session.instructions.entry`, `ctx.session.get`, `ctx.session.move`, `ctx.storage`, `ctx.rpc.register` |
| Entry points | none a user calls directly. `spectre.json`, `/effect-align`, and `SPECTRE_SKILL_PRELOAD` change what the hooks decide |
| Configuration | `spectre.json` is read once at load for the routing catalogue and again per routing event. No hook reads it at registration. `SPECTRE_SKILL_PRELOAD` gates preloads, and `SPECTRE_RIPWIRE` or `PATH` decides `ripwire` auto-invoke (`skills/index.ts:10-12`) |
| Tests | `test/hooks/session-return.test.ts`, `test/routing/guard.test.ts`, `test/search/apply.test.ts`, `test/search/orient.test.ts`, `test/search/measure.test.ts`, `test/search/catalogue.test.ts`, `test/brain/inject.test.ts`, `test/skills/preload.test.ts`, `test/skills/statistics.test.ts`, `test/skills/triggers.test.ts`, `test/skills/catalog.test.ts`, `test/skills/effect-watch.test.ts`, `test/tools/nocturna-telemetry.test.ts` |

## 1. Problem

Spectre adds rules that must land at a moment, not at a tool call.
Search must repair a tool input before the tool runs, and measure the call after it returns.
Project memory must reach the prompt before the model reads it, and the skill contract must match the agent that asks.
None of those moments belongs to a tool, so no tool can own them.
Without a host hook, each rule becomes a wrapper that hides the real call, a polling loop, or a prompt reminder the model can ignore.
An auditor needs one place that says which moment each rule claims, which sessions it serves, and how it stops.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Hook | A callback on one host event name. The host calls it in turn with every other callback on that name. |
| Attach function | One exported function that registers one or more hooks and holds their state. |
| Identity gate | The first condition in a callback. It decides whether this session, agent, or file is one the hook acts on. |
| Plugin scope | The Effect scope of one `Plugin.define` effect. It owns every registration and every in-memory cache that instance makes. |
| Scoped state | A value created once per `Plugin.Context` through `tools/scoped.ts` and disposed by the attach finalizer. |
| Teardown | The host finalizer that removes a callback when the scope closes. |
| Fail-open | The policy most callbacks follow: a defect becomes a logged warning, not a failed request. |

```mermaid Architecture
flowchart LR
  subgraph OC["OpenCode host"]
    SH["ctx.session.hook"]
    TH["ctx.tool.hook"]
    EV["ctx.event.subscribe"]
    IE["ctx.session.instructions.entry"]
  end
  subgraph SP["Spectre plugin scope"]
    SR["session return"]
    BI["brain inject"]
    SC["search catalogue"]
    SG["search guard"]
    SM["search measure"]
    RG["routing guard"]
    NT["nocturna telemetry"]
    KC["skill tool contract"]
    PL["skill preload"]
    EW["effect watch"]
  end
  SR -->|"register(prompt, execute.before)"| SH
  SR -->|"register(execute.before)"| TH
  BI -->|"register(prompt)"| SH
  BI -->|"put or remove entry"| IE
  SC -->|"register(context, compaction)"| SH
  SG -->|"register(execute.before)"| TH
  SM -->|"register(execute.after)"| TH
  RG -->|"register(context, prompt)"| SH
  RG -->|"register(before, after)"| TH
  NT -->|"register(prompt, context)"| SH
  NT -->|"register(execute.after)"| TH
  NT -->|"subscribe(15 event types)"| EV
  KC -->|"register(context)"| SH
  PL -->|"register(prompt, context, compaction)"| SH
  PL -->|"register(execute.after)"| TH
  EW -->|"register(prompt)"| SH
  EW -->|"subscribe(filesystem.changed)"| EV
```

Read the diagram left to right. Every arrow starts at a Spectre attach function and ends at a host surface, so the host owns the call and Spectre owns the body. `session return` registers on `session.prompt` and on `tool.execute.before`, because it must speak at both moments. `brain inject` registers on `session.prompt` and writes through `ctx.session.instructions.entry`. `search catalogue` registers on `session.context`, `search guard` on `tool.execute.before`, and `search measure` on `tool.execute.after`. `routing guard` registers on all four of context, prompt, execute.before, and execute.after. `nocturna telemetry` registers on prompt, context, and execute.after, and subscribes to 15 server event types. `skill tool contract` registers on `session.context`. `skill preload` registers on prompt, context, and compaction, plus execute.after. `skill trigger guard` registers on prompt and execute.after and writes `spectre.principles` through `ctx.session.instructions.entry`. `skill statistics` registers on prompt and execute.after, subscribes to `session.skill.activated`, and serves the `skillStatistics` RPC. `effect watch` registers on prompt and subscribes to `filesystem.changed`.

## 3. How it integrates with OpenCode

Every OpenCode source below is at `v2.6.7`, the pin in `package.json`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.session.hook("prompt", callback)` | eight callbacks: effect drift, skill preload, skill trigger guard, skill statistics, session return, brain index, routing reset, skill telemetry | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/session.ts:223-240` |
| `ctx.session.hook("context", callback)` | five callbacks: skill tool contract, preload replay, search catalogue, routing shape, telemetry snapshot | same |
| `ctx.session.hook("compaction", callback)` | two callbacks: preload replay, search orient | same |
| `ctx.tool.hook("execute.before", callback)` | three callbacks: session return, search guard, routing model check | `packages/plugin/src/effect/tool.ts:25-35` |
| `ctx.tool.hook("execute.after", callback)` | six callbacks: preload, skill trigger guard, skill statistics, search measure, routing drift, telemetry | `packages/plugin/src/effect/tool.ts:36-61` |
| `ctx.event.subscribe({ types })` | `filesystem.changed` for the effect pin, 15 server event types for skill telemetry, and `session.skill.activated` for skill statistics | `packages/plugin/src/effect/event.ts:6-9` |
| `ctx.session.instructions.entry` | durable per-session text under `spectre.brain`, `spectre.effect-watch`, `spectre.principles`, `spectre.delegation`, `spectre.end-of-work`, and `spectre.orient` | `packages/plugin/src/effect/session.ts:261` |

Every callback arrives as a typed event, so a misspelled field is a compile error. The host types the failure channel per domain, and only `tool.execute.before` may fail, with a `Tool.Error` that rejects the call (`packages/core/src/plugin/hooks.ts:24-34`). Spectre relies on that: a refusal is a failed `execute.before`, never a message the model may ignore.

Two facts decide the run order. First, `index.ts:34-37` loads agents, then skills, then tools, then commands, so `skills/index.ts:26-30` registers before `tools/index.ts:94`. Second, the host keeps callbacks per event name in an array and awaits them in insertion order (`packages/core/src/plugin/hooks.ts:75-92`). Section 6 lists the resulting order.

Teardown belongs to the host. Each registration adds a finalizer to the calling scope, and that finalizer removes the entry (`packages/core/src/plugin/hooks.ts:82-90`). The plugin effect runs inside that scope (`packages/plugin/src/effect/plugin.ts:70-73`), and three event subscriptions fork scoped fibers (`skills/definitions/effect-best-practices/watch.ts:154`, `tools/definitions/nocturna/telemetry.ts:1266`, `skills/statistics.ts:400`). The attach functions that own an in-memory cache add `scopedFinalizer(ctx)` from `tools/scoped.ts`. The same scope close that removes the callback also drops every cache entry. Spectre calls no detach function, because none exists to call.

Spectre registers nothing on `fork`, `generate`, `title`, `retry`, `experimental.idle`, `ctx.shell.hook`, or `ctx.permission.hook`. No Spectre hook is gated by provider, so every callback serves every model. The host already runs its own plugins on the same events, and their callbacks and Spectre's share one ordered list.

## 4. Using it

### Confirm the hooks loaded

Start OpenCode with Spectre installed and read the load log. Each attach function writes one info line, so the presence of these message strings means the hooks registered.

```text
Registered session return
Registered brain injection
Registered search guard
Registered search context
Registered search orient
Registered search measurement
Registered skill tool contract
Registered skill preloads
Registered effect version watcher
Registered nocturna skill telemetry
```

### Turn off skill preloads

Set `SPECTRE_SKILL_PRELOAD` to `false` or `0` before OpenCode starts. The tool and prompt hooks then stop reading and attaching skill bodies (`skills/preload.ts:90-93`, `skills/preload.ts:786`, `skills/preload.ts:863`). The prompt callback still runs, because it strips spoofed metadata before it reads the switch (`skills/preload.ts:862`). The context and compaction callbacks still replay whatever valid metadata a prompt carried. Any other value leaves preloads on.

### Move a session home

Delete the worktree a session is running in, then send it any prompt. The prompt hook measures the loss and moves the session to the project's main worktree when one exists. It prepends one paragraph that names the branch and whether its work reached main (`tools/definitions/worktrees/return/index.ts:34-53`). While the session cannot move, every tool call is refused with that paragraph as a `Tool.Error` (`tools/definitions/worktrees/return/index.ts:55-64`).

## 5. Contract

### `tools.update`

- **Kind:** loader, plugin effect
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `ctx.location.directory` for the routing and prose config, `ctx.tool` for the registry, plus the domains each attach function uses.
- **Returns / effects:** registers 20 tools, then calls `sessionReturn`, brain `attach`, `attachSearch`, `attachRoutingGuard`, and `attachSkillTelemetry` in that order (`tools/index.ts:66`).
- **Errors:** never. A config problem becomes a reported problem on the call that needs the value.

### `sessionReturn`

- **Kind:** hook attach, `session.prompt` and `tool.execute.before`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the prompt event carries `sessionID`, `messageID`, and a mutable `prompt` and `metadata`. The tool event carries `tool`, `sessionID`, `agent`, and `input`.
- **Returns / effects:** a moved session, plus a prepended prompt line or a rejecting `Tool.Error` (`tools/definitions/worktrees/return/index.ts:34-66`).
- **Errors:** `Tool.Error` on `execute.before` while the session is stranded. A measurement defect is logged, never raised (`tools/definitions/worktrees/return/index.ts:73`).

Identity gate: `ask` returns undefined unless the session belongs to this project and its directory is gone (`tools/definitions/worktrees/service.ts:747`). There is no agent gate, because a lost worktree hurts every agent.

### `attachRoutingGuard`

- **Kind:** hook attach, `session.context`, `session.prompt`, `tool.execute.before`, `tool.execute.after`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the four host events. The shared state is `driftStates` and `sessionCache`, both bounded at 256 entries (`tools/definitions/routing/guard.ts:221`, `tools/definitions/routing/guard.ts:395`).
- **Returns / effects:** shapes the `subagent` model description and escalation messages for `spectre`, resets drift on a prompt, refuses a non-Spectre agent and an unallowlisted subagent model, and records a drift signal after a tool.
- **Errors:** a `Tool.Error` from `execute.before` for an agent outside `agentIds`, a model outside the allowlist, or a same-family crosscheck (`tools/definitions/routing/guard.ts:145`, `tools/definitions/routing/guard.ts:214`, `tools/definitions/routing/guard.ts:89`).

Identity gates, per callback. `context` returns unless `event.agent === "spectre"` (`tools/definitions/routing/guard.ts:294`). `prompt` filters an accidental YubiKey one-time code for every agent, then resets drift (`tools/definitions/routing/guard.ts:404`). `execute.before` acts only on a `subagent` call from one of the seven Spectre agents. That call carries an agent in `agentIds`, no resume id, and a non-empty model string (`tools/definitions/routing/guard.ts:163`). `execute.after` acts only for `spectre`, on a completed call, in a root session (`tools/definitions/routing/guard.ts:306`).

### `attachSearch`

- **Kind:** hook attach, a composition of three
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** none beyond `ctx`.
- **Returns / effects:** registers the search scope finalizer through `scopedFinalizer(ctx)`, then calls `attachCatalogue`, `attachGuard`, and `attachMeasure` in that order (`tools/definitions/search/index.ts:33`).
- **Errors:** never.

### `attachCatalogue`

- **Kind:** hook attach, `session.context` and `session.compaction`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the context event carries `agent`, `sessionID`, `messages`, `tools`, `system`, and `options`; the compaction event carries `agent` and `sessionID`.
- **Returns / effects:** appends the search rule to `event.system` and renames a `grep` tool to `ripgrep` (`tools/definitions/search/catalogue.ts:17-30`), then writes or removes the `spectre.end-of-work` instruction entry (`tools/definitions/search/apply.ts:731`), writes `spectre.orient` after a compaction (`tools/definitions/search/apply.ts:802`), and sets one orient bit per compaction (`tools/definitions/search/handoff.ts:23`).
- **Errors:** never. A defect is logged as `search context failed`, `search orient skipped`, or `search orient put failed`.

Identity gate: `isSpectre(event.agent)`, which is the seven ids in `agents/index.ts:15`. A non-Spectre session gets no shape at all (`tools/definitions/search/apply.ts:731`).

### `attachGuard`

- **Kind:** hook attach, `tool.execute.before`
- **Signature:** `(ctx: Plugin.Context, read?: AskReader) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `read` is a test seam. Production passes nothing and the guard uses `askOf` (`tools/definitions/search/apply.ts:329`).
- **Returns / effects:** repairs a `file` field into `path`, reroutes a grep or read to `spectre_search`, and syncs the end-of-work rule.
- **Errors:** `Tool.Error` with `SPECTRE_DELETE_REFUSAL` for a destructive shell command (`tools/definitions/search/apply.ts:350`).

Identity gate: `isSpectre(event.agent)` (`tools/definitions/search/apply.ts:350`). The input repair at line 417 runs after that gate, so it applies only to those agents. See section 9.

### `attachMeasure`

- **Kind:** hook attach, `tool.execute.after`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the after event carries `tool`, `agent`, `sessionID`, `input`, and a `status` with `result` or `error`.
- **Returns / effects:** shunts a large read or edit result, writes a change record through `ctx.storage`, and advances the end-of-work sync (`tools/definitions/search/measure.ts:451`).
- **Errors:** never. A defect is logged as `search measurement failed` (`tools/definitions/search/measure.ts:517`).

Identity gate: `isShuntAgent`, which is the seven ids minus `nocturna` and `sicko` (`tools/definitions/search/apply.ts:329`, `tools/definitions/search/measure.ts:486`).

### `attach` (brain)

- **Kind:** hook attach, `session.prompt`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the prompt event's `sessionID`, `prompt.agents`, and `prompt.text`.
- **Returns / effects:** one `ctx.session.instructions.entry.put` under `spectre.brain` with the project index, capped by the brain token rule (`tools/definitions/brain/inject.ts:12-45`).
- **Errors:** never. A defect is logged as `brain injection failed`.

Identity gates: a prompt that mentions agent `mnemonic` gets nothing, as do sessions whose agent is `mnemonic` or `nocturna` (`tools/definitions/brain/inject.ts:16`). A child session is keyed by `parentID` and receives the gotcha slice only (`tools/definitions/brain/inject.ts:24`). The `seen` map lives in the Brain service layer, skips an unchanged index, and evicts FIFO at 256 sessions (`tools/definitions/brain/inject.ts:29`). The plugin scope drops the layer when the scope closes, and the map goes with it.

### `attachSkillTelemetry`

- **Kind:** hook attach, `session.prompt`, `session.context`, `tool.execute.after`, plus one event subscription
- **Signature:** `(ctx: Plugin.Context, clock: () => number = Date.now) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `clock` is the test seam for timestamps.
- **Returns / effects:** offers each action into a 1024-slot dropping queue, drained by a scoped consumer fiber (`tools/definitions/nocturna/telemetry.ts:1352-1398`).
- **Errors:** never. Each callback logs its own code, such as `HOOK_PROMPT_FAILED`.

Identity gates: the prompt callback needs a non-empty `prompt.skills` and skips an excluded session (`tools/definitions/nocturna/telemetry.ts:1276-1294`). The context and after callbacks exclude a session whose agent is `nocturna` (`tools/definitions/nocturna/telemetry.ts:1296-1318`).

### `skills.update`

- **Kind:** loader, plugin effect
- **Signature:** `(ctx: Pick<Plugin.Context, "skill"> & Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `ctx.skill` for the registry, `ctx` for the five attach functions.
- **Returns / effects:** registers every skill, turns `ripwire` auto-invoke off when the binary is absent, then calls `attachSkillToolContract`, `watchEffectVersion`, `attachSkillPreload`, `attachSkillTriggerGuard`, and `attachSkillStatistics` in that order (`skills/index.ts:14-35`).
- **Errors:** never.

### `attachSkillToolContract`

- **Kind:** hook attach, `session.context`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the context event's `agent` and `tools.skill`.
- **Returns / effects:** rewrites the `skill` tool description and its `id` description for the asking agent (`skills/catalog.ts:104-138`).
- **Errors:** never. The callback returns `Effect.void`.

Identity gate: `spectre` gets the catalog-aware text. `spectre-lean`, `wraith`, `nocturna`, `operator`, and `sicko` get the subagent text. Every other agent keeps the host default (`skills/catalog.ts:122-130`).

### `attachSkillPreload`

- **Kind:** hook attach, `session.prompt`, `session.context`, `session.compaction`, `tool.execute.after`
- **Signature:** `(ctx: Plugin.Context, skills: ReadonlyArray<LoadedSkill>) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `skills` is the loaded set. The attach keeps only those with a `preload` declaration, and returns before registering anything when that set is empty (`skills/preload.ts:909`).
- **Returns / effects:** appends a bounded block to a `skill` tool result, or stores `spectreSkillPreload` metadata on a prompt and replays it into every context and compaction request (`skills/preload.ts:778`, `skills/preload.ts:850`).
- **Errors:** never. `guardHook` logs and returns on a non-interrupt cause (`skills/preload.ts:775`).

Identity gates: the tool path needs tool `skill`, status `completed`, and no codemode call. It also needs a decoded id with a `preload` and no existing `spectrePreload` metadata. It needs matching provenance, an allowed read policy, and a resolved directory (`skills/preload.ts:786`). The prompt path needs requested skills that Spectre owns and a passing read policy. It caps the batch at four skills and 8192 aggregate bytes (`skills/preload.ts:23-24`, `skills/preload.ts:751`, `skills/preload.ts:863`).

### `attachSkillTriggerGuard`
- **Kind:** hook attach, `session.prompt`, `tool.execute.after` — **Signature:** `(ctx: Plugin.Context, skills: ReadonlyArray<LoadedSkill>) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `skills` is the loaded set. The attach keeps only push `principle-*` leaves and returns when that set is empty (`skills/triggers.ts:235-245`). Per-session state is capped at 256 sessions (`skills/triggers.ts:10`). **Returns / effects:** the after hook records completed `skill` calls, edit and write paths, and verification shell commands, then puts or removes the `spectre.principles` entry naming each fired unloaded leaf (`skills/triggers.ts:151-228`). The prompt hook clears the turn state and removes the entry (`skills/triggers.ts:208-228`).
- **Errors:** never; entry writes and removals use `Effect.ignore`. Identity gate: only `event.agent === "spectre"` acts (`skills/triggers.ts:158`).

### `attach` (effect watch)

- **Kind:** event subscription and hook attach, `filesystem.changed` and `session.prompt`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** the filesystem event's `data.event` and `data.file`, and the prompt event's `sessionID` and `prompt.agents`.
- **Returns / effects:** records the `effect` pin of the project's `package.json`, then puts one `spectre.effect-watch` instruction entry on the next root prompt (`skills/definitions/effect-best-practices/watch.ts:88-145`).
- **Errors:** never. Both paths log `effect watch failed` or `effect reminder failed`.

Identity gates: the file must not be under `node_modules` and must be named `package.json` (`skills/definitions/effect-best-practices/watch.ts:80-86`, `skills/definitions/effect-best-practices/watch.ts:152`). The reminder skips an agent `mnemonic` mention, a child session, and an agent `mnemonic` session (`skills/definitions/effect-best-practices/watch.ts:116-132`). `drifted` and `told` are per-instance maps from `driftedOf(ctx)` and `toldOf(ctx)`, and the attach finalizer disposes them with the scope.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant OC as OpenCode
  participant SP as Spectre hooks
  participant ST as Spectre state
  OC->>SP: session.prompt
  SP->>ST: read or write instructions.entry
  SP-->>OC: modified prompt and metadata
  OC->>SP: session.context
  SP-->>OC: shaped tools and messages
  OC->>SP: tool.execute.before
  SP-->>OC: repaired input or Tool.Error
  OC->>SP: tool.execute.after
  SP->>ST: record measurement
  OC->>SP: filesystem.changed
  SP->>ST: record drifted effect pin
  Note over OC,ST: scope ends, every registration disposes
```

Registration happens once, at plugin load, in the order `agents`, `skills`, `tools`, `commands` (`index.ts:34-37`). Inside a name, the host awaits callbacks in that order, so the run order per event is fixed:

| Event | Order |
| --- | --- |
| `session.prompt` | effect watch, skill preload, skill trigger guard, session return, brain, routing guard, nocturna |
| `session.context` | skill tool contract, skill preload, search catalogue, routing guard, nocturna |
| `session.compaction` | skill preload, search orient |
| `tool.execute.before` | session return, search guard, routing guard |
| `tool.execute.after` | skill preload, skill trigger guard, search measure, routing guard, nocturna |

Order matters in two places. `session return` registers before `search guard`, so a stranded session is moved before the guard reads its scope. `skill preload` registers before `search measure`, so the shunt measures the preload-augmented result. `skill trigger guard` registers after `skill preload` and before `search measure`, so it sees the original tool input and still runs before the measurement shunt changes the result.

Nothing runs twice by accident. The brain hook compares the index key against its instance's `seen` map, and the effect watch compares the drift version against its instance's `told` map. Both maps live in `tools/scoped.ts` under the plugin context, so a reload starts empty and a restarted process re-injects once. Durable state lives in `ctx.session.instructions.entry`, which the host keeps per session, and in `ctx.storage` for the search change record and the nocturna watermarks.

Teardown is one scope. When the project instance ends, every finalizer removes its callback, both forked streams stop, and `disposeScoped(ctx)` drops every map or set the attach function registered. The nocturna finalizer ends the queue and waits up to 500 ms for the consumer (`tools/definitions/nocturna/telemetry.ts:1382-1387`).

## 7. Failure modes

| Failure | Surfacing | Recovery |
| --- | --- | --- |
| A search measurement defect | log `search measurement failed`, tool result unchanged | the next call measures again |
| A search context defect | log `search context failed`, the request keeps whatever shape it had | the next turn retries |
| A brain injection defect | log `brain injection failed`, no entry this turn | the next prompt retries |
| A preload defect or timeout | the block is omitted, the tool result stands | the next `skill` call retries |
| A session move failure | `Effect.result` ignores it, and the paragraph still says the session moved | the next prompt retries the move |
| A routing guard defect | no catch in `tools/definitions/routing/guard.ts:389-425`, so it reaches the host trigger | the host decides whether the request continues |
| A full telemetry queue | the action is dropped and its session is marked | the finalizer flushes what remains |
| A compaction handoff skip or put failure | log `search orient skipped` or `search orient put failed`, no entry written | the next compaction sets the bit again |
| A host without `session.instructions` | brain, effect watch, and the skill trigger guard return silently (`tools/definitions/brain/inject.ts:21`, `skills/definitions/effect-best-practices/watch.ts:133-134`, `skills/triggers.ts:131`) | nothing, the hooks stay registered |

## 8. Evidence

Probe run on 2026-12-24, in the repository root.

```sh
grep -rn 'hook("' tools/index.ts skills/index.ts \
  tools/definitions/worktrees/return/index.ts tools/definitions/routing/guard.ts \
  tools/definitions/search/apply.ts tools/definitions/search/measure.ts tools/definitions/brain/inject.ts \
  tools/definitions/nocturna/telemetry.ts skills/preload.ts skills/triggers.ts skills/catalog.ts \
  skills/definitions/effect-best-practices/watch.ts | grep -o 'hook("[a-z.]*"' | sort | uniq -c
#    2 hook("compaction"
#    5 hook("context"
#    5 hook("execute.after"
#    3 hook("execute.before"
#    7 hook("prompt"
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/plugin/hooks.ts | sed -n '81p;89p;95,98p'
#         callbacks.set(id, [...(callbacks.get(id) ?? []), entry])
#         yield* Scope.addFinalizer(scope, dispose)
#       for (const entry of callbacks.get(key(domain, name)) ?? []) {
#         if (entry.options?.providerID !== undefined && entry.options.providerID !== eventProviderID(event)) continue
#         const result: Effect.Effect<void, Failures[typeof domain][typeof name]> = entry.callback(event)
#         yield* result
```

That excerpt probes three claims: callbacks run in registration order, a finalizer removes each one, and `trigger` awaits each callback.

```sh
bun -e 'import { agentIds } from "./agents"; console.log(JSON.stringify(agentIds))'
# ["spectre","spectre-lean","wraith","operator","sicko","mnemonic","nocturna"]
```

That list is the identity set for `isSpectre` (`tools/definitions/search/agents.ts:3`). `isShuntAgent` removes `nocturna` and `sicko` from it.

```sh
bun test test/hooks/session-return.test.ts test/routing/guard.test.ts \
  test/search/apply.test.ts test/search/measure.test.ts test/search/catalogue.test.ts \
  test/brain/inject.test.ts test/skills/preload.test.ts test/skills/triggers.test.ts \
  test/skills/catalog.test.ts test/skills/effect-watch.test.ts test/tools/nocturna-telemetry.test.ts
# 146 pass
# 0 fail
# 593 expect() calls
# Ran 146 tests across 11 files.
```

One claim has no hook-level probe. `test/hooks/session-return.test.ts` tests the verdict and the sentence (`home`, `say`), not the two callbacks that call them. The registration itself is read at `tools/definitions/worktrees/return/index.ts:34-81`, and no test drives it.

`/tmp/probe-lifecycle-diagrams.ts` reads each `mermaid` fence and prints the SVG length pele returns. It is four lines, and `report.md` carries it.

```sh
bun /tmp/probe-lifecycle-diagrams.ts
# fence 1: 14599
# fence 2: 6444
bun run docs.check -- docs/features/lifecycle-hooks.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

## 9. Gaps and friction

None measured. The seven maps and sets that used to outlive the scope now live under `scopedState(ctx, key, create)` in `tools/scoped.ts`. The key is the `Plugin.Context` instance. `attachSearch`, the brain attach, and the effect watch each register `scopedFinalizer(ctx)`. `test/lifecycle/scope.test.ts` proves a closed scope reads empty and two contexts do not share state. The three storage semaphores stay process-wide by design, because `ctx.storage` has no compare-and-set (`tools/definitions/papercuts/store.ts:48`, `tools/definitions/nocturna/ledger.ts:15`, `skills/statistics.ts:205`). `#226` allows that exception.

The other six checks in the gap lens pass. The feature uses the host primitive for each job and reaches the host only through `ctx.session.hook`, `ctx.tool.hook`, and `ctx.event.subscribe`. Refusals live in `execute.before`, and the feature declares no tool schema.

## 10. References

- **Entry points:** `index.ts:27`, `skills/index.ts:14`, `tools/index.ts:117`
- **Session hooks:** `tools/definitions/worktrees/return/index.ts:31`, `tools/definitions/brain/inject.ts:12`, `tools/definitions/search/apply.ts:731`, `tools/definitions/routing/guard.ts:389`, `skills/catalog.ts:119`, `skills/preload.ts:904`, `skills/triggers.ts:208`, `skills/statistics.ts:336`, `skills/definitions/effect-best-practices/watch.ts:147`
- **Tool hooks:** `tools/definitions/worktrees/return/index.ts:55`, `tools/definitions/search/apply.ts:747`, `tools/definitions/search/measure.ts:510`, `tools/definitions/routing/guard.ts:411`, `skills/preload.ts:916`, `skills/triggers.ts:249`, `skills/statistics.ts:307`, `tools/definitions/nocturna/telemetry.ts:1312`
- **Event subscription:** `skills/definitions/effect-best-practices/watch.ts:149`, `skills/statistics.ts:364`, `tools/definitions/nocturna/telemetry.ts:1247`
- **Internals:** `tools/scoped.ts:1`, `tools/definitions/search/agents.ts:3`, `tools/definitions/worktrees/service.ts:747`, `tools/definitions/worktrees/return/home.ts:36`, `tools/definitions/search/service.ts:367`
- **Tests:** `test/lifecycle/scope.test.ts`, `test/hooks/session-return.test.ts`, `test/routing/guard.test.ts`, `test/search/apply.test.ts`, `test/search/measure.test.ts`, `test/search/catalogue.test.ts`, `test/brain/inject.test.ts`, `test/skills/preload.test.ts`, `test/skills/statistics.test.ts`, `test/skills/triggers.test.ts`, `test/skills/catalog.test.ts`, `test/skills/effect-watch.test.ts`, `test/tools/nocturna-telemetry.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/session.ts:223`, `packages/plugin/src/effect/tool.ts:25`, `packages/plugin/src/effect/event.ts:6`, `packages/core/src/plugin/hooks.ts:75`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md)
