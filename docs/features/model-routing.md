---
feature: model-routing
title: Model routing resolver and subagent guard
description: Resolve a subagent model from spectre.json profiles, effort rungs, allowlist order, and an optional judge.
status: built
owner: tools/definitions/routing/resolve.ts, tools/definitions/routing/effort.ts, tools/definitions/routing/policy.ts, tools/definitions/routing/guard.ts, tools/definitions/routing/attachment.ts, tools/definitions/routing/index.ts, tools/definitions/routing/judge.ts, tools/definitions/routing/jev.ts, tools/definitions/routing/order.ts, tools/definitions/routing/catalogue.ts, tools/definitions/routing/check.ts, tools/definitions/routing/types.ts, tools/definitions/routing/load.ts, tools/definitions/routing/locate.ts, tools/definitions/routing/host.ts, tools/definitions/routing/delegation.ts, skills/definitions/model-router/SKILL.md
opencode: 2.6.7
verified: 2026-12-08
issues: 183, 196
---

# Model routing resolver and subagent guard

> Pick the model a subagent runs on, and refuse a spawn that names a model outside the configured allowlist or an agent the registry does not define.

**What you get**

- One call that turns a profile name into an exact `provider/model#rung` ref, an agent id, a cost, and an optional second opinion.
- A judge that names a profile for a task nobody classified, using the session LLM unless the config pins a judge model, plus a policy that spends one rung higher when the pinned judge is unsure.
- A refusal at the `subagent` boundary when a spawn has no model, no matching attached routed profile, a model the config does not allow, or an agent outside `agentIds`; the claimed attachment is written to the child session metadata.

## At a glance

| | |
| --- | --- |
| Status | built, with no stated limit |
| OpenCode surface | `ctx.location.directory`, `ctx.session.get`, `ctx.session.update`, `ctx.session.generate`, `ctx.model.list`, `ctx.model.default`, `ctx.experimental.generate.decisions`, `ctx.session.hook("context")`, `ctx.session.hook("prompt")`, `ctx.tool.hook("execute.before")`, `ctx.tool.hook("execute.after")`, `ctx.session.instructions.entry.put/remove` |
| Entry points | the `tools.spectre.routing` tool, the `model-router` skill, the guard on every `subagent` call |
| Configuration | `spectre.json`: `models`, `priority`, `crosscheck`, `profiles`, `judge`, `setup`, `provider`. Defaults: seven profiles, judge timeout 2000 ms, threshold 0.7, agent `spectre` |
| Tests | `test/routing/*.test.ts`, `test/routing/attachment.test.ts`, `test/skills/model-router.test.ts`, `test/tui/routing-blade.test.ts`, `test/tui/routing-history.test.ts` |

## 1. Problem

A hub agent must hand work to a subagent, and the `subagent` tool takes a model as a free string. A model id typed from memory can name a model the session cannot see. It can name a variant that model does not declare, or a family too weak for the task. The same task then costs a redo on the wrong model, or a wrong answer that nobody catches. A repository that wants a cheap model for a test run and an expensive one for a design call needs that choice written down. Without one place that decides, two agents on the same task pick two different models.

## 2. Mental model

| Term | Meaning | Source |
| --- | --- | --- |
| Profile | one kind of task, with a stated requirement | `tools/definitions/routing/types.ts:24` |
| Effort | the thinking a task needs, as a name | `tools/definitions/routing/types.ts:25` |
| Ladder | the rungs one model declares, sorted by the known effort order | `tools/definitions/routing/effort.ts:75` |
| Rung | one declared variant id, which the host passes as `#<rung>` | `tools/definitions/routing/effort.ts:167` |
| Allowlist | the aliases in `models`, each one a `provider/id` ref | `tools/definitions/routing/types.ts:85` |
| Priority | the spend order, as a separate list | `tools/definitions/routing/order.ts:34` |
| Pin | an alias a profile names, which wins over its effort | `tools/definitions/routing/resolve.ts:315` |
| Crosscheck | the second opinion, from another catalogue family | `tools/definitions/routing/resolve.ts:256` |
| Judge | a model or the session LLM that names a profile, never a model | `tools/definitions/routing/judge.ts:50` |
| Profile attachment | the routed profile a child session carries in `SessionInfo.metadata` under `spectreProfile`: current first, then history | `tools/definitions/routing/attachment.ts:1` |
| Guard | the `execute.before` claim and refusal on a `subagent` call, plus the `execute.after` child metadata write | `tools/definitions/routing/guard.ts:289` |

