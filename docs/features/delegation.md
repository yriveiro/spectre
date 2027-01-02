---
feature: delegation
title: Delegation to subagents
description: Delegate bounded work to operator subagents under the routing allowlist, with drift nudges and a typed escalation contract.
status: built
owner: tools/definitions/routing/guard.ts, tools/definitions/routing/attachment.ts, tools/definitions/routing/delegation.ts, tools/definitions/routing/metrics.ts, tools/definitions/routing/contract.ts, tools/definitions/routing/service.ts, agents/definitions/operator.ts, agents/definitions/spectre.ts, skills/definitions/model-router/SKILL.md
opencode: 2.6.7
verified: 2026-12-08
issues: 191
---

# Delegation to subagents

> Give a parent session a bounded way to hand work to an `operator` child, and give the child a typed way to stop and ask.

**What you get**

- A `subagent` call that must claim a matching attached routed profile and cannot spend a model outside the `spectre.json` allowlist on a new spawn.
- An `operator` child that ends with `STATUS: DONE` or `STATUS: ESCALATE`, and a parent that receives resume guidance beside the report.
- A nudge when a turn reads, mutates, or runs verification inline past a threshold.

## At a glance

| | |
| --- | --- |
| Status | built, with no stated limit |
| OpenCode surface | `ctx.tool.hook` (`execute.before`, `execute.after`), `ctx.session.hook` (`context`, `prompt`), `ctx.session.get`, `ctx.session.update`, `ctx.session.instructions.entry`, `ctx.agent.transform` |
| Entry points | `tools.spectre.routing`, the host `subagent` tool, the `operator` and `spectre` agents, the `model-router` skill |
| Configuration | `spectre.json` `profiles.<name>.agent`, `effort`, and `crosscheck`. Depth is host config: `experimental.subagent_depth`, default 1 |
| Tests | `test/routing/delegation.test.ts`, `test/routing/guard.test.ts`, `test/routing/attachment.test.ts`, `test/routing/shell-guard.test.ts`, `test/skills/delegation-contract.test.ts`, `test/tools/catalog-routing.test.ts` |

## 1. Problem

A parent session that reads twelve files, edits four, and runs the build itself spends its own context on work it will not need again. Its window fills with file bodies, and the plan it holds competes with the evidence for room. Spawning a child fixes the context problem and creates two new ones. The child can spend any model the provider offers, so one careless spawn moves a cheap task onto an expensive model. The child can also stall on a decision its parent owns, and a background result gives the parent no place to put the answer.

The user meets this in the middle of a task. They asked for a change across several files. The agent either does all of it in one window or spawns a child with no budget rule. Spectre needs a default child, a closed model list at the spawn boundary, and a stop contract. That contract keeps the child's context when the parent decides.

## 2. Mental model

| Term | Meaning | Source |
| --- | --- | --- |
| Profile | a named requirement: an effort, an optional model pin, an optional crosscheck, a `match` line, and an agent | `tools/definitions/routing/types.ts:24` |
| Profile attachment | the routed profile a child session carries in `SessionInfo.metadata` under `spectreProfile`, current then history | `tools/definitions/routing/attachment.ts:1` |
| `operator` | the `mode: "subagent"` agent that the mechanical, search, and worker profiles default to | `agents/definitions/operator.ts:8` |
| Worker report | the child's last message, parsed into `done`, `escalate`, or `unstructured` | `tools/definitions/routing/delegation.ts:6` |
| Escalation | a report with one `REASON` value, `AMBIGUITY`, `SCOPE`, or `FAILURE_CAP`, and a recommended next step | `tools/definitions/routing/delegation.ts:3` |
| Drift nudge | a session instruction entry that asks the parent to delegate, written once per turn | `tools/definitions/routing/guard.ts:418` |
| Resume | a second `subagent` call with the child `sessionID`, which continues the same child | `packages/core/src/tool/plugin/subagent.ts:44` |
| Depth | how many generations of children the host permits, default 2 | `packages/core/src/session/subagent-depth.ts:13` |

