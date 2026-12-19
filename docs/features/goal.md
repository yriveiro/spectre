---
feature: goal
title: Goal loop contract
description: Arm the host /goal loop with an exit predicate, one check, and a durable run ledger.
status: built
owner: tools/definitions/goal/index.ts, tools/definitions/goal/contract.ts, tools/definitions/goal/ledger.ts, tools/definitions/goal/read.ts, commands/definitions/drive/, commands/definitions/babysit/, skills/definitions/playbook-autonomous-run/, skills/definitions/playbook-babysit/, test/goal/
opencode: 2.6.3
verified: 2026-12-08
issues: none
---

# Goal loop contract

> Give one session a checkable exit condition, then let the host's `/goal` loop re-enter it until the check passes, the reviewer stops it, or the ledger records why.

**What you get**

- One call turns a task into a goal the host owns and re-enters after every turn.
- The arm refuses an unsafe place or a child session: the main worktree, the trunk, and a detached HEAD.
- `.spectre/run.md` carries the objective, the check, and one row per round past a pause, a restart, or a compaction.

## At a glance

| | |
| --- | --- |
| Status | built |
| OpenCode surface | `ctx.rpc(Goal.Definition).get`, `ctx.session.get`, `ctx.session.command`, `ctx.location.project.canonical`, `ctx.vcs.get`, `ctx.tool.transform`, `Tool.Context.sessionID`; the host's `experimental.idle` hook drives the loop |
| Entry points | tool `tools.spectre.goal`, commands `/drive` and `/babysit`, skills `playbook-autonomous-run` and `playbook-babysit` |
| Configuration | none; fixed bounds `MAX_OBJECTIVE` and `FORBIDDEN` at `tools/definitions/goal/contract.ts:4` and `tools/definitions/goal/contract.ts:12` |
| Tests | `test/goal/arm.test.ts`, `test/goal/contract.test.ts`, `test/goal/read.test.ts`, `test/goal/schema.test.ts` |

## 1. Problem

An agent asked to fix a failing suite can stop after one plausible edit and report success. The report reads the same whether the suite passes or the branch still fails, because nothing forces a measurement. A long task makes this worse. Every turn starts from a summary, and the reason for the last change survives only if someone wrote it down. The user then re-reads the diff to decide whether the work is finished, which is the job they delegated. The failure is not a wrong answer, it is an answer with no exit condition.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| `Goal.State` | the host's record for one session: objective, status, rounds, max rounds, stalls, reason, and `updatedAt` |
| objective | the composed text the host stores and repeats in every prompt and in the reviewer's prompt |
| predicate | one sentence that can come out false |
| check | the one command or tool call that settles the predicate |
| reviewer | the host's separate model call that reads the conversation at idle |
| arm | validate the fields, send the built-in `goal` command, read the state back, write the ledger header |
| round | one continuation the host sends, counted from the kickoff at round 0 |
| stall | a round with no tool call, or the same reviewer reason as the round before |
| ledger | `.spectre/run.md`, the prose file in the feature worktree |

```mermaid Architecture
flowchart LR
  subgraph Spectre
    drive["/drive"]
    babysit["/babysit"]
    tool["tools.spectre.goal"]
    place["place()"]
    contract["compose()"]
    ledger[".spectre/run.md"]
  end
  subgraph OpenCode
    command["built-in /goal command"]
    state[("Goal.State, key session:ID")]
    turn["session turn"]
    idle["experimental.idle hook"]
    reviewer["judge() reviewer"]
  end
  drive -->|"names playbook-autonomous-run"| tool
  babysit -->|"names playbook-babysit"| tool
  tool -->|"measure(ctx, directory)"| place
  tool -->|"validate(fields)"| contract
  tool -->|"ctx.session.command(name goal)"| command
  command -->|"write(session:ID)"| state
  command -->|"send(kickoff)"| turn
  tool -->|"ctx.rpc(Goal.Definition).get"| state
  tool -->|"ensureHeader()"| ledger
  turn -->|"end(turn)"| idle
  idle -->|"judge(session, goal, shells)"| reviewer
  reviewer -->|"verdict(continue, done, blocked, paused, wait)"| state
  state -->|"send(continuation)"| turn
```