```mermaid Architecture
flowchart TD
  hub["hub agent"] -->|"routing({ task? })"| tool["tools.spectre.routing"]
  tool -->|"load(directory)"| config["spectre.json, then the global file"]
  tool -->|"ctx.model.list"| catalogue["live catalogue"]
  config -->|"models, priority, crosscheck, profiles"| resolve["resolve(profile)"]
  catalogue -->|"rungs, family, cost"| resolve
  resolve -->|"entry.model pin"| pin["spend the first allowed alias"]
  resolve -->|"entry.effort"| rung["first allowed model at or above the rung"]
  rung -->|"second opinion"| cross["crosscheck list, other family"]
  pin -->|"second opinion"| cross
  pin --> answer["resolved"]
  cross --> answer
  resolve -->|"no requirement, no reachable model"| problems["problems, one line per key"]
  config -->|"setup: declined"| declined["declined"]
  tool -->|"nothing configured, no session model"| setup["setup, starter set"]
  answer -->|"pending choice: judge used or named profile"| attach["rememberChoice(session)"]
  attach -->|"subagent(agent: id, model: ref)"| guard["ctx.tool.hook('execute.before')"]
  guard -->|"agent not in agentIds"| refuse3["Tool.Error: not a Spectre agent"]
  guard -->|"no model or no matching claim"| refuse4["Tool.Error: forbidden profile attachment"]
  guard -->|"outside the allowlist"| refuse["Tool.Error: not in spectre.json models allowlist"]
  guard -->|"same family on a review"| refuse2["Tool.Error: cross-family review required"]
  guard -->|"allowed"| child["child session on the ref; execute.after writes metadata"]
```

The tool is the only node that talks to both the config and the catalogue. `load` merges the global file and the project file. `ctx.model.list` returns the rows a candidate must match. `resolve` holds the whole policy in one rule: the first candidate in allowlist order that meets the requirement is the one spent. A `model` pin skips the requirement, because the file named the model. Without a pin, the effort picks the lowest rung at or above the requirement. A ladder that stops short returns `short` instead of a rung. The crosscheck walks its own fallback list. It takes the first met requirement whose catalogue family differs from the one the primary holds. Every candidate that did not qualify lands in `excluded` with the highest rung it reaches. One answer therefore explains the whole order. A resolved answer selects a profile only from `input.profile` or `judge.status: "used"`. It remembers that row's primary and crosscheck refs for the caller session. Every other answer clears the pending choice. The guard claims one exact agent and ref side per spawn. A primary and its crosscheck can both attach from one answer. `execute.after` writes the attachment to the child metadata. The four exits on the left of the diagram are answer shapes, not errors. The guard on the right is the only refusal. Nothing in the diagram rewrites the session model.

## 3. How it integrates with OpenCode