```mermaid Architecture
flowchart TD
  parent["parent: spectre session"] -->|"evaluate task"| route["tools.spectre.routing"]
  route -->|"return agent + model.ref + pending choice"| spawn["subagent(agent, model, prompt)"]
  spawn -->|"execute.before"| resume{"sessionID present?"}
  resume -->|"yes"| follow["valid child attachment; switch needs new claim"]
  resume -->|"no"| allow{"model allowlist and matching claim?"}
  allow -->|"no"| refuse["Tool.Error: attachment or allowlist"]
  allow -->|"yes"| family{"review prompt?"}
  family -->|"same family"| refuse2["Tool.Error: cross-family"]
  family -->|"different or not a review"| depth{"depth reached?"}
  depth -->|"yes"| refuse3["Tool.Error: depth limit"]
  depth -->|"no"| child["operator child session"]
  child -->|"STATUS: DONE"| done["report stands"]
  child -->|"STATUS: ESCALATE"| escalate["context hook decorates once"]
  escalate -->|"resume same sessionID"| child
```

The parent evaluates the task and asks `tools.spectre.routing` for a profile row. That row names both the agent and the exact `model.ref`, so the parent does not choose either one. A resolved answer from `judge: used` or a named profile attaches one pending choice. The choice holds the primary ref and optional crosscheck ref for the caller session. The `subagent` call meets `execute.before`, and the guard answers there. A non-empty `sessionID` marks a resume. The child must carry a valid profile attachment. A plain resume with the same agent and `model` omitted or equal keeps it. A switch needs a newly claimed choice matching the new agent and exact ref. A new spawn needs a non-empty `model`, a matching pending claim, an allowed model, and a Spectre agent. Otherwise it fails with `Tool.Error` and no child starts. `execute.after` writes the claimed `{ current, history }` onto the child session metadata. A switch appends the prior attachment to history.

A review wording in the description adds one more refusal. When the spawning agent is `spectre`, the child model shares the parent family, and another family is spendable, the guard refuses the pair. The host then checks depth, and a child spawns with the agent and model the call named. The child works and returns one of the two status lines.

On a Spectre parent, the search guard counts new worker spawns
(`spectre`, `spectre-lean`, `operator`, `wraith`) on `execute.before`. The
third worker spawn without an observed
`tools.spectre.ripwire({ action: "pack", task, partition })` refuses once with
`Tool.Error`, and the next spawn passes. Resumes, stock children, and
non-worker agents do not count (`tools/definitions/search/apply.ts:410`).

`STATUS: DONE` ends the unit, and the parent reads `TOUCHED`, `VERIFIED`, and `OUTCOME`. `STATUS: ESCALATE` carries the reason and the options the child tried. The `context` hook decorates that report once, in place, with the resume instruction. The parent decides, then resumes the same child, and the child keeps its context and its model unless the parent passes a new one.

## 3. How it integrates with OpenCode

Every OpenCode source below is at `v2.6.7` in the reference checkout, and every Spectre path is at `HEAD`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.hook("execute.before")` | requires a Spectre agent, a model and matching profile claim, refuses a non-allowlisted model on a new spawn, and rejects a same-family review | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/tool.ts:26` |
| `ctx.tool.hook("execute.after")` | writes the child profile attachment metadata, classifies a completed tool call as a drift signal, and writes or clears the nudge | `packages/plugin/src/effect/tool.ts:36` |
| `ctx.session.hook("context")` | rewrites the `subagent` model description and decorates one escalation report | `packages/plugin/src/effect/session.ts:41` |
| `ctx.session.hook("prompt")` | resets the turn's drift counters and removes a stale nudge | `packages/plugin/src/effect/session.ts:15` |
| `ctx.session.instructions.entry` | the `spectre.delegation` context block that carries the nudge | `packages/core/src/session/instruction-entry.ts:80` |
| `ctx.session.get` | the parent `parentID`, which marks a root session, `location.directory`, which selects the config, and the child attachment metadata | `packages/plugin/src/effect/session.ts:246` |
| `ctx.session.update` | writes the claimed profile attachment onto the child session metadata after a completed `subagent` call | `packages/client/src/effect/api/api.ts:199` |
| `ctx.agent.transform` | the `operator` and `spectre` definitions, including `operator` `mode: "subagent"` | `packages/plugin/src/effect/agent.ts:15` |
| the host `subagent` tool | `model`, `sessionID`, the depth gate, and the child session | `packages/core/src/tool/plugin/subagent.ts:40` |
| `experimental.subagent_depth` | nothing. The host reads it, and Spectre never sets it | `packages/core/src/config/normalize.ts:46` |

