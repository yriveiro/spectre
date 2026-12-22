---
feature: worktrees
title: Git worktrees
description: List, open, and safely remove git worktrees, moving the calling session into or out of each one.
status: built
owner: tools/definitions/worktrees/index.ts, tools/definitions/worktrees/classify.ts, tools/definitions/worktrees/read.ts, tools/definitions/worktrees/survey.ts, tools/definitions/worktrees/return/index.ts, tools/definitions/worktrees/return/home.ts, tools/definitions/worktrees/return/standing.ts, commands/definitions/wt/index.ts, commands/definitions/wt/prompt.md, skills/definitions/playbook-worktree-init/SKILL.md, skills/definitions/worktree-cleanup/SKILL.md
opencode: 2.6.7
verified: 2026-12-08
issues: 227
---

# Git worktrees

> Open a worktree for one unit of work, survey every worktree for lost work, and remove one without leaving a session in a directory that no longer exists.

**What you get**

- A worktree on its own branch, created and read back before the session moves into it.
- A survey that sorts every worktree into a bucket that says whether deletion loses work.
- A removal that moves the caller home first, refuses under a live goal, and never deletes a branch.

## At a glance

| | |
| --- | --- |
| Status | built. The three actions, the survey, the `/wt` command, two skills, and the session-return hook ship |
| OpenCode surface | `ctx.worktree.create`, `ctx.worktree.remove`, `ctx.session.move`, `ctx.session.get`, `ctx.session.hook("prompt")`, `ctx.tool.hook("execute.before")`, `ctx.rpc(Goal.Definition).get`, `ctx.location` |
| Entry points | `tools.spectre.worktrees`, `/wt`, `playbook-worktree-init`, `worktree-cleanup` |
| Configuration | none |
| Tests | `test/worktrees/audit.test.ts`, `test/worktrees/classify.test.ts`, `test/worktrees/lifecycle.test.ts`, `test/worktrees/refusal.test.ts`, `test/worktrees/remove.test.ts`, `test/worktrees/start.test.ts`, `test/durable/phases.test.ts`, `test/commands/wt.test.ts`, `test/hooks/session-return.test.ts`, `test/skills/worktree-rule.test.ts` |

## 1. Problem

A change needs its own branch.
In a shared checkout, `git switch -c` moves every session in that checkout onto the new branch, so a parallel session loses the tree it was reading.
`git worktree add` makes a second directory, but the session keeps working in the first one, and the new directory sits unused.
Neither command answers the cleanup question: which directory still holds work that exists nowhere else.
A wrong answer deletes a branch that nobody pushed, and the evidence goes with the directory.
The user is a developer or an agent who runs several changes at once.
The moment is when the shared checkout stops being the right place to work.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Worktree | A directory with its own checked-out branch, backed by the same git object store as every other worktree. |
| Main worktree | The worktree on branch `main`. A start may only begin there, and a removal sends the caller there. |
| Linked worktree | Any other worktree git lists. Each one is a separate directory, usually on its own branch. |
| Bare repository | A repository with no checked-out tree. Git lists it first, and it holds no branch (`tools/definitions/worktrees/read.ts:106`). |
| Worktree root | The parent for new worktrees: a sibling of the repository, named `<repository>-worktrees` (`tools/definitions/worktrees/read.ts:87`). |
| Bucket | One of `hold-wip`, `hold-unpushed`, `safe`, `review`. It says whether deleting the directory loses work. |
| Stray content | Untracked files, which git reports as `??` lines. The survey counts them apart from tracked edits (`tools/definitions/worktrees/classify.ts:58`). |
| Goal ledger | `.spectre/run.md`, the one untracked file that a landed tree may keep and still read `safe` (`tools/definitions/worktrees/classify.ts:50`). |
| Escort | The move that puts a caller standing in the target directory back in `main` before the removal (`tools/definitions/worktrees/classify.ts:365`). |
| Session return | The hook path that recovers a session whose directory vanished while it worked (`tools/definitions/worktrees/service.ts:747`). |