Every OpenCode source below sits at `v2.6.7` in the reference checkout, and every Spectre path is at `HEAD`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.directory` | the project directory a read and a write start from | `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/plugin.ts:30` |
| `ctx.session.get` | the session directory, parent chain, model fallback, and child profile attachment metadata | `packages/plugin/src/effect/session.ts:242`, `packages/schema/src/session.ts:59` |
| `ctx.session.update` | writes the claimed profile attachment onto the child session metadata after a completed `subagent` call | `packages/client/src/effect/api/api.ts:199` |
| `ctx.model.list` | the catalogue every candidate is normalized against | `packages/plugin/src/effect/model.ts:25` |
| `ctx.model.default` | the second fallback when no session model resolves | `packages/client/src/effect/api/api.ts:1570` |
| `ctx.session.generate` and `ctx.experimental.generate.decisions` | the session LLM judge, or the pinned JEV judge's one choice question | `packages/client/src/effect/api/api.ts:330-348`, `packages/client/src/effect/api/api.ts:1643-1651` |
| `ctx.session.hook("context")` | a rewritten `subagent.model` description and shaped escalation notes | `packages/plugin/src/effect/session.ts:226` |
| `ctx.session.hook("prompt")` | a dropped accidental YubiKey OTP and a drift reset | `packages/plugin/src/effect/session.ts:225` |
| `ctx.tool.hook("execute.before")` | the agent refusal, the profile attachment claim, the allowlist refusal, and the cross-family review refusal | `packages/plugin/src/effect/tool.ts:26` |
| `ctx.tool.hook("execute.after")` | child profile attachment metadata write and turn drift, counted from the tools that ran | `packages/plugin/src/effect/tool.ts:36` |
| `ctx.session.instructions.entry.put/remove` | one delegation nudge entry, keyed `spectre.delegation` | `packages/client/src/effect/api/api.ts:1520` |

OpenCode owns the catalogue, the session record, the decision call, and the hook dispatch. Spectre owns the profile file, the selection rule, the judge's question, and the refusal. `tools.update` builds the tool and attaches the guard in the same effect (`tools/index.ts:40`, `tools/index.ts:100`). A tool registered without the guard cannot happen. Every hook registration needs a `Scope` and returns a `Registration` with `dispose` (`packages/plugin/src/effect/registration.ts:13`). The guard never rewrites a call. It fails one, and only `execute.before` may fail with a `Tool.Error` (`packages/plugin/src/effect/tool.ts:57`). Spectre never calls `ctx.model.transform` and never switches the session model, so a routed model reaches exactly one child session.

## 4. Using it

### Resolve the whole table

Call `tools.spectre.routing({ task: "..." })` to route a task, or `tools.spectre.routing({ profile: "worker" })` to name one profile. Every routing call names a task or a profile. A call with neither fails closed with a `Tool.Error`. The answer carries the allowlist in `priority` order and the crosscheck order. Read `profiles[i].model.ref` and pass that string unchanged.

### Ask the judge to choose

```text
routing({ task: "restructure the loader across three files without changing behaviour" })
```

A config with no `judge`, or a `judge` with no explicit `model`, asks the active session LLM with `ctx.session.generate`. The prompt carries the task and every enabled profile `match` line, and asks for exactly one profile name or `none`. A `judge.model` pin uses `ctx.experimental.generate.decisions` with that model. `judge.status` reads `used` with a `profile`, and `confidence` only when the pinned decision transport reports one. `skipped` appears when the call names a profile, or on the setup-accepted answer which attaches no pending choice. A task the judge answers with `none`, names no configured profile for, or otherwise matches no profile is unroutable. The tool fails closed with an unroutable-task `Tool.Error` instead of a skipped judge. A host error, timeout, malformed answer, or invalid judge model fails closed with a judge-failure `Tool.Error`. A named profile the config does not define fails closed naming the missing profile. A config whose enabled profiles carry no `match` text is a `problems` answer.

### Spend more when the judge is unsure

A `confidence` below `judge.threshold` sets `judge.escalated` and `judge.effort`, and the row is resolved again at that effort. `judge.alternatives` carries the other readings, best first, so a caller can overrule the judge with evidence. The session LLM reports no confidence, so its choice is not escalated.

### Answer the setup question once

A project with no file and no usable session model answers `status: "setup"` with the starter set. Call `routing({ setup: "accepted" })` to write it, or `routing({ setup: "declined" })` to store the refusal. The tool asserts `edit` permission for the target path before it writes. It then writes the file through a temporary name and a rename (`tools/definitions/routing/service.ts:575`, `tools/definitions/routing/write.ts:72`).

### Attach a routed profile and spawn on the ref

Every new `subagent` spawn needs an attached routed profile. A `resolved` answer from `judge.status: "used"` or `input.profile` remembers one pending choice. The named-profile `skipped` judge also attaches its row. The choice holds that row's `agent`, primary `model.ref`, and optional `crosscheck.ref`. Each side can be claimed once by a new spawn whose `agent` and exact `model` match. A primary spawn and its crosscheck reviewer can both attach from one answer. Reuse of a consumed side, a mismatch, a missing pending choice, or a missing `model` fails closed. The `Tool.Error` names the forbidden profile attachment and `tools.spectre.routing`. A skipped judge without a named profile attaches none. The setup answer is one example. Each new routing call replaces or clears the session's pending choice. Spawn the row before routing again.

```text
subagent({ agent: "operator", description: "run the routing tests", model: "opencode-go/minimax-m3.1-flash-free#low" })
```

The guard checks a new spawn against `models` and requires that pending claim. A model outside the list fails with the allowlist in the message. The caller retries with a ref the tool returned. It also checks `agent` against `agentIds`. A name that is not one of the seven Spectre agents fails with the list in the message. The permission ruleset on every Spectre agent carries the same boundary. It holds a `subagent` deny on `*` followed by an allow for each id. That also covers a Code Mode `agent()` call, because both paths assert the same permission.

After the call completes, `execute.after` reads the child session and writes `{ current, history }` under `spectreProfile` in its metadata. Unrelated metadata keys survive. A new spawn starts with empty history. A resume that keeps the same `agent` and omits `model` (or passes the attached ref) keeps the child attachment. It needs no new choice. A resume that changes `agent` or `model` needs a newly claimed pending choice matching the new `agent` and exact ref. An agent switch without a model or route fails closed. A resume of a child without a valid attachment fails with a forbidden profile attachment error. On a switch, the prior current attachment is appended to history.

## 5. Contract

### `tools.spectre.routing`

- **Kind:** tool
- **Signature:** `Tool.Info<typeof Input, typeof Output>` ([index.ts, line 30](tools/definitions/routing/index.ts:30))

```ts
const Input = Schema.Struct({
  profile: Schema.optional(Schema.String),
  task: Schema.optional(Schema.String),
  setup: Schema.optional(Schema.Literals(["accepted", "declined"])),
});
const Output = Schema.Union([Resolved, Setup, Declined, Problems]);
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `profile` | `string` | no | absent | Return one profile row, and name it in `asked`. It skips the judge; a missing profile fails closed |
| `task` | `string` | no | absent | The statement the judge classifies. Required unless `profile` or `setup` is given |
| `setup` | `"accepted" \| "declined"` | no | absent | The stored answer to the setup question |