`attachRoutingGuard` registers all four hooks and returns, so the hooks live for the plugin scope (`tools/definitions/routing/guard.ts:558`). The `tools.update` effect calls it inside the same plugin scope (`tools/index.ts:100`). The `execute.before` hook returns early for `subagent` unless the session agent appears in `agentIds` (`tools/definitions/routing/guard.ts:289`). For those callers it refuses an `agent` outside `agentIds` before it reads the config, then applies the profile attachment requirement on new spawns and resumes. The `subagent` tool path never runs for the main session's own assistant run, which stays on the implicit main model. The same hook checks a root `spectre` session's host `shell` call against `classifyShellMechanical`: the first exact mechanical command fails with `[spectre:mechanical-shell]`, and the identical repeat passes. The `execute.after` hook accepts every completed call from a `spectre` session, writes a staged attachment to the child when a claim was made, and classifies the call as a drift signal (`tools/definitions/routing/guard.ts:418`). These are the seven agents the registry defines, so a session under a non-Spectre agent bypasses the model guard by construction.

Spectre does not override model resolution. `tools.spectre.routing` returns a ref and records a pending choice, and the host `subagent` tool parses the ref at the boundary. Spectre does not own depth either. The host reads `experimental.subagent_depth` on every `subagent` call and refuses a spawn that would exceed it (`packages/core/src/session/subagent-depth.ts:13`). No file in this repository sets that key.

The two hooks see different things. `execute.before` may fail with `Tool.Error`, and the host rejects the call before the tool runs (`packages/plugin/src/effect/tool.ts:57`). `execute.after` cannot fail. The attachment write, drift bookkeeping, and nudge use `Effect.result` or `orUndefined`. They never block a tool that already ran (`tools/definitions/routing/guard.ts:418`).

## 4. Using it

### Delegate a bounded slice

```ts
const table = await tools.spectre.routing({ task: "add the timeout field to the client and its tests" })
if (table.status !== "resolved") return
const worker = table.profiles.find((row) => row.name === "worker")
const child = await subagent({ agent: worker.agent, model: worker.model.ref, prompt: brief })
```

Read the task first. Then ask the resolver and spend the row it names. The resolved answer attaches the selected profile's pending choice. Spawn the row on its exact `agent` and `model.ref` before calling routing again. Each call replaces or clears the session's pending choice. A primary spawn and its optional crosscheck can each claim one side of one answer. `model-router` states the four steps and the brief fields (`skills/definitions/model-router/SKILL.md:139`). The child ends with one status line.

### Resume a child that escalates

```ts
subagent({ agent: "operator", sessionID: child.sessionID, prompt: "Scope is the whole src/client directory. Continue." })
```

Omit `model` on a resume. The host keeps the child's model when the call omits it. It switches only when the call passes one or the agent changes (`packages/core/src/tool/plugin/subagent.ts:138`). A plain resume with the same agent and `model` omitted or equal to the attached `ref` keeps the child's profile attachment. It needs no new choice. A resume with a missing or invalid child attachment fails closed with a forbidden profile attachment error. A switch needs a newly claimed pending choice matching the new agent and exact ref. Route first in that case. An agent switch without a model or route is rejected. On a switch, `execute.after` writes the new current attachment and appends the prior current to history (`tools/definitions/routing/guard.ts:289`).

### Raise the depth

```jsonc
{
  "experimental": {
    "subagent_depth": 3
  }
}
```