The Spectre side holds three surfaces and one file. `/drive` and `/babysit` are prompt commands, so they give the model a procedure and the model calls `tools.spectre.goal`. The tool measures the worktree from the host's canonical directory and branch, then falls back to git when the host cannot answer. It refuses an unsafe place and composes the objective from the fields. It arms the loop with `ctx.session.command`, which runs the host's built-in `goal` command. The host writes `Goal.State` under the key `session:ID` and sends a kickoff message into the session. Every time the session would go idle, the host's `experimental.idle` hook calls the reviewer. A `continue` verdict increments the round and sends a continuation. A `done` verdict settles the goal as complete. A `wait` verdict leaves it active for the shell that wakes the session, and every other verdict pauses it. The tool reads `Goal.State` with `ctx.rpc(Goal.Definition).get` and writes the ledger header once per goal id. The host state holds the loop and the budget, and the file holds the history a later session reads.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.rpc(Goal.Definition).get` | reads the live `Goal.State`, or null | `@opencode/schema` `v2.6.3`: `packages/schema/src/goal.ts:33` |
| `ctx.session.get` | `parentID` and `location.directory` | `@opencode/plugin` `v2.6.3`: `packages/client/src/effect/api/api.ts:174` |
| `ctx.session.command` | runs the built-in `goal` command with the composed objective | `@opencode/plugin` `v2.6.3`: `packages/client/src/effect/api/api.ts:230` |
| `ctx.location.project.canonical` | the main checkout, compared with the session directory to refuse `main-worktree` | `@opencode/schema` `v2.6.3`: `packages/schema/src/location.ts:25` |
| `ctx.vcs.get` | the current branch and the trunk, the two facts the linked-worktree refusals need | `@opencode/plugin` `v2.6.3`: `packages/client/src/effect/api/api.ts:3222` |
| `Tool.Context.sessionID` | the session to arm or read | `@opencode/schema` `v2.6.3`: `packages/schema/src/tool.ts:39` |
| `ctx.tool.transform` | registers `goal` in the `spectre` namespace | `@opencode/plugin` `v2.6.3`: `packages/plugin/src/effect/tool.ts:64` |
| `ctx.command.transform` | registers `/drive` and `/babysit` | `@opencode/plugin` `v2.6.3`: `packages/plugin/src/effect/command.ts:25` |

The host owns the loop, the reviewer, and the round budget. The goal plugin publishes one RPC method, `get` (`packages/schema/src/goal.ts:33`), so a plugin can read a goal but cannot arm one through RPC. The only arm path is the user-facing `goal` command, which Spectre runs through `ctx.session.command` at `tools/definitions/goal/service.ts:179`.

The command registry keys a command by name and a later registration replaces an earlier one (`packages/core/src/command.ts:66`). A plugin that registers `goal` shadows the built-in command, so the call may start no goal. The tool guards against that: after the call it reads `Goal.State` back and requires an active goal with the composed objective (`tools/definitions/goal/service.ts:204`). A missing state is a `failed` result, never an `armed` one.

Spectre adds no session hook and no subscription for this feature. The loop runs on the host's `experimental.idle` hook (`packages/core/src/plugin/goal.ts:265`), and the reviewer runs there as a separate model call (`packages/core/src/plugin/goal.ts:145`). The tool never calls the reviewer and never sets the goal complete. It reads the reviewer's last `reason` and the `rounds` count from `Goal.State`, and it returns the remaining budget. A verdict also carries an optional `next_step` (`packages/core/src/plugin/goal.ts:42`), which the host puts in the continuation text (`packages/core/src/plugin/goal.ts:260`). `Goal.State` does not hold it, so `status` cannot return it after a restart. The host offers `wait` only while a background shell runs (`packages/core/src/plugin/goal.ts:177`).

The host also owns pause rules. An active goal pauses on a server restart (`packages/core/src/plugin/goal.ts:199`), at the round limit (`packages/core/src/plugin/goal.ts:214`), and after three stalls (`packages/core/src/plugin/goal.ts:246`). It also pauses after thirty idle minutes (`packages/core/src/plugin/goal.ts:312`). Spectre reports those states and does not override them.

## 4. Using it

### Drive one task

Open a feature worktree with `/wt retry-queue`, then type the task:

```text
/drive Make the retry queue pass its tests
```