- **Returns / effects:** one of four shapes, discriminated by `status` ([index.ts, lines 129 to 182](tools/definitions/routing/contract.ts:99)).

| `status` | Fields | When |
| --- | --- | --- |
| `resolved` | `profiles`, `models`, `crosscheck`, `sources`, `asked`, `judge`, optional `warnings` | every read and check passed |
| `setup` | optional `provider`, `models`, `profiles`, `source` | no file, no session model, and nothing declined |
| `declined` | `source` | a file stores `setup: "declined"` |
| `problems` | `problems`, optional `models` and `crosscheck` | a read or a check found a fault |

A profile row carries `name`, `agent`, a `Spent` model, and an `excluded` array. It also carries optional `match`, `effort`, `crosscheck`, and `crosscheckProblem` ([index.ts, line 79](tools/definitions/routing/contract.ts:50)).

| Field | Type | Meaning |
| --- | --- | --- |
| `ref` | `string` | `provider/id#rung`, the string for `subagent` |
| `rung` | `string?` | the rung asked for, absent on a pin or a floor model |
| `pinned` | `boolean` | the profile named this model |
| `steppedUp` | `boolean` | the ladder had no rung at the requirement |
| `below` | `string?` | the rung under the one used |
| `family` | `string?` | the catalogue family |
| `rungs` | `string[]` | every rung the model declares, in catalogue order |
| `cost` | `{ input, output }` | money per million tokens |

`judge` is `{ status: "used", profile, confidence?, escalated?, effort?, alternatives? }` or `{ status: "skipped", reason }` ([index.ts, line 97](tools/definitions/routing/contract.ts:68)). `skipped` appears for a named-profile call (which attaches its row) or the setup-accepted answer (which attaches none). An excluded row holds `name`, `ref`, `reason`, `rungs`, and the optional highest `reaches`.