The key belongs under `experimental` in `opencode.json`. OpenCode does not support the top-level spelling (`packages/core/src/config/normalize.ts:46`). The host defaults to depth 2. Depth 1 lets a parent spawn a child, and the child cannot spawn again. The example raises the ceiling to 3.

## 5. Contract

### `subagent` at the Spectre boundary

- **Kind:** tool (host-owned, guarded)
- **Signature:**

```ts
Schema.Struct({
  agent: Schema.String,
  description: Schema.String,
  prompt: Schema.String,
  model: Schema.optionalKey(Schema.String),
  sessionID: Schema.optionalKey(SessionSchema.ID),
})
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `agent` | string | yes | none | an id in `agentIds`; the permission ruleset refuses every other id |
| `description` | string | yes | none | a 3-5 word label, and the text the cross-family check reads |
| `prompt` | string | yes | none | the task, including scope, invariants, verification, and stop boundary |
| `model` | string | yes for a new spawn | none | `provider/model` or `provider/model#variant`, copied exactly from the attached `model.ref`; omitted or equal on a plain resume keeps the child attachment |
| `sessionID` | string | no | a new child | a child to continue, which makes the call a resume and reads its existing attachment |

- **Returns / effects:** `{ sessionID, status: "running", output }`. The child runs in the background, and the parent receives a `<background-result kind="subagent">` message when the child goes idle. `execute.after` reads the child session and writes `{ current, history }` under `spectreProfile` in its metadata, preserving unrelated keys; a new spawn starts with empty history and a switch appends the prior current.
- **Errors:** the guard fails `execute.before` with `Tool.Error` `Agent "<id>" is not a Spectre agent. Call tools.spectre.routing in execute and pass agent: profile.agent.` (`tools/definitions/routing/guard.ts:153`), `Forbidden profile attachment: <state>. Every subagent spawn must carry an attached routed profile: call tools.spectre.routing in execute and pass agent: profile.agent with model: profile.model.ref or profile.crosscheck.ref exactly.` (`tools/definitions/routing/guard.ts:188`), `Model "<ref>" is not in spectre.json models allowlist (<list>).` (`tools/definitions/routing/guard.ts:284`), or `Cross-family review required: ...` (`tools/definitions/routing/guard.ts:134`). The host fails with `Unknown agent: <id>`, `Agent <id> cannot run as a subagent`, `Subagent denied: <id>`, `Subagent depth limit reached (<n>)`, and `Session <id> is not a child of the current session` (`packages/core/src/tool/plugin/subagent.ts:103-131`).

The guard checks the Spectre agent and attachment requirement on every `subagent` call from an `agentId` caller. A new spawn requires a non-empty `model` and a pending claim matching the exact `agent` and trimmed `model`. Missing choices, mismatches, and reuse of a consumed primary or crosscheck side fail closed. The allowlist check runs when the config has no `setup` marker and no problems. It also needs one spendable allowlist model (`tools/definitions/routing/guard.ts:266`). A declined or misconfigured config skips the allowlist check. An empty spendable allowlist skips it too. The attachment claim is still required. The agent check runs before any config read. An allowlist entry with no `#variant` accepts any variant of that model. An entry with a variant demands the exact string (`tools/definitions/routing/guard.ts:37`).

### Mechanical shell guard

- **Kind:** tool guard (`execute.before` on the host `shell` tool)
- **Signature:** host `shell` payload `{ command: Schema.String, workdir?: string, timeout?: number, background?: boolean }`, in a root `spectre` session when `classifyShellMechanical(command)` is true and routing is not in `setup` or `problems` state.
- **Parameters / properties:** the guard holds exact command strings per session in a bounded set. It keeps at most 64 commands per session across 256 sessions, evicting the oldest past each cap. A command evicted past the cap is refused again on its next first run. Raw command text lives only in that bounded guard set.
- **Returns / effects:** the first run of a mechanical command fails `execute.before` with `Tool.Error` starting `[spectre:mechanical-shell]`. The message directs delegation to `operator` through `tools.spectre.routing({ profile: "mechanical" })` with a `Scope`/`Invariants`/`Verification`/`Stop` brief and resumption of the child `sessionID`, or a repeat of the exact command for inline execution. The identical repeat passes inline. Child sessions, non-`spectre` agents, and unconfigured routing states are exempt.
- **Errors:** `Tool.Error` with message `[spectre:mechanical-shell] Mechanical shell commands belong to operator. Delegate with tools.spectre.routing({ profile: "mechanical" }) and a subagent brief (Scope/Invariants/Verification/Stop), resuming the same child sessionID for more detail; or repeat this exact command to run inline now.`