The command reads the text after `The user added:` as the objective (`commands/definitions/drive/prompt.md:7`). It names the predicate and the check, then calls the tool:

```js
const armed = await tools.spectre.goal({
  action: "arm",
  objective: "Make the retry queue pass its tests",
  predicate: "bun test returns zero failures",
  check: "bun test",
});
```

On an `armed` result, reply with the objective, the predicate, the check, and the ledger path. Work one unit per turn, quote the check output, and append the ledger row before the turn ends. The reviewer answers `done`, not the model (`commands/definitions/drive/prompt.md:50`).

### Resume a run

After a pause, a restart, or a new session, read the live state first:

```js
const state = await tools.spectre.goal({ action: "status" });
```

`state.goal` holds the status and the last reviewer reason, `state.remaining` is `maxRounds - rounds`, and `state.ledgerExists` reports whether the ledger file is there. The ledger holds the rows a later round reads.

### Babysit a stack

```text
/babysit 412 413
```

This arms the same loop with `playbook: "playbook-babysit"`. The predicate is a `tools.spectre.stack` verdict of `clear` with no unresolved review thread, and the check is one call to it (`commands/definitions/babysit/prompt.md:13`). The procedure never merges.

## 5. Contract

### `goal`

- **Kind:** tool
- **Signature:** `goal(ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output>`, declared at `tools/definitions/goal/index.ts:10`
- **Input:** a union of `Arm` and `Status`, with annotations omitted for length

```ts
const Arm = Schema.Struct({
  action: Schema.Literals(["arm"]),
  objective: Schema.String,
  predicate: Schema.String,
  check: Schema.String,
  evidence: Schema.optional(Schema.String),
  playbook: Schema.optional(
    Schema.Literals(["playbook-autonomous-run", "playbook-babysit"]),
  ),
});

const Status = Schema.Struct({
  action: Schema.Literals(["status"]),
});

export const Input = Schema.Union([Arm, Status]);
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"arm"` or `"status"` | yes | none | which half runs |
| `objective` | string | on `arm` | none | one imperative sentence, in the user's words |
| `predicate` | string | on `arm` | none | the exit condition, as a statement that can come out false |
| `check` | string | on `arm` | none | one command or `tools.spectre.*` call, one line, no `&`, `<`, `>` |
| `evidence` | string | no | none | extra evidence the run must show, one line |
| `playbook` | `"playbook-autonomous-run"` or `"playbook-babysit"` | no | `playbook-autonomous-run` | the procedure composed into the objective, set at `tools/definitions/goal/contract.ts:116` |

- **Returns / effects:** the output is one of four shapes, declared at `tools/definitions/goal/service.ts:60` to `tools/definitions/goal/service.ts:87`

| `status` | Fields | Effect |
| --- | --- | --- |
| `armed` | `goal`, `ledger`, optional `problems` | the host goal is active and the ledger header is present, or `problems` carries a warning while the loop runs |
| `read` | `goal` or null, `remaining` or null, `ledger`, `ledgerExists` | no state change |
| `rejected` | `problems` | no state change, the message names the fix |
| `failed` | `problems` | the call could not settle the state |

`goal` on an armed or read result is a `GoalView`: required `id`, `objective`, `status` (`active`, `paused`, `complete`), `rounds`, `maxRounds`, `updatedAt`, and optional `reason` and `stalls` (`tools/definitions/goal/index.ts:9`). `arm` writes the ledger header at `tools/definitions/goal/ledger.ts:13`: the goal id, objective, session, worktree and branch, exit, check, optional evidence, armed time, and the five-column table `round`, `changed`, `check output`, `predicate moved`, `head`.

- **Errors:** the tool returns `rejected` or `failed` values instead of failing its effect. An interrupt passes through (`tools/definitions/goal/service.ts:259`). The refusals are:
  - A child session, an active goal with a different objective, or a paused goal (`tools/definitions/goal/service.ts:141`, `tools/definitions/goal/service.ts:158`, `tools/definitions/goal/service.ts:176`).
  - `main-worktree`, `main-branch`, `detached`, or `not-a-repository` from `place` (`tools/definitions/goal/read.ts:119`), each with the `/wt` instruction from `tools/definitions/goal/contract.ts:153`.
  - A field that is empty, padded with whitespace, multi-line, or contains `&`, `<`, or `>` (`tools/definitions/goal/contract.ts:81`).
  - A composed objective over 4,000 characters (`tools/definitions/goal/contract.ts:142`).
  - A call with no `sessionID` returns `failed` (`tools/definitions/goal/service.ts:254`).