- **Errors:** a config fault never reaches the error channel. It arrives as `status: "problems"` with one line per fault (`tools/definitions/routing/contract.ts:150`). A write that the filesystem refuses fails with a `Tool.Error` naming the path, and a decode refusal stays a problem line. A call with no task and no profile, a named profile the config does not define, an unroutable task, and a judge failure fail closed with a `Tool.Error`. A config whose enabled profiles carry no `match` text is a problem line.

### `spectre.json`

- **Kind:** config
- **Signature:** `Config`, decoded with `Schema.decodeUnknownSync(Config, { onExcessProperty: "error" })` (`tools/definitions/routing/load.ts:44`)

| Key | Type | Default | Meaning for routing |
| --- | --- | --- | --- |
| `models` | `Record<string, string \| null>` | `{}` | alias to ref. `null` removes one an earlier file set |
| `priority` | `string[]` | absent | spend order, highest first. An absent list is a problem |
| `crosscheck` | `string[]` | absent | fallback order. Absent allows every model, empty allows none |
| `profiles.<name>.effort` | `string` | absent | the requirement, compared by the known order |
| `profiles.<name>.model` | `string \| string[]` | absent | a pin, or several in preference order |
| `profiles.<name>.crosscheck` | `{ effort?, model? }` | absent | the second opinion, as requirement or pin |
| `profiles.<name>.agent` | `string` | `spectre`, or `operator` for three profiles | the agent the child runs under |
| `judge` | `{ kind?, model?, timeout?, threshold? } \| null` | absent | the classifier. Absent or a missing `model` uses the session LLM; an explicit `model` pins the JEV decision transport. `kind` accepts only `"jev"`, `timeout` is a non-negative integer, and `threshold` is in 0..1 |
| `setup` | `"declined"` | absent | the stored refusal |

`profiles` falls back to `DEFAULT_PROFILES` when a file decodes, states no profiles, and stores no marker (`tools/definitions/routing/load.ts:237`). `judge.timeout` defaults to 2000 ms (`tools/definitions/routing/jev.ts:11`), `judge.threshold` to 0.7 (`tools/definitions/routing/policy.ts:13`), and `profiles.*.agent` to `spectre` (`tools/definitions/routing/types.ts:216`). No default judge model is resolved; without an explicit `judge.model` the active session LLM answers. The tool reads neither `$schema` nor `dictionary`. Discovery and merge belong to [Configuration](./configuration.md).

- **Errors:** a fault names its key, as `profiles.worker.effort: "low" is not an effort any model in the catalogue declares` (`tools/definitions/routing/check.ts:189`).

### `resolve`

- **Kind:** module function, exported as `resolveProfile` ([index.ts, line 125](tools/definitions/routing/index.ts:125))
- **Signature:** ([resolve.ts, line 302](tools/definitions/routing/resolve.ts:303))

```ts
export const resolve = (
  profile: string,
  entry: ProfileEntry,
  candidates: ReadonlyArray<Candidate>,
  defaultAgent: string,
  crosscheck?: ReadonlyArray<string>,
): {
  readonly resolution: Resolution | undefined;
  readonly excluded: ReadonlyArray<Excluded>;
  readonly problem: string | undefined;
}
```

- **Parameters / properties:** `profile` is the report name. `entry` is one decoded profile. `candidates` are the allowlist entries that resolved against the catalogue. `defaultAgent` is `DEFAULT_AGENT`. `crosscheck` is the fallback order, and `undefined` means every candidate can serve.

- **Returns / effects:** a `Resolution` with `profile`, `agent`, `primary`, optional `crosscheck`, optional `crosscheckProblem`, and `excluded` (`tools/definitions/routing/types.ts:193`). It is pure and reads no host state.

- **Errors:** four problem strings, and no throw. `profiles.<p>.model: "<alias>" is not an allowed model in this session, so the pin cannot be resolved.` (`tools/definitions/routing/resolve.ts:329`). The same line for `crosscheck.model` (`tools/definitions/routing/resolve.ts:351`). `profiles.<p>: it states no effort and no model, so the resolver has no requirement.` (`tools/definitions/routing/resolve.ts:381`). `profiles.<p>.effort: no allowed model reaches "<effort>". Highest rungs: <alias> <rung>, ...` (`tools/definitions/routing/resolve.ts:407`).

### `decide`