Resolved `tools.spectre.routing` answers carry `metrics: { refused, allowedAfterRefusal, eventsByBucket }`. `eventsByBucket` counts refusal and pass-after-refusal events per bucket. Buckets are `test`, `typecheck`, `lint`, `build`, `format`, and `other`, derived from the command head. The counters hold no command text, arguments, env values, paths, or session ids. The guard and the routing tool share module-level counters in process memory. No production code resets them.

### `operator`

- **Kind:** agent
- **Signature:**

```ts
{
  id: Agent.ID.make("operator"),
  description: "Focused Spectre execution subagent for mechanical, search, and worker profiles without hub bootstrap overhead.",
  mode: "subagent",
}
```

- **Parameters / properties:** `mode: "subagent"` keeps the agent out of the primary list, so only a parent spawns it (`agents/definitions/operator.ts:8`). `system` is the instruction body at `agents/definitions/operator.ts:9`.
- **Returns / effects:** the child follows the system prompt. It reads the brief, keeps its scope, and never loads `spectre-mode` or `communication` unless the brief names them (`agents/definitions/operator.ts:11`).
- **Errors:** it stops and escalates on the first of three triggers. `AMBIGUITY` means two defensible choices change behaviour and the brief picks none. `SCOPE` means the fix needs files outside the brief. `FAILURE_CAP` means two fix attempts did not clear the failure, or an environment blocker sits outside scope (`agents/definitions/operator.ts:16`).

### Worker report

- **Kind:** contract between `operator` and the guard
- **Signature:**

```ts
export type WorkerReport =
  | {
      readonly kind: "done";
      readonly sessionID?: string | undefined;
      readonly touched: ReadonlyArray<string>;
      readonly verified: string;
      readonly outcome: string;
    }
  | {
      readonly kind: "escalate";
      readonly sessionID?: string | undefined;
      readonly reason: EscalationReason;
      readonly blocker: string;
      readonly optionsOrAttempts: string;
      readonly touched: ReadonlyArray<string>;
      readonly recommendedNext: RecommendedNext;
    }
  | {
      readonly kind: "unstructured";
      readonly sessionID?: string | undefined;
    }
```

- **Parameters / properties:**

| Field | Type | Meaning |
| --- | --- | --- |
| `STATUS` | `DONE` or `ESCALATE` | read from the first five non-empty lines |
| `TOUCHED` | comma or newline list | files the child edited, or `none` |
| `VERIFIED` | string | the command the child ran and its result |
| `OUTCOME` | string | what changed, for a `DONE` report |
| `REASON` | `AMBIGUITY`, `SCOPE`, `FAILURE_CAP` | the stop trigger, defaulting to `FAILURE_CAP` |
| `BLOCKER` | string | the contract or environment fact that stopped the child |
| `OPTIONS_OR_ATTEMPTS` | string | what the child tried, or the choices it sees |
| `RECOMMENDED_NEXT` | `orchestrator_decision`, `higher_profile` | defaults to `higher_profile` for `FAILURE_CAP`, otherwise `orchestrator_decision` |

- **Returns / effects:** `parseWorkerReport` returns one of the three shapes and lifts `sessionID` out of the `<background-result kind="subagent">` tag (`tools/definitions/routing/delegation.ts:198`).
- **Errors:** no status header within five lines yields `unstructured`, which gets no decoration. A missing or unknown `REASON` becomes `FAILURE_CAP` (`tools/definitions/routing/delegation.ts:220`).