### `/drive`

- **Kind:** command
- **Signature:** `export const drive = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "drive", description: "drive one task to its exit predicate under the built-in goal loop" })`, at `commands/definitions/drive/index.ts:13`
- **Parameters / properties:** the user text after `/drive`, appended to the prompt as `The user added: <text>` (`commands/definition.ts:57`)
- **Returns / effects:** sends `prompt.md` to the session through `ctx.session.prompt` (`commands/definition.ts:54`)
- **Errors:** a missing prompt file dies the command with a named error (`commands/definition.ts:37`)

### `/babysit`

- **Kind:** command
- **Signature:** `export const babysit = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "babysit", description: "drive a pull-request stack to merge-ready under the built-in goal loop" })`, at `commands/definitions/babysit/index.ts:12`
- **Parameters / properties:** PR numbers and an optional mode from the user text (`commands/definitions/babysit/prompt.md:7`)
- **Returns / effects:** the same prompt send, with the stack predicate and `playbook: "playbook-babysit"`
- **Errors:** the same missing-prompt path as `/drive`

### `playbook-autonomous-run`

- **Kind:** skill
- **Signature:** `Definition` with `id` and `name` `playbook-autonomous-run`, `autoinvoke: false`, and catalog tier `pull`, at `skills/definitions/playbook-autonomous-run/index.ts:4`
- **Parameters / properties:** none
- **Returns / effects:** loads `SKILL.md`, the six-phase procedure a goal round follows
- **Errors:** none

### `playbook-babysit`

- **Kind:** skill
- **Signature:** `Definition` with `id` and `name` `playbook-babysit`, `autoinvoke: false`, and catalog tier `pull`, at `skills/definitions/playbook-babysit/index.ts:4`
- **Parameters / properties:** none
- **Returns / effects:** loads `SKILL.md`, the stack procedure a babysit round follows
- **Errors:** none

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  actor User
  participant Drive as /drive
  participant Tool as tools.spectre.goal
  participant Vcs as host ctx.vcs
  participant Git as git fallback
  participant Session as host session
  participant Goal as host goal plugin
  participant Reviewer as judge() reviewer
  participant Ledger as .spectre/run.md

  User->>Drive: /drive objective
  Drive->>Tool: arm(objective, predicate, check)
  Tool->>Session: ctx.session.get
  Session-->>Tool: parentID, location.directory
  Tool->>Vcs: ctx.vcs.get, plus ctx.location.project.canonical
  Vcs-->>Tool: branch current and default, or a failure
  Tool->>Git: on a host failure, rev-parse the root, the git dir, the common dir, and the branch
  Git-->>Tool: place, or the reason it is not a feature worktree
  Tool->>Tool: parseContract, compose
  Tool->>Goal: ctx.session.command(name goal)
  Goal->>Goal: write Goal.State
  Goal->>Session: kickoff
  Goal-->>Tool: command returns
  Tool->>Goal: ctx.rpc(Goal.Definition).get
  Goal-->>Tool: Goal.State
  Tool->>Ledger: ensureHeader()
  Tool-->>Drive: armed
  Note over Session,Reviewer: on every idle turn
  Goal->>Reviewer: judge(sessionID, goal, shells)
  Reviewer-->>Goal: done, continue, blocked, paused or wait
  Goal->>Session: continuation on continue
  Goal->>Goal: settle on done, blocked or paused