- **Kind:** module function, the play-safe policy ([policy.ts, line 58](tools/definitions/routing/policy.ts:58))
- **Signature:**

```ts
export const decide = (
  input: { profile: string; confidence: number | undefined; alternatives?: ReadonlyArray<{ profile: string; probability: number }> },
  profiles: Readonly<Record<string, Profile>>,
  threshold: number = PLAY_SAFE,
): Choice | undefined
```

- **Parameters / properties:** `input.profile` is the judge's name, `confidence` its probability, `alternatives` its other readings. `profiles` is the configured table. `threshold` is the doubt line.

- **Returns / effects:** `{ profile, effort?, escalated, alternatives }`, or `undefined` when the profile is not in the table (`tools/definitions/routing/policy.ts:76`). A confidence under the threshold raises one step on the known order, and the ceiling stays put.

- **Errors:** none. A missing confidence spends the profile at its own effort, because a number nobody reported is not a number to threshold on.

### `attachRoutingGuard`

- **Kind:** hook registration
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>` ([guard.ts, line 558](tools/definitions/routing/guard.ts:558))
- **Parameters / properties:** `ctx` supplies `tool.hook`, `session.hook`, `session.get`, `session.update`, and `model.list`.

| Hook | Job | Source |
| --- | --- | --- |
| `execute.before` | refuse a `subagent` agent outside `agentIds`, require a model and matching claimed profile attachment, refuse a model outside `models`, and refuse a same-family review | `tools/definitions/routing/guard.ts:580` |
| `execute.after` | write child profile attachment metadata, count drift, and write or clear the delegation entry | `tools/definitions/routing/guard.ts:589` |
| `session.hook("context")` | rewrite the `subagent.model` description, shape escalation notes | `tools/definitions/routing/guard.ts:569` |
| `session.hook("prompt")` | drop an accidental YubiKey OTP, reset drift | `tools/definitions/routing/guard.ts:573` |

- **Returns / effects:** four scoped hooks and four in-memory maps, each capped at 256 entries (`tools/definitions/routing/guard.ts:319`). The exported attachment API is `rememberChoice(sessionID, choice | undefined)`, `claimChoice(sessionID, agent, modelRef)`, and `profileAttachmentsOf(metadata)` (`tools/definitions/routing/attachment.ts:41`, `tools/definitions/routing/attachment.ts:60`, `tools/definitions/routing/attachment.ts:118`).

- **Errors:** four `Tool.Error` messages, each naming the retry. `Agent "<raw>" is not a Spectre agent. Call tools.spectre.routing in execute and pass agent: profile.agent. Spectre agents: <list>.` (`tools/definitions/routing/guard.ts:153`). `Forbidden profile attachment: <state>. Every subagent spawn must carry an attached routed profile: call tools.spectre.routing in execute and pass agent: profile.agent with model: profile.model.ref or profile.crosscheck.ref exactly.` (`tools/definitions/routing/guard.ts:188`). `Model "<raw>" is not in spectre.json models allowlist (<list>). Call tools.spectre.routing in execute and pass profile.model.ref.` (`tools/definitions/routing/guard.ts:284`). `Cross-family review required: "<raw>" shares family "<family>" with the active session model. Use a different-family crosscheck model from spectre.json such as "<ref>" ...` (`tools/definitions/routing/guard.ts:134`).

### `model-router`

- **Kind:** skill
- **Signature:** `SKILL.md` plus four references: `answer-shape.md`, `subagent-call.md`, `routing-flow.md`, `worked-example.md` (`skills/definitions/model-router/SKILL.md:168`)
- **Parameters / properties:** the caller-facing procedure. Evaluate the task, ask the tool, choose from `judge` or the `match` lines, then spawn on `model.ref` (`skills/definitions/model-router/SKILL.md:7`).
- **Returns / effects:** none. It instructs a session, and the tool does the work.
- **Errors:** none at load.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Hub as hub agent
  participant Tool as tools.spectre.routing
  participant Host as OpenCode
  participant Load as load.ts
  participant Resolve as resolve.ts
  participant Judge as judge
  participant Guard as execute.before
  Hub->>Tool: routing({ task })
  Tool->>Host: ctx.session.get({ sessionID })
  Host-->>Tool: location.directory and model
  Tool->>Load: load(directory)
  Load-->>Tool: tables, sources, problems
  Tool->>Host: ctx.model.list()
  Host-->>Tool: catalogue rows
  Tool->>Resolve: resolve(profile, entry, candidates, crosscheck)
  Resolve-->>Tool: primary, crosscheck, excluded
  Tool->>Judge: judge(task) via session.generate or pinned decide
  Judge->>Host: session.generate({ sessionID, prompt }) or decide({ model, input, questions })
  Host-->>Judge: profile name, none, probabilities, or error
  Judge-->>Tool: profile, or fail closed
  Tool-->>Hub: resolved (pending choice attached)
  Hub->>Host: subagent({ agent, model: ref })
  Host->>Guard: execute.before
  Guard->>Guard: claimChoice(session, agent, model)
  Guard->>Load: load(directory) on new spawn
  Guard-->>Host: void, or Tool.Error
  Host-->>Hub: child sessionID
  Host->>Guard: execute.after(completed)
  Guard->>Host: session.update(child metadata)
```