### `model-router` skill

- **Kind:** skill
- **Signature:** a Markdown body with two sections, `## Delegate bounded slices to operator` and `## Handling an operator escalation` (`skills/definitions/model-router/SKILL.md:139`).
- **Parameters / properties:** four brief fields. Scope, invariants, verification, and stop boundary (`skills/definitions/model-router/SKILL.md:151`).
- **Returns / effects:** the skill tells the parent to keep `sessionID` and resume rather than spawn a new child.
- **Errors:** none. The skill is prose, and the guard is the enforcement.

### `spectre.json` profile keys

- **Kind:** config
- **Signature:**

```ts
const Profile = Schema.Struct({
  effort: Schema.optional(Schema.String),
  model: Schema.optional(ModelNames),
  crosscheck: Schema.optional(Crosscheck),
  match: Schema.optional(Schema.String),
  why: Schema.optional(Schema.String),
  agent: Schema.optional(Schema.String),
})
```

- **Parameters / properties:** `agent` must name an id in `agentIds`. When it is absent, `defaultAgentFor` returns `operator` for `mechanical`, `search`, and `worker`, and `spectre` otherwise (`tools/definitions/routing/types.ts:221`).
- **Returns / effects:** the routing answer carries the resolved `agent` and `model.ref` on each profile row (`tools/definitions/routing/contract.ts:50`).
- **Errors:** an `agent` outside `agentIds` makes the profile fail validation, and the answer reports `problems` (`tools/definitions/routing/service.ts:403`).

### `experimental.subagent_depth`

- **Kind:** config (host)
- **Signature:** `subagent_depth?: number` under `experimental` (`packages/client/src/promise/generated/types.ts:3186`).
- **Parameters / properties:** the number of parent hops the host walks before it refuses a spawn. The default is `2` (`packages/core/src/session/subagent-depth.ts:13`).
- **Returns / effects:** a matching `subagent` call spawns, and a deeper one fails with `Subagent depth limit reached (<n>)`.
- **Errors:** a top-level `subagent_depth` key does not normalize to the experimental key (`packages/core/src/config/normalize.ts:46`).

### `spectre.delegation` context entry

- **Kind:** config (session-scoped instruction entry)
- **Signature:** `DELEGATION_KEY = InstructionEntry.Key.make("spectre.delegation")` (`tools/definitions/routing/delegation.ts:29`).
- **Parameters / properties:** `put({ sessionID, key, value })` writes the nudge, and `remove({ sessionID, key })` clears it (`packages/core/src/session/instruction-entry.ts:80`).
- **Returns / effects:** the host renders the value as `<context key="spectre.delegation">` in the next request. `remove` renders a line that says the context no longer applies.
- **Errors:** the host caps one value at 256 KiB (`packages/schema/src/instruction-entry.ts:30`). The nudge is one sentence, so the cap cannot fire.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant P as parent spectre
  participant G as routing guard
  participant T as subagent tool
  participant C as operator child
  participant I as instruction entry
  P->>G: context(messages, tools)
  G-->>P: model description, escalation guidance
  P->>G: execute.before(agent, model, sessionID)
  G->>G: claim pending choice or validate child attachment
  G-->>P: allow or Tool.Error
  P->>T: subagent(agent, model, prompt)
  T->>C: create or resume, then prompt
  C-->>P: background-result
  P->>G: execute.after(tool, status, input, result)
  G->>C: session.update(spectreProfile metadata)
  G->>I: put(spectre.delegation) at a threshold
  P->>G: prompt() next turn
  G->>I: remove(spectre.delegation)