```

Registration happens once per project instance. The tool joins the registry in `ctx.tool.transform` (`tools/index.ts:66`), and the two commands join in `ctx.command.transform` (`commands/index.ts:17`). A transform needs a `Scope` and returns a `Registration` (`packages/plugin/src/effect/registration.ts:27`), so both end with the project instance.

`arm` is idempotent for the same objective. A second call finds an active goal with the same composed text, sends no second command, and writes no second ledger section (`test/goal/arm.test.ts:140`). A command that fails after the host writes the goal still returns `armed` with `problems`, because the state read back is the proof that the loop runs (`tools/definitions/goal/service.ts:182`).

Two stores hold the run. `Goal.State` lives in the host goal plugin's per-session storage under `session:ID` (`packages/core/src/plugin/goal.ts:37`), and `.spectre/run.md` lives in the feature worktree (`tools/definitions/goal/contract.ts:77`). The host state survives a process restart only as a paused goal (`packages/core/src/plugin/goal.ts:199`). The ledger survives everything, because it is a file in the worktree.

`status` reads both stores and changes neither. It derives `remaining` from `maxRounds - rounds` and checks the ledger file with `Bun.file` (`tools/definitions/goal/service.ts:237`). When the session is not in a feature worktree, it reports the ledger path under the session directory instead (`tools/definitions/goal/service.ts:233`).

## 7. Failure modes

| Condition | Result | Recovery |
| --- | --- | --- |
| Child session calls `arm` | `rejected`, "A child session cannot arm a goal" (`tools/definitions/goal/service.ts:142`) | arm from the root session |
| Main worktree | `rejected` with the `/wt` instruction (`tools/definitions/goal/contract.ts:156`) | run `/wt <name>`, then arm there |
| Linked worktree on the trunk | `rejected`, names the trunk (`tools/definitions/goal/contract.ts:158`) | open a feature worktree |
| Detached HEAD | `rejected` (`tools/definitions/goal/contract.ts:160`) | move the session to the main worktree and open one |
| Not a git working tree | `rejected` with git's own reason (`tools/definitions/goal/contract.ts:162`) | open the project worktree |
| A different goal is active | `rejected`, names the active objective (`tools/definitions/goal/service.ts:161`) | `/goal clear`, then arm |
| A paused goal exists | `rejected` (`tools/definitions/goal/service.ts:175`) | `/goal resume` or `/goal clear` |
| A field is empty, padded, multi-line, or holds `&`, `<`, `>` | `rejected` with one problem per field (`tools/definitions/goal/contract.ts:99`) | fix that field and retry once |
| The composed objective exceeds 4,000 characters | `rejected`, names the length and the cap (`tools/definitions/goal/contract.ts:144`) | shorten the objective or the evidence |
| The command fails after the host writes state | `armed` with `problems` (`tools/definitions/goal/service.ts:196`) | the loop runs, continue the round |
| The `goal` command is shadowed or the host refuses the objective | `failed`, "did not read back" (`tools/definitions/goal/service.ts:198`) | run `/goal` to inspect the session |
| The ledger header cannot be written | `armed` with `problems` (`tools/definitions/goal/service.ts:94`) | repair the file next round |
| `Goal.State` cannot be read | `failed` (`tools/definitions/goal/service.ts:155`) | retry, then inspect the host |
| No session on the call | `failed` (`tools/definitions/goal/service.ts:254`) | call from a session |
| Round limit reached | host pauses, reason "Reached the limit of 50 rounds" (`packages/core/src/plugin/goal.ts:215`) | `/goal clear` and arm again |
| Three stalls in a row | host pauses, reason "Not making progress" (`packages/core/src/plugin/goal.ts:247`) | change the approach, then `/goal resume` |
| Thirty idle minutes | host pauses, names the wait limit (`packages/core/src/plugin/goal.ts:318`) | wake the work, then `/goal resume` |

## 8. Evidence

All probes ran on 2026-12-08.

```sh
bun test test/goal/
# 33 pass
# 0 fail
# 100 expect() calls
# Ran 33 tests across 4 files. [4.26s]
```

```sh
bun run docs.check -- docs/features/goal.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.3:packages/core/src/plugin/goal.ts |
  grep -n -E '^(export const (MAX_OBJECTIVE|MAX_ROUNDS|MAX_STALLS|WAIT_LIMIT)|const PREFIX|[[:space:]]+name: "goal",)'