The read is per call, not per plugin instance. `routing` runs `load` at least once, and `execute.before` runs it again on every new spawn. An edit therefore lands on the next call. The agent refusal runs before any config read. The allowlist refusals read the config. `routing` has no failure channel, and a config fault never adds one. Durable state is the file and child session metadata. Only the setup answer writes the file. `execute.after` writes child metadata after a claimed spawn or switch. The drift maps, the described `subagent` schema, and the instruction entry live for the session. The agent check and attachment requirement hold for every `subagent` call from an agentId caller. A plain resume with the same agent and `model` omitted or equal keeps the child attachment. It needs no new claim. A declined config, a config with problems, or an empty spendable allowlist skips the allowlist refusal. It still requires the matching pending claim (`tools/definitions/routing/guard.ts:268`, `tools/definitions/routing/guard.ts:280`). A `ctx.model.list` that the host does not expose also skips the allowlist refusal (`tools/definitions/routing/guard.ts:113`).

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| No file, and the session model is unusable | `status: "setup"` with the starter set | answer `setup`, or skip routing |
| A file stores `setup: "declined"` | `status: "declined"` with `source` | remove the key to route again |
| `priority` omits, repeats, or invents an alias | one `problems` line per disagreement (`tools/definitions/routing/order.ts:56`) | rewrite `priority` |
| A pin names an alias outside `models` | `profiles.<p>.model: ... is not an allowed model in this session` | fix the alias, or drop the pin |
| No allowed model reaches the effort | `problems`, with each alias and its highest rung | lower the effort, or allow a higher model |
| A declared crosscheck finds no model | `crosscheckProblem` on the row, and the row still resolves | widen `crosscheck`, or accept one model |
| The judge times out, throws, or answers a malformed answer or invalid model | the call fails closed with `The judge failed: ...` (`tools/definitions/routing/jev.ts:127`) | fix the judge config or host, then retry |
| No task or profile is given, a named profile is not defined, no enabled profile has `match` text, or the judge answers `none` | the call fails closed with a `Tool.Error` naming the missing task or `profiles.<name>`, a `problems` answer, or `Unroutable task: ...` | pass `task`, fix the profile name, add a `match` line, or restate the task |
| A new spawn has no model, no pending choice, a mismatch, or reuses a consumed side | the call fails with `Forbidden profile attachment: ...` | call `tools.spectre.routing` and pass its exact `agent` and `model.ref`; each side attaches once |
| A resume has no valid attached child profile, or switches agent without a model/route | the call fails with `Forbidden profile attachment: ...` | attach a valid child or route a new choice for the switch |
| A spawn names a model outside `models` | the call fails with `Model "<raw>" is not in spectre.json models allowlist` | retry with `profile.model.ref` |
| A spawn names an agent outside `agentIds` | the call fails with `Agent "<raw>" is not a Spectre agent` | retry with `profile.agent` |
| A review spawn shares the parent's family | the call fails with `Cross-family review required` | pass another family from the crosscheck order |
| `judge.threshold` sits outside 0 to 1 | the config fails to decode with a `judge.threshold` problem | keep the threshold in 0..1 |
| `judge.timeout` is negative or fractional | the config fails to decode with a `judge.timeout` problem | pass a non-negative integer of milliseconds |