```

Registration happens once per project instance, inside the plugin scope. `attachRoutingGuard` creates four maps (drift, session cache, shell refusals, staged attachments) and registers the four hooks. The scope disposes them when the project instance ends (`tools/definitions/routing/guard.ts:558`). The guard maps cap at 256 sessions and evict the oldest key (`tools/definitions/routing/guard.ts:319`). The shell-refusal map also caps at 64 commands per session. Pending routing choices live in the bounded module map in `attachment.ts` and are replaced or cleared on every routing call.

The drift counters live in memory only. A `prompt` hook resets the turn and clears a stale nudge (`tools/definitions/routing/guard.ts:404`). A completed `subagent` call resets them too. The guard writes a nudge at most once per turn because the state sets `nudged` before the `put` (`tools/definitions/routing/delegation.ts:111`). The parent session alone counts, because `syncDriftAfterTool` returns for a non-root session (`tools/definitions/routing/guard.ts:440`). The child profile attachment is durable in OpenCode session metadata. On a resume switch the prior current is appended to history. The shell refusal set holds exact command strings, not hashes. It lasts for the plugin instance lifetime within the bounded maps. The metrics counters live in module memory, and no production code resets them.

Escalation decoration is idempotent. The guard skips a message that already carries `[spectre:escalation-handled]`, so a second context pass changes nothing (`tools/definitions/routing/delegation.ts:259`). The decoration mutates the user message in place. It never edits the system prompt, and it never starts a new turn.

## 7. Failure modes

| Failure | How it surfaces | What recovers |
| --- | --- | --- |
| New spawn has no model, no pending choice, a mismatch, or reuses a consumed side | `Tool.Error` `Forbidden profile attachment: ...`, and no child starts | call `tools.spectre.routing` and pass its exact `agent` and `model.ref`; each side attaches once |
| Resume child has no valid attachment, or switches agent without a model/route | `Tool.Error` `Forbidden profile attachment: ...`, and no child starts | repair the child attachment or route a new choice for the switch |
| Resume switches model or agent without a new choice | `Tool.Error` `Forbidden profile attachment: ...`, and no child starts | route the replacement and pass its exact `agent` and `model.ref` with the same `sessionID` |
| Model outside the allowlist on a new spawn | `Tool.Error` naming the model and the allowlist, and no child starts | call `tools.spectre.routing` and pass `profile.model.ref` |
| Non-Spectre agent on any spawn or resume | `Tool.Error` naming the agent and the seven registered ids, and no child starts | call `tools.spectre.routing` and pass `profile.agent` |
| Same-family review spawn | `Tool.Error` naming a different-family alias from `spectre.json` | pick the alias the error names, or drop the review wording |
| No allowlist model is spendable here | the allowlist check stands down, but a new spawn still needs a matching pending claim | make one model in `spectre.json` usable in this session, then route again |
| Config has a problem | the allowlist check stands down, but a new spawn still needs a matching pending claim | fix the named key, then route again |
| Routing is declined | no pending choice is attached, so a new spawn fails closed | remove the `setup` key and route again |
| Depth limit reached | `Tool.Error` `Subagent depth limit reached (2)` | raise `experimental.subagent_depth`, or keep the work in one child |
| Child stops on `AMBIGUITY` or `SCOPE` | `STATUS: ESCALATE`, then one decoration beside the report | decide, then resume the same `sessionID` without `model` |
| Child stops on `FAILURE_CAP` | `STATUS: ESCALATE` with `OPTIONS_OR_ATTEMPTS` | settle the defect inline, or route a higher profile and resume with its ref |
| Report has no status line | `unstructured`, and no decoration | read the raw message, or spawn a new child |
| Nudge written twice | not possible within a turn, because `nudged` gates the write | none needed |
| First mechanical shell in a root `spectre` session | `Tool.Error` starting `[spectre:mechanical-shell]` | delegate to `operator` with the `mechanical` profile, or repeat the exact command inline |
| Mechanical shell in a child session, another agent, or setup/problems state | the call passes without a refusal or metric | none needed |
| Metrics counters | they live in process memory, and no production code resets them | none needed |

The `prompt` hook also rewrites a prompt that looks like a YubiKey OTP, and it queues that text (`tools/definitions/routing/guard.ts:473`). The rewritten text never reaches the model as a task. That filter shares the hook with the drift reset, and it runs first.

## 8. Evidence

```sh
bun test test/routing/delegation.test.ts test/routing/guard.test.ts test/skills/delegation-contract.test.ts test/tools/catalog-routing.test.ts
# 65 pass, 0 fail, 255 expect() calls
# Ran 65 tests across 4 files.
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/session/subagent-depth.ts | grep -n subagent_depth
# 13:  const limit = Config.latest(yield* config.entries(), "experimental")?.subagent_depth ?? 2
```

```sh
grep -rn 'subagent_depth' --include='*.ts' --include='*.json' --include='*.jsonc' --exclude-dir=node_modules .
# (no output)
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/config/normalize.ts | sed -n '46p'
# const unsupportedTopLevel = ["logLevel", "server", "subagent_depth", "layout"] as const
```

```sh
bun run docs.check -- docs/features/delegation.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