```mermaid Architecture
flowchart TD
  Row["row from git worktree list --porcelain"] --> Tracked{"tracked edits?"}
  Tracked -->|"yes"| HoldWip["hold-wip"]
  Tracked -->|"no"| Landed{"landed on origin/main?"}
  Landed -->|"ancestry or git cherry"| Stray{"stray content beyond .spectre/run.md?"}
  Stray -->|"yes"| Review["review"]
  Stray -->|"no"| Safe["safe"]
  Landed -->|"no"| Remote{"remote-tracking ref?"}
  Remote -->|"absent"| HoldUnpushed["hold-unpushed"]
  Remote -->|"present or unknown"| Review
```

The survey builds one row per linked worktree and skips the bare entry and `main` (`tools/definitions/worktrees/survey.ts:91`). A row with tracked edits becomes `hold-wip` before any other test runs. A clean row then asks whether the work landed on `origin/main`, by ancestry or by the `git cherry` verdict (`tools/definitions/worktrees/survey.ts:60`). Landed work becomes `safe`, unless stray content other than the goal ledger remains, which sends it to `review`. A row that did not land becomes `hold-unpushed` when git holds no remote-tracking ref for its branch. Every other row is `review`, which means a pushed branch whose landing git cannot prove. An unreadable read becomes `unknown`, which skips `hold-wip` and stays `review` (`tools/definitions/worktrees/classify.ts:77`). The four buckets answer one question: does deleting the directory lose work? `hold-wip` and `hold-unpushed` say yes, `safe` says no, and `review` says git cannot prove either answer.

## 3. How it integrates with OpenCode