# 22:export const MAX_OBJECTIVE = 4_000
# 23:export const MAX_ROUNDS = 50
# 24:export const MAX_STALLS = 3
# 26:export const WAIT_LIMIT = Duration.minutes(30)
# 37:const PREFIX = "session:"
# 418:        name: "goal",
```

```sh
bun -e 'import { Option, Schema } from "effect"; import { Input } from "./tools/definitions/goal";
const d = Schema.decodeUnknownOption(Input);
console.log(Option.isNone(d({ action: "arm", objective: "x", predicate: "y" })));
console.log(Option.isNone(d({ action: "pause" })));'
# true
# true
```

```sh
grep -n -E "subscribe|setInterval|setTimeout" tools/definitions/goal/*.ts
# no output
```

| Claim | Probe |
| --- | --- |
| The arm refuses a missing `check` before `execute` | `test/goal/schema.test.ts`, "an arm call without a check is refused before execute" |
| The same active objective sends one command and writes one header | `test/goal/arm.test.ts`, "the same active objective is idempotent and writes no second section" |
| A shadowed command reports `failed` instead of `armed` | `test/goal/arm.test.ts`, "the read-back is the gate: a command that does not change state is a failure" |
| A failed host write still reports the live goal | `test/goal/arm.test.ts`, "a command that fails after writing still reports the live goal" |
| A failed ledger write still returns `armed` with `problems` | `test/goal/arm.test.ts`, "a failed ledger header still returns armed with problems" |
| `place` answers `main-worktree`, `main-branch`, `feature` and `detached` from `ctx.location.project.canonical` and `ctx.vcs.get` and, when that read fails, from git | `test/goal/read.test.ts`, "the place a goal may arm" |
| The composed text carries the worktree, branch, predicate, check, ledger, and playbook | `test/goal/contract.test.ts`, "the composed objective carries the measured place, the predicate, the check and the ledger" |

The host answers first. `ctx.location.project.canonical` is the main checkout (`packages/schema/src/location.ts:25`), and `ctx.vcs.get` carries `current` and `default` (`packages/schema/src/vcs.ts:6-8`). Git remains the fallback for a failed `ctx.vcs.get`. It is also the only path that can name why a directory is not a working tree. `tools/definitions/goal/read.ts:40` runs the `rev-parse` and `symbolic-ref` calls the refusal message quotes.

The seven gap-lens checks, with the result each one returned:

1. **Primitive.** Pass. The host RPC publishes `get` alone (`packages/schema/src/goal.ts:33`), so `ctx.session.command` is the only arm path. The canonical directory and the VCS branch answer the place question, and git answers it only when the host read fails (probe above).
2. **Registration.** Pass. Both surfaces register through `ctx.tool.transform` (`tools/index.ts:66`) and `ctx.command.transform` (`commands/index.ts:17`). Neither shadows a built-in id.
3. **Scope.** Pass. The goal module starts no timer and subscribes to nothing (probe above).
4. **Permission.** Pass. The place refusal lives in `execute` at `tools/definitions/goal/service.ts:145`, and the tool declares `permission: "goal"` at `tools/definitions/goal/index.ts:18`.
5. **Schema.** Pass. A missing field and an unknown action both fail decode (probe above), and the values are JSON-safe.
6. **Suspend.** Pass. `arm` finishes inside the call, so it claims neither `idempotent` nor `durable` (`tools/definitions/goal/index.ts:18`). A repeat finds the active goal and writes nothing new (`test/goal/arm.test.ts:140`).
7. **Docs.** Pass. The claims above cite this repository at HEAD and OpenCode at `v2.6.3`.

## 9. Gaps and friction

None measured. The seven gap-lens checks ran against the source and the pin, and section 8 records each result.

## 10. References

- **Entry points:** `tools/definitions/goal/index.ts:10`, `commands/definitions/drive/index.ts:13`, `commands/definitions/babysit/index.ts:12`, `skills/definitions/playbook-autonomous-run/index.ts:4`, `skills/definitions/playbook-babysit/index.ts:4`
- **Internals:** `tools/definitions/goal/contract.ts:99`, `tools/definitions/goal/contract.ts:121`, `tools/definitions/goal/contract.ts:153`, `tools/definitions/goal/ledger.ts:30`, `tools/definitions/goal/read.ts:119`
- **Tests:** `test/goal/arm.test.ts`, `test/goal/contract.test.ts`, `test/goal/read.test.ts`, `test/goal/schema.test.ts`
- **Upstream:** `@opencode/schema` `v2.6.3` `packages/schema/src/goal.ts:11`, `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/tool.ts:64`, `packages/core/src/plugin/goal.ts:22`, `packages/core/src/plugin/goal.ts:265`, `packages/core/src/plugin/goal.ts:418`, `packages/core/src/command.ts:66`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md)