Every check passes: frontmatter, heading order, both Mermaid diagrams through `pele`, all `path:line` references, page length, and the prose rules.

The tests back the behaviour claims by name. `parseWorkerReport` covers the `DONE` line, the three reasons, and the defaults (`test/routing/delegation.test.ts:14`, `test/routing/delegation.test.ts:48`, `test/routing/delegation.test.ts:122`). `advanceDrift` covers the three thresholds and the prompt reset (`test/routing/delegation.test.ts:338`, `test/routing/delegation.test.ts:376`). The guard and attachment tests cover the allowlist refusal and the profile attachment claim or refusal. They also cover resume attachment preservation, switch history, the zero-spendable fallback, the cross-family refusal, and the root-session drift write (`test/routing/guard.test.ts`, `test/routing/attachment.test.ts`). The contract test checks that `operator` and `model-router` share the status and reason tokens (`test/skills/delegation-contract.test.ts:10`).

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| The arena design note names the old subagent-tool path for the depth default. At this pin the default is `2` in `packages/core/src/session/subagent-depth.ts:13`. | `features/arena.md:66` against the `git show v2.6.7` probe in section 8 | #191 |

The other checks in the gap lens pass. The feature uses `ctx.tool.hook`, `ctx.session.hook`, `ctx.session.instructions.entry`, and `ctx.session.get` for their stated jobs. Every registration goes through a host transform or hook inside the plugin scope. The refusal sits in `execute.before`, which the host documents as the failing half of the tool hook. The feature adds no tool schema and writes only one session-scoped instruction entry.

## 10. References

- **Entry points:** `tools/definitions/routing/guard.ts:558`, `tools/definitions/routing/guard.ts:289`, `tools/definitions/routing/guard.ts:473`, `tools/index.ts:100`, `agents/definitions/operator.ts:4`, `agents/definitions/spectre.ts:21`, `skills/definitions/model-router/SKILL.md:139`
- **Internals:** `tools/definitions/routing/attachment.ts:41`, `tools/definitions/routing/attachment.ts:60`, `tools/definitions/routing/attachment.ts:118`, `tools/definitions/routing/delegation.ts:6`, `tools/definitions/routing/delegation.ts:52`, `tools/definitions/routing/delegation.ts:75`, `tools/definitions/routing/delegation.ts:198`, `tools/definitions/routing/delegation.ts:250`, `tools/definitions/routing/types.ts:221`, `tools/definitions/routing/service.ts:777`
- **Tests:** `test/routing/delegation.test.ts`, `test/routing/guard.test.ts`, `test/routing/attachment.test.ts`, `test/skills/delegation-contract.test.ts`, `test/tools/catalog-routing.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/tool.ts:26`, `packages/plugin/src/effect/session.ts:41`, `packages/plugin/src/effect/agent.ts:15`, `packages/core/src/tool/plugin/subagent.ts:40`, `packages/core/src/session/subagent-depth.ts:13`, `packages/core/src/session/instruction-entry.ts:80`, `packages/core/src/config/normalize.ts:46`
- **Related:** [Model routing](./model-routing.md), [Agent registry](./agent-registry.md), [Configuration](./configuration.md), [Lifecycle hooks](./lifecycle-hooks.md), [Eval harness](./eval-harness.md)