All host citations in this page are `@opencode/plugin` `v2.6.7`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.worktree.create` | The directory, on a detached HEAD cut from `from` | `packages/plugin/src/effect/worktree.ts:6`, `packages/core/src/git.ts:1407` |
| `ctx.worktree.remove` | The deletion, without force, and its `forceRequired` refusal | `packages/plugin/src/effect/worktree.ts:9`, `packages/core/src/git.ts:1395` |
| `ctx.session.move` | Every move: into a new worktree, out of a removed one, and home on return | `packages/plugin/src/effect/session.ts:257`, `packages/core/src/session/move.ts:122` |
| `ctx.session.get` | The caller's stored directory and project id | `packages/plugin/src/effect/session.ts:246`, `packages/schema/src/session.ts:32` |
| `ctx.session.hook("prompt")` | The return line prepended to the next prompt | `packages/plugin/src/effect/session.ts:225`, `packages/core/src/plugin/hooks.ts:29` |
| `ctx.tool.hook("execute.before")` | The rejected first tool call of a stranded session | `packages/plugin/src/effect/tool.ts:26`, `packages/plugin/src/effect/tool.ts:58` |
| `ctx.rpc(Goal.Definition).get` | The live goal that holds a worktree | `packages/client/src/effect/rpc.ts:35`, `packages/schema/src/goal.ts:33` |
| `ctx.location.project` | The project root and id that every git read starts from | `packages/plugin/src/effect/plugin.ts:30`, `packages/schema/src/location.ts:19` |
| `Tool.durable` | `start`, `wait`, and `cancel` for all three actions, with the wait phase resumable | `packages/schema/src/tool.ts:212` |

`tools.update` builds the tool and adds it through `ctx.tool.transform` (`tools/index.ts:66`), then registers the session-return hooks at `tools/index.ts:94`. The host removes each hook registration when the plugin scope ends, through the finalizer at `packages/core/src/plugin/hooks.ts:89`. Spectre does not shadow a built-in tool and keeps no worktree store of its own. Git's worktree metadata is the index of directories, and the goal ledger in the repository is the only file the feature writes. The tool declares `permission: "worktree"` (`tools/definitions/worktrees/index.ts:29`), and the host resolves that name as a permission action (`packages/core/src/tool.ts:636`). The tool never re-implements the host's create or remove. It composes them, because the host's create detaches and its remove leaves a session row untouched (`packages/core/src/worktree.ts:270-307`).

## 4. Using it

### Open a worktree for a change

Run `/wt` with the name of the change:

```sh
/wt fix-login
```

The command loads `playbook-worktree-init` and calls the tool with one field (`commands/definitions/wt/prompt.md:1`):

```js
const w = await tools.spectre.worktrees({ action: "start", name: "fix-login" })
```

`opened` means the directory exists, git lists it, its HEAD equals the cut commit, it sits on the wanted branch or detached ref, and this session moved into it. Report `directory`, `branch` and `cut`, then keep building. Start also copies the session's effective `spectre.json` into the new worktree when the committed file differs and the target is clean. The call refuses when this session is not in the main worktree, because one worktree per session is the rule that keeps the move honest.

### Take over a branch that already exists

Pass `branch` for a branch that no worktree holds. The worktree is cut from that branch instead of from `base`, and `cut` reports the branch (`tools/definitions/worktrees/service.ts:318`):

```js
await tools.spectre.worktrees({ action: "start", name: "fix-login", branch: "login-timeout" })
```

A branch that a worktree already holds is a different case, and the call refuses with the directory that holds it.

### Survey before a cleanup

Call the tool with no action:

```js
const a = await tools.spectre.worktrees({})
```

Read `problems` before you read `counts`.
A missing `origin/main` makes every `merged` false, and a broken `gh` costs the `pr` column only (`tools/definitions/worktrees/survey.ts:172-190`).
Work from `safe`, re-read each row before you act, then remove one at a time (`skills/definitions/worktree-cleanup/SKILL.md:65`):

```js
await tools.spectre.worktrees({ action: "remove", directory: row.path })
```

`removed` carries the branch that was kept when git could read one, and the directory the caller moved to when it moved. The tool never deletes a branch.

### Recover a session whose directory vanished

Delete the worktree a session is running in, then send that session a prompt.
The prompt hook measures the loss and moves the session to the main worktree.
It prepends one paragraph that names the branch and whether its work reached main (`tools/definitions/worktrees/return/index.ts:34-53`).
If no worktree on `main` exists, the session stays put and the paragraph says so.
Until the session moves, every tool call fails with that paragraph as a `Tool.Error` (`tools/definitions/worktrees/return/index.ts:55-66`).
The hook ignores a session from another project (`tools/definitions/worktrees/service.ts:754`).

## 5. Contract

### `worktrees`

- **Kind:** tool, Code Mode, permission `worktree`
- **Signature:**

```ts
const Input = Schema.Union([List, Start, Remove])
const Output = Schema.Union([
  Schema.Struct({ worktrees: Schema.Array(Row), counts: Counts, problems: Schema.optional(Schema.String) }),
  Opened, Unverified, Rejected, Failed, Removed, AlreadyGone,
])
export const worktrees = (ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> => ({
  execute: Tool.durable<typeof Input.Type, typeof Output, Data>({ start, wait, cancel }),
})
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"list" \| "start" \| "remove"` | no | `"list"` | Which of the three calls to run (`tools/definitions/worktrees/contract.ts:78`) |
| `repo` | `string` | no | `ctx.location.directory` | Repository to survey. `list` only (`tools/definitions/worktrees/contract.ts:10`) |
| `name` | `string` | for `start` | none | Directory name, and the branch name unless `branch` overrides it. Lowercase kebab-case, at most 40 characters |
| `branch` | `string` | no | `name` | Branch to put the worktree on. An existing branch that no worktree holds is cut from directly |
| `base` | `string` | no | first of `origin/HEAD`, `origin/main`, `main`, `HEAD` | Ref to branch from (`tools/definitions/worktrees/classify.ts:19`) |
| `detached` | `boolean` | no | `false` | Open on a detached HEAD at `base`, with no branch |
| `dependsOn` | `string \| number` | no | none | Branch name or pull request number this work depends on. An unmerged dependency refuses a cut that does not stack on its branch. A pull request dependency adds stack position and queued context to the refusal when the host reports it |
| `allowUnmergedReason` | `string` | no | none | Why the work is independent of an unmerged dependency. Required to start without stacking on it or merging it first |
| `directory` | `string` | for `remove` | none | Absolute path, exactly as a listing reported it |

- **Returns / effects:**

| Status | Fields | Effect |
| --- | --- | --- |
| `opened` | `directory`, `branch` (`(detached)` in detached mode), `cut`, `head` | The worktree exists and the session moved into it |
| `unverified` | `directory`, `problems` | The directory exists, a read disagreed, and the session did not move |
| `rejected` | `problems` | Nothing was created or removed |
| `failed` | `problems`, optional `directory`, optional `moved` | The host call errored. The directory may exist |
| `removed` | `directory`, optional `branch`, optional `moved` | The directory is gone. `branch` names the branch that was kept |
| `already-gone` | `directory`, optional `problems` | The path was absent before the call. `problems` names a stale git row |
| list | `worktrees`, `counts`, optional `problems` | One row per linked worktree, plus the four bucket counts |

The `list` row (`tools/definitions/worktrees/contract.ts:136`):

| Field | Type | Meaning |
| --- | --- | --- |
| `path` | `string` | The absolute directory |
| `branch` | `string` | The branch name, or empty for a detached worktree |
| `head` | `string` | The commit at HEAD |
| `ageDays` | `number` | Days since the last commit, or `-1` when git could not read it |
| `merged` | `boolean \| "unknown"` | `true` when HEAD is an ancestor of `origin/main`, `false` otherwise, and `unknown` when git could not answer |
| `dirty` | `string` | `clean`, `wip:<n>`, `scratch:<n>`, or `unknown` (`tools/definitions/worktrees/classify.ts:98`) |
| `remote` | `string` | `pushed`, `ahead:<n>`, `no-remote`, `unknown`, or `detached` (`tools/definitions/worktrees/survey.ts:30`) |
| `pr` | `string` | `#<number>/<state>` for a matching pull request, or `-` |
| `bucket` | `"hold-wip" \| "hold-unpushed" \| "safe" \| "review"` | The deletion verdict |

- **Errors:** `start` rejects on an invalid name or branch (`tools/definitions/worktrees/classify.ts:21`), a call with no session, a session outside `main`, a taken name or branch, an unresolvable base, and a cut that does not stack on a declared unmerged `dependsOn` dependency (`tools/definitions/worktrees/classify.ts:245`). `remove` rejects the main worktree (`tools/definitions/worktrees/service.ts:645`), a live or paused goal in the target (`tools/definitions/worktrees/service.ts:540`), a caller that cannot move out, and a host removal that needs `force` (`tools/definitions/worktrees/service.ts:514`).

### `/wt`

- **Kind:** command
- **Signature:** `(ctx: Pick<Plugin.Context, "session">) => CommandDefinition`, through `promptCommand` (`commands/definition.ts:23`)
- **Parameters / properties:** the typed text after `/wt` arrives as prompt text, behind the marker `The user added: `. A `CommandInvocation` carries a prompt and a delivery, and no argument (`packages/plugin/src/effect/command.ts:8`)
- **Returns / effects:** submits one prompt that loads `playbook-worktree-init` and names the token as `name` (`test/commands/wt.test.ts:89-105`)
- **Errors:** none. A bare `/wt` adds no marker, and the prompt asks for a name instead of inventing one

### `playbook-worktree-init`

- **Kind:** skill
- **Signature:** none. A markdown body (`skills/definitions/playbook-worktree-init/SKILL.md:1`)
- **Parameters / properties:** three phases: pick the name, open it, read the result
- **Returns / effects:** the model calls `tools.spectre.worktrees({ action: "start", name })` and reports the status
- **Errors:** the skill maps each `problems` sentence to the action that answers it (`skills/definitions/playbook-worktree-init/SKILL.md:45-51`)

### `worktree-cleanup`

- **Kind:** skill
- **Signature:** none. A markdown body (`skills/definitions/worktree-cleanup/SKILL.md:1`)
- **Parameters / properties:** four phases: read the warnings, take the holds off the table, reclaim the safe ones, report what you did not do
- **Returns / effects:** ordered `remove` calls, a `git worktree prune` only for a stale row, and a `git branch -d` only for a merged branch
- **Errors:** the skill forbids `rm -rf` and `git branch -D`, because both discard the evidence a wrong removal needs

### Session return

- **Kind:** hook attach, `session.prompt` and `tool.execute.before`
- **Signature:** `(ctx: Plugin.Context) => Effect.Effect<void, never, Scope.Scope>` (`tools/definitions/worktrees/return/index.ts:31`)
- **Parameters / properties:** the prompt event carries `sessionID` and a mutable `prompt` (`packages/plugin/src/effect/session.ts:15-21`). The tool event carries `sessionID` and the call identity (`packages/plugin/src/effect/tool.ts:25-35`)
- **Returns / effects:** a moved session, plus a prepended prompt line, or a rejecting `Tool.Error`
- **Errors:** `Tool.Error` on `execute.before` while the session is stranded. A measurement defect is logged, never raised (`tools/definitions/worktrees/return/index.ts:73`)

The full hook reference is in [Lifecycle hooks](./lifecycle-hooks.md).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  actor User
  participant S as Session
  participant T as tools.spectre.worktrees
  participant G as git
  participant W as ctx.worktree
  participant M as ctx.session.move
  User->>S: /wt fix-login
  S->>T: start(name, branch, base)
  T->>G: worktree list --porcelain
  alt a worktree at the name is on the branch or detached
    T-->>S: the same worktree data, no create
  else nothing there
    T->>G: rev-parse base, branch state
    T->>W: create(from, directory, name, branch=cut)
    W->>G: worktree add --detach
    T-->>S: worktree data for wait
  end
  Note over T,G: a suspend during start resumes start, which claims its own worktree
  T->>G: switch -c branch cut, or switch branch
  T->>G: rev-parse HEAD, branch, list
  alt reads agree
    T->>M: move(sessionID, directory)
    M-->>T: children moved too
    T-->>S: opened
  else a read disagrees
    T-->>S: unverified
  end
```

Every action is a `Tool.durable` call. The host runs `start` and then `wait`. A Code Mode suspend runs the unfinished phase again (`packages/schema/src/tool.ts:212`). `start` resolves the repository, validates, and either finds a worktree it already made or asks the host to create one. It returns JSON data, never the finished output: `directory`, `branch`, `cut`, `detached`, `sessionID`, and the commit `expected` at HEAD. A refusal or a host-create failure comes back as `{ kind: "answer", output }`, so `wait` reports it without doing anything else. `wait` runs `prepareWorktree`, `verifyWorktree`, and `ctx.session.move` at `tools/definitions/worktrees/service.ts:434`, then returns `opened` or `unverified`.

`start` is resumable rather than idempotent. A suspend during `start` leaves the host-created directory behind. The re-run `start` finds the worktree at `<root>/<name>` on the wanted branch or detached. It returns the same data instead of creating `<name>-2` or refusing its own worktree (`tools/definitions/worktrees/service.ts:216`). A worktree at that path on another branch still falls to the taken-name refusal. `wait` is safe to run again. It checks the current branch first and skips the switch when the worktree is already there. It then verifies the commit before it moves the session. `remove` runs the host removal in `start` and returns `{ kind: "remove", result }`. `wait` returns that stored result, and a second remove returns `already-gone` without a host call. `list` returns `{ kind: "list", repo }` from `start` and runs the audit in `wait`. `cancel` is a no-op for all three, because every action is local and the wait phase re-runs from its data.

Durable state lives in git and in the repository. Git holds the worktree rows and the branches. The goal ledger is the one file the feature reads and restores. The tool keeps no store of its own, so a restart loses only the in-process job, and `wait` rebuilds from the data. The host's move also moves the session's children, which is why a subagent inherits the worktree (`packages/core/src/session/move.ts:171-188`).

## 7. Failure modes

| Failure | Surfaces as | Recovery |
| --- | --- | --- |
| `ctx.worktree.create` errors | `failed`, with `directory` when a directory landed | Read `problems` and `directory` before any retry (`tools/definitions/worktrees/service.ts:360`) |
| A read-back disagrees with the create | `unverified`, directory intact, session not moved | Inspect the directory, remove it, call again (`tools/definitions/worktrees/service.ts:454`) |
| The session move fails after verification | `unverified`, worktree ready, session still home | Work in the directory explicitly, or move the session by hand (`tools/definitions/worktrees/service.ts:476`) |
| The host removal needs `force` | `failed` with the host message, tree still there | Treat the refusal as the guard. Never force (`tools/definitions/worktrees/service.ts:622`) |
| The removal fails after the escort | `failed` with `moved` set, caller in `main` | The tree remains. Read `moved` before the next command (`tools/definitions/worktrees/service.ts:618`) |
| The caller's goal is active or paused in the target | `rejected`, nothing removed | Run `/goal clear`, or `/goal resume` first (`tools/definitions/worktrees/service.ts:540`) |
| The goal, session, or directory read fails | `rejected`, nothing removed | A failed read is not proof of absence. Run `/goal` and retry (`tools/definitions/worktrees/service.ts:528`) |
| `origin/main` is not fetched | A list `problems` line, and `merged` false everywhere | Run `git fetch origin main` and survey again (`tools/definitions/worktrees/survey.ts:172`) |
| `gh` is absent, unauthenticated, or has no remote | A list `problems` line, `pr` reads `-` | Buckets stay correct, because git decides them (`tools/definitions/worktrees/survey.ts:185-190`) |
| A worktree directory vanished while git still lists it | A list `problems` line, and the row is dropped | Run `git worktree prune` (`tools/definitions/worktrees/survey.ts:101`) |
| No worktree on `main` exists | `start` rejects. `remove` rejects when the caller stands in the target. Session return holds | Get one checkout onto `main` first (`tools/definitions/worktrees/classify.ts:241`, `tools/definitions/worktrees/classify.ts:369`) |

## 8. Evidence

All probes ran on 2026-12-08 from this checkout.

```sh
bun test test/worktrees
# 94 pass, 0 fail, 215 expect() calls, 6 files
```

```sh
bun test test/worktrees test/commands/wt.test.ts test/hooks/session-return.test.ts test/skills/worktree-rule.test.ts
# 124 pass, 0 fail, 259 expect() calls, 9 files
```

The live survey, through the same `audit` the tool calls:

```sh
bun -e 'import { audit, count } from "./tools/definitions/worktrees/survey.ts"
const r = await audit(process.cwd())
console.log(JSON.stringify({ counts: count(r.worktrees), paths: r.worktrees.map((x) => `${x.path.split("/").pop()}:${x.bucket}`), problems: r.problems }))'
# {"counts":{"hold-wip":2,"hold-unpushed":0,"safe":0,"review":1},"paths":["delegation-tree:hold-wip","feature-docs:hold-wip","routing-cost-ceiling:review"],"problems":[]}
```

The bare-backed layout that the tool must handle. Git lists the bare repository first, and `main` is a linked worktree:

```sh
git worktree list --porcelain | sed -n '1,10p'
# worktree /Users/yriveiro/Development/github/spectre
# bare
#
# worktree /Users/yriveiro/Development/github/spectre-worktrees/delegation-tree
# HEAD 2cd603699d7d9c4f3a815111dead71bb1ef46016
# branch refs/heads/delegation-tree
```

The bucket decision, as a pure function over six evidences:

```sh
bun -e 'import { bucket } from "./tools/definitions/worktrees/classify.ts"
const c = [["wip",{kind:"wip",count:2},true,"landed",true],["clean",{kind:"clean"},false,"unlanded",false],["clean",{kind:"clean"},true,"landed",true],["scratch+ledger",{kind:"scratch",count:1,ledgerOnly:true},true,"landed",true],["scratch",{kind:"scratch",count:1},true,"landed",true],["clean",{kind:"clean"},false,"unlanded",true]]
for (const [n,d,m,p,s] of c) console.log(n, "=>", bucket({dirty:d,merged:m,patches:p,pushed:s}))'
# wip => hold-wip
# clean => hold-unpushed
# clean => safe
# scratch+ledger => safe
# scratch => review
# clean => review
```

An unreadable dirty state stays `review` even when the branch merged and landed:

```sh
bun -e 'import { bucket } from "./tools/definitions/worktrees/classify.ts"; console.log(bucket({ dirty: { kind: "unknown" }, merged: true, patches: "landed", pushed: true }))'
# review
```

The worktree root, computed from the repository path:

```sh
bun -e 'import { rootFor } from "./tools/definitions/worktrees/read.ts"; console.log(rootFor("/Users/yriveiro/Development/github/spectre"))'
# /Users/yriveiro/Development/github/spectre-worktrees
```

Both Mermaid fences render through `pele`, and every `path:line` above resolves, as `bun run docs.check` reports.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| `ctx.worktree.create` always detaches, so `start` runs one raw `git switch` as a second step. The host input names a `branch`, but the git strategy passes it as the detach ref. | `packages/schema/src/worktree.ts:14` names `branch`, `packages/core/src/worktree/git.ts:19` passes it as `ref`, and `packages/core/src/git.ts:1407` runs `worktree add --detach`. The plugin supplements the host contract with `git switch`, which puts the branch on the new worktree (`tools/definitions/worktrees/read.ts:207`). | #227 |
| `ctx.worktree.list` returns `directory` and `type` only, so the survey cannot read branch and HEAD from the host. | `packages/schema/src/worktree.ts:35` and `packages/schema/src/worktree.ts:52` define the payload, and `packages/plugin/src/effect/worktree.ts:10` returns it. The plugin supplements the host contract with `git worktree list --porcelain` (`tools/definitions/worktrees/read.ts:88`). | #227 |

The registration, scope, permission, schema, suspend, and docs checks pass. The tool reaches the host only through `ctx.tool.transform`, declares its permission, and keeps every hook in the plugin scope. Its input and output are JSON-safe Effect schemas. It is a writer, so it declares `Tool.durable` instead of `codemode.idempotent`, and every action carries `start`, `wait`, and `cancel` at `tools/definitions/worktrees/index.ts:30`. Refusals arrive as `{ kind: "answer", output }` from `start` and are returned by `wait`, so a caller still reads `status` rather than catching.

## 10. References

- **Entry points:** `tools/definitions/worktrees/index.ts:16`, `commands/definitions/wt/index.ts:16`, `skills/definitions/playbook-worktree-init/SKILL.md:1`, `skills/definitions/worktree-cleanup/SKILL.md:1`
- **Internals:** `tools/definitions/worktrees/service.ts:216`, `tools/definitions/worktrees/service.ts:434`, `tools/definitions/worktrees/service.ts:444`, `tools/definitions/worktrees/service.ts:566`, `tools/definitions/worktrees/classify.ts:127`, `tools/definitions/worktrees/classify.ts:231`, `tools/definitions/worktrees/classify.ts:365`, `tools/definitions/worktrees/read.ts:18`, `tools/definitions/worktrees/survey.ts:91`, `tools/definitions/worktrees/return/index.ts:31`, `tools/definitions/worktrees/return/home.ts:36`, `tools/definitions/worktrees/service.ts:747`
- **Tests:** `test/worktrees/audit.test.ts`, `test/worktrees/classify.test.ts`, `test/worktrees/lifecycle.test.ts`, `test/worktrees/refusal.test.ts`, `test/worktrees/remove.test.ts`, `test/worktrees/start.test.ts`, `test/durable/phases.test.ts`, `test/commands/wt.test.ts`, `test/hooks/session-return.test.ts`, `test/skills/worktree-rule.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/worktree.ts:6`, `packages/plugin/src/effect/session.ts:257`, `packages/plugin/src/effect/tool.ts:25`, `packages/core/src/session/move.ts:122`, `packages/core/src/worktree.ts:209`, `packages/core/src/git.ts:1407`, `packages/schema/src/worktree.ts:11`
- **Related:** [Architecture](../ARCHITECTURE.md), [Lifecycle hooks](./lifecycle-hooks.md), [Goal](./goal.md), [Commands](./commands.md), [Skills system](./skills-system.md), [Documentation contract](../TEMPLATE.md)