## 8. Evidence

All commands ran on 2026-12-08 in the repository root. The probes below predate the session LLM judge change. The current judge paths are pinned by `test/routing/tool.test.ts` and `test/routing/jev.test.ts`.

```sh
bun test test/routing
# 371 pass, 0 fail, 1027 expect() calls, 17 files
bun test test/skills/model-router.test.ts test/tui/routing-blade.test.ts test/tui/routing-history.test.ts
# 24 pass, 0 fail, 113 expect() calls, 3 files
bun run typecheck
# $ tsc --noEmit
bun run docs.check -- docs/features/model-routing.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

The attachment contract and guard behavior are pinned by `test/routing/attachment.test.ts` and `test/routing/guard.test.ts`. Named-profile and judge-used answers record one pending choice. Non-selected results clear it. Exact primary and crosscheck claims succeed once each. Reuse, mismatch, and missing model fail closed. `execute.after` writes child metadata and prior history is preserved on a switch.

`ladderOf` sorts the variant ids by the known order, so `high, low` reads as `low, high`. An unranked name such as `turbo` keeps its own slot and never steps up (`tools/definitions/routing/effort.ts:131`). One claim lacks a runtime probe: the judge's live host call. The probes inject the decision effect, so the timeout and error paths rest on source and tests.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| OpenCode citations embedded in the routing source still use the previous pin and point past the current constructs. This page reanchors those constructs at `v2.6.7`. | `tools/definitions/routing/catalogue.ts:13` describes `Model.Info`, now at `packages/schema/src/model.ts:169-201`. `tools/definitions/routing/effort.ts:66` describes `supports`, now at `packages/core/src/variant.ts:15-24`. | #183 |

Checks 1 to 6 from the gap lens return `pass` or `n/a`. The tool registers through `ctx.tool.transform`, and every hook lives inside the plugin scope. The refusal is a `Tool.Error` from `execute.before`. The only config-file write is the setup answer. The guard writes only child profile attachment metadata. The seventh check produced the row above.

## 10. References

- **Entry points:** `tools/definitions/routing/index.ts:30`, `tools/definitions/routing/guard.ts:558`, `skills/definitions/model-router/SKILL.md:1`
- **Internals:** `tools/definitions/routing/attachment.ts:1`, `tools/definitions/routing/resolve.ts:303`, `tools/definitions/routing/effort.ts:124`, `tools/definitions/routing/policy.ts:58`, `tools/definitions/routing/judge.ts:66`, `tools/definitions/routing/jev.ts:135`, `tools/definitions/routing/order.ts:34`, `tools/definitions/routing/catalogue.ts:27`, `tools/definitions/routing/check.ts:93`, `tools/definitions/routing/types.ts:75`, `tools/definitions/routing/load.ts:161`, `tools/definitions/routing/locate.ts:161`, `tools/definitions/routing/host.ts:27`, `tools/definitions/routing/write.ts:72`, `tools/definitions/routing/delegation.ts:29`
- **Tests:** `test/routing/resolve.test.ts`, `test/routing/effort.test.ts`, `test/routing/policy.test.ts`, `test/routing/judge.test.ts`, `test/routing/jev.test.ts`, `test/routing/guard.test.ts`, `test/routing/attachment.test.ts`, `test/routing/check.test.ts`, `test/routing/tool.test.ts`, `test/skills/model-router.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/plugin.ts:30`, `packages/plugin/src/effect/session.ts:223`, `packages/plugin/src/effect/tool.ts:25`, `packages/plugin/src/effect/model.ts:25`, `packages/client/src/effect/api/api.ts:1643-1651`, `packages/client/src/effect/api/api.ts:1520`, `packages/plugin/src/effect/registration.ts:13`, `packages/ai/src/decision.ts:106`, `packages/schema/src/model.ts:169`
- **Related:** [Configuration](./configuration.md), [Delegation to subagents](./delegation.md), [Agent registry](./agent-registry.md), [Architecture](../ARCHITECTURE.md)
