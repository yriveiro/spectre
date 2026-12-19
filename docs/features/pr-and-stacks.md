---
feature: pr-and-stacks
title: Pull request composition and stack merge order
description: Compose, lint, commit, push, and open a pull request, and rank a stack's merge order.
status: built
owner: tools/definitions/pr/index.ts, tools/definitions/pr/read.ts, tools/definitions/pr/render.ts, tools/definitions/pr/lint.ts, tools/definitions/pr/fields.ts, tools/definitions/pr/api.ts, tools/definitions/pr/stack.ts, tools/definitions/pr/land.ts, tools/definitions/pr/close.ts, tools/definitions/stack/index.ts, tools/definitions/stack/classify.ts, tools/definitions/stack/read.ts, tools/definitions/stack/topology.ts, tools/definitions/gh-stack/index.ts, commands/definitions/pr/index.ts, skills/definitions/playbook-opening-a-pr/SKILL.md
opencode: 2.6.3
verified: 2026-12-19
issues: 259
---

# Pull request composition and stack merge order

> Two tools and one command that turn finished work into a pull request a reviewer can land, and rank a stack of pull requests by what blocks the merge.

**What you get**

- A title and body composed from typed conventional-commit fields, checked in memory before any network call.
- An optional atomic commit, a push, and a convergent create or update of the GitHub pull request.
- A verdict for a stack of pull requests, with the highest-priority blocker named and the landable order returned.

## At a glance

| | |
| --- | --- |
| Status | built. Both tools, the `/pr` command and the playbook ship. A live `gh pr create` and a live stack read were not run for this page. |
| OpenCode surface | `ctx.tool.transform` for registration, `ctx.location.directory` and `ctx.session.get` for the working directory. Neither tool uses `ctx.app`, `ctx.storage`, `ctx.event`, `ctx.shell` or `ctx.vcs`. |
| Entry points | `tools.spectre.pr`, `tools.spectre.stack`, `/pr`, `playbook-opening-a-pr` |
| Configuration | none. Each tool names a host permission action: `pr` for the writer and `read` for the reader. |
| Tests | `test/pr/compose.test.ts`, `test/pr/read.test.ts`, `test/pr/stack.test.ts`, `test/pr/land.test.ts`, `test/pr/close.test.ts`, `test/durable/phases.test.ts`, `test/stack/classify.test.ts`, `test/stack/read.test.ts`, `test/stack/topology.test.ts`, `test/gh-stack/gh-stack.test.ts`, `test/commands/pr.test.ts` |

## 1. Problem

A reviewer reads a pull request in one place. The title, the body and the check result answer what changed and how to undo it. A model writes those under time pressure, so the body drifts into a commit log, the summary restates the diff, and the evidence disappears. The commit, the push and the create also fail differently, and a blind retry either duplicates a pull request or reports success twice. A stack adds a second question that GitHub never answers in one view. Mergeability, review threads and check state live per pull request, while the user needs to know which pull request to fix first. Finishing a stack by hand means reading several pages and holding the order in your head.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Field | one typed value the caller supplies, such as `type`, `scope`, `subject` or `validation` |
| Draft | the title and body `compose` renders from fields, before any process runs |
| Lint | the structural and prose gate over the draft and the fields, which returns findings instead of writing |
| Facts | the branch, base, upstream and ahead count that `read` collects from git and gh |
| Publish | the commit, push and create-or-update sequence behind `action: "open"` |
| Snapshot | one pull request as `stack` reads it: mergeability, merge state, draft flag, review decision, CI state and unresolved thread count |
| Tier | one blocker class, ranked above the next: conflicts, threads, failing checks, then gate |
| Ready | an open snapshot with no blocker and no pending answer |

```mermaid Architecture
flowchart TD
  subgraph pr ["tools.spectre.pr"]
    fields["Fields"] -->|"compose"| draft["Draft: title and body"]
    draft -->|"lint"| gate{"findings?"}
    gate -->|"refuse(lint-failed)"| stopped["nothing runs"]
    gate -->|"action compose"| composed["status composed"]
    gate -->|"action open"| maybe{"commit given?"}
    maybe -->|"commitChanges"| facts["read facts"]
    maybe -->|"skip"| facts
    facts -->|"refuse(no gh, detached HEAD, bad base)"| failed["status failed"]
    facts -->|"push(needsPush)"| remote["git push"]
    remote -->|"refuse(SSH auth)"| failed
    remote -->|"openPullRequest"| found{"open PR?"}
    found -->|"create"| created["status created"]
    found -->|"edit"| updated["status updated"]
  end
  subgraph stack ["tools.spectre.stack"]
    ask["prs or open listing"] -->|"listingFor"| numbers["numbers, lowest first"]
    numbers -->|"readPr"| snap["Snapshot per PR"]
    snap -->|"decideStack"| tier{"tier scan"}
    tier -->|"merge-conflicts"| blocked["stack blocker"]
    tier -->|"review-threads"| blocked
    tier -->|"failing-checks"| blocked
    tier -->|"merge-gate"| blocked
    tier -->|"no blocker, one pending"| waiting["stack waiting"]
    tier -->|"no blocker, none pending"| clear["stack clear"]
  end
  subgraph processes ["child processes"]
    git["git"]
    gh["gh"]
  end
  facts -->|"spawn(git)"| git
  remote -->|"spawn(git)"| git
  remote -->|"retry(gh credential)"| gh
  numbers -->|"spawn(gh)"| gh
  found -->|"spawn(gh)"| gh
```

`tools.spectre.pr` composes the draft, then lints the fields and the draft before it reads any process. A finding writes `status: "lint-failed"` and stops, so a `compose` call returns bytes and an `open` call returns a refusal from the same gate. With a clean draft and `action: "open"`, the optional `commit` step stages only the named files and commits. The tool then reads facts, pushes when the upstream lacks a commit, lists the open pull request for the branch, and creates or edits it. A refusal after the gate reaches `status: "failed"` and reports the steps that ran. `tools.spectre.stack` lists numbers, reads one snapshot per number, and ranks the sequence. The tier scan checks conflicts across every row before threads, and threads before failing checks, and failing checks before gates. A row with no blocker joins `ready`, while one pending answer turns the whole stack `waiting`. Both tools cross the process boundary through `git` and `gh`, and share no workflow code.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | `pr` and `stack` added as typed `Tool.Info` values, plus the `spectre` namespace | `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/tool.ts:12`, `packages/plugin/src/effect/registration.ts:27` |
| `ctx.location.directory` | the directory bound to `stack` at registration, and the fallback for `pr` | `packages/plugin/src/effect/plugin.ts:30` |
| `ctx.session.get` | the calling session's active worktree directory for `pr` | `packages/plugin/src/effect/plugin.ts:60`, `packages/client/src/effect/api/api.ts:176` |
| session location shape | `Session.Info.location.directory`, read as the working directory | `packages/schema/src/session.ts:57` |
| `Tool.Options.permission` | the action names `pr` and `read` that the host checks | `packages/schema/src/tool.ts:79`, `packages/core/src/tool.ts:637` |
| `Tool.Options.codemode` | `true` for `pr`, and `{ idempotent: true }` for `stack` | `packages/schema/src/tool.ts:80` |
| `Tool.durable` | `pr` declares `start`, `wait`, and `cancel`, and its job data survives a Code Mode suspend | `packages/schema/src/tool.ts:212` |
| `Tool.Error` | the refusal `stack` raises when `gh` cannot list the pull requests, and the refusal a denied `pr` permission raises | `packages/schema/src/tool.ts:116` |

Spectre supplies values only, and each one is typed against the host `Tool.Info`, so a misspelled field fails typecheck. Registration runs once per plugin scope at `tools/index.ts:66`. `stack` binds `ctx.location.directory` at registration at `tools/index.ts:50`, while `pr` resolves the directory per call at `tools/definitions/pr/service.ts:141`. The `pr` tool prefers an explicit `cwd`, then `ctx.session.get` for the calling session, then the plugin location.

The host reads `options.codemode` to decide whether a call runs inside Code Mode, and it reads `options.permission` to filter the tool by policy. The Code Mode decision reads that option at `packages/core/src/tool.ts:638`. `pr` sets `codemode: true` and `Tool.durable`, because it mutates a remote and can outlive a Code Mode step. `stack` sets `codemode.idempotent`, because it only reads. Neither tool calls `ctx.vcs`. The VCS domain exposes branch, base, status and diff queries at the pin, and the pr tool runs its own `git` reads instead. Section 9 records that difference as a gap.

## 4. Using it

### Open a pull request

Call the tool once with the fields, and pass `commit` when uncommitted branch files belong in the pull request:

```js
const pr = await tools.spectre.pr({
  type: "fix",
  scope: "pr",
  subject: "name the push the remote refused",
  summary: "A refused push returned a generic failure, so the caller could not tell a credential problem from a conflict.",
  fix: "read.ts returns the first push failure after the credential retry, so the caller can tell a credential problem from a conflict.",
  scopeItems: ["tools/definitions/pr/read.ts"],
  validation: [
    { check: "bun test test/pr", result: "34 pass, 0 fail" },
    { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
    { check: "ripwire . --test-gate=tools/definitions/pr --json", result: "tests=34 reached=120" },
  ],
  risk: "Changes the push error text only. Reverting read.ts restores the prior message.",
  closes: [255],
  commit: {
    files: ["tools/definitions/pr/read.ts"],
    description: "Name the refused push and the credential retry in one message.",
    changes: ["return the first push failure after the credential retry"],
  },
});
// { status: "created", number: 412, url: "https://github.com/...", pushed: true, changed: true }
```

The first call on a branch commits, pushes and creates. A second call with the same fields finds the open pull request and sees the same title and body. It returns `status: "updated"` with `changed: false` and `pushed: false`. That convergence is what makes a retry safe. On a GitLab remote, or when you want only the text, pass `action: "compose"`. The tool then returns `{ status: "composed", title, body }` with no `git` or `gh` call.

### Read a stack

Pass the pull request numbers you care about, lowest first, or omit `prs` to read every open pull request in the repository:

```js
const order = await tools.spectre.stack({ prs: [401, 402, 403] });
// {
//   stack: "blocker",
//   blocker: { kind: "merge-conflicts", pr: 403, detail: "DIRTY" },
//   ready: [401, 402],
//   rows: [ ... ],
// }
```

`stack` answers for the sequence and `ready` answers per row, so a blocked stack can still list the pull requests below the blocker. Pass `allowDraft: true` only when a draft is landable by policy. A draft whose own CI still runs is `waiting` in either mode, because that answer resolves on its own.

### Reach it through `/pr`

`/pr` is the packaged path. The command hands the model the playbook, an optional `<pr-preflight>` block, and any typed text. The model then calls `tools.spectre.pr` itself. The command never calls the tool, because a plugin context has no tool call surface at the pin. `ToolDomain` exposes `transform`, `reload`, `list` and `hook`, and no execute method, at `packages/plugin/src/effect/tool.ts:63`.

## 5. Contract

### `tools.spectre.pr`

- **Kind:** tool, namespace `spectre`, `codemode: true`, permission `pr`
- **Signature:** `pr(ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output>` at `tools/definitions/pr/index.ts:11`, with `execute: Tool.durable({ start, wait, cancel })`. `start` asserts permission, resolves the working directory, and returns `{ job, input }`; `wait` returns an `Effect` of `{ output: Lint | Composed | Verdict | Failed }`; `cancel` drops the job.
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"open" \| "compose" \| "close" \| "stack" \| "land" \| "land-status"` | no | `"open"` | `compose` validates in memory and calls neither `git` nor `gh`. `close` supersedes one open pull request through the gated path in `tools/definitions/pr/close.ts`. `stack` links a native stack, `land` submits one async merge or arms stack auto-merge, and `land-status` reads one merge UUID |
| `cwd` | `string` | no | session directory | repository directory to run in |
| `reviewers` | `string[]` | no | none | subagent reviewer session IDs. Omit only when no review ran. The gate also detects running direct subagent sessions when this field is omitted |
| `commit` | `{ files: string[], description: string, changes: string[] }` | no | none | stages exactly `files`, then commits the composed message |
| `type` | one of eleven conventional types | yes | none | the commit type, never a new one |
| `scope` | `string` | yes | none | lowercase noun naming the changed area |
| `subject` | `string` | yes | none | one imperative clause, no trailing period |
| `summary` | `string` | yes | none | the issue this pull request resolves, under the `## Summary` heading |
| `fix` | `string` | yes | none | how the change solves the issue named in `summary`, under the `## How it fixes it` heading |
| `scopeItems` | `string[]` | yes | none | the bullets under `## How it fixes it`, after the `fix` prose, at least one |
| `validation` | `{ check: string, result: string }[]` | yes | none | the `## Validation` bullets, at least one |
| `risk` | `string` | yes | none | what it touches and how to revert it |
| `tradeoffs` | `string` | no | none | the alternative a reviewer would ask about |
| `breaking` | `string` | no | none | adds `!` to the title and a `## Breaking Changes` section |
| `closes` | `number[]` | no | none | up to ten issue numbers in this repository that the pull request closes on merge into the default branch, rendered as `Fixes #<n>` at the start of the `## Summary` body |
| `base` | `string` | no | repository default | parent branch for a stack |
| `number` | `number` | for `close` | none | pull request number to close |
| `supersedeReason` | `string` | for `close` | none | why the pull request is superseded instead of merged. Posted as the closing comment |
| `acknowledgedCommits` | `string[]` | for `close` | none | every head commit the close abandons, by full or short SHA. The close refuses while any head commit lacks an acknowledgement |
| `prs` | `number[]` | for `stack`, optional for `land` | none | open pull request numbers in stack order, bottom first. `stack` needs two to one hundred distinct numbers, and `land` uses the list as its merge scope |
| `stackNumber` | `number` | no | none | existing stack to append to for `stack`, or the stack to land for `land`, exclusive with `prs` on `land` |
| `top` | `number` | no | last number in `prs` | the pull request the merge targets. `land` refuses a `top` outside the scope |
| `sha` | `string` | for `land` | none | full head SHA the caller verified. `land` refuses a moved head as `stale-head` |
| `method` | `"merge" \| "squash" \| "rebase"` | no | host default | merge method. A queue submission ignores it |
| `into` | `"default" \| "direct" \| "queue"` | no | `"default"` | resolved to direct or queue before preflight. `"direct"` refuses when the base requires a merge queue |
| `when` | `"now" \| "ready"` | no | `"now"` | `now` submits `merge-async`. `ready` arms GraphQL auto-merge with `includeStack: true` |
| `pr` | `number` | for `land-status` | none | pull request the merge UUID belongs to |
| `uuid` | `string` | for `land-status` | none | merge-async request UUID to read once |

- **Returns / effects:** one of the output shapes at `tools/definitions/pr/fields.ts:325`. `composed` carries `title` and `body`. `created` and `updated` carry `number`, `url`, `branch`, `base`, `title`, `body`, `pushed` and `changed`. `closed` carries `number`, `url`, `headRefName` and `title`, plus an optional `problems` warning when the closed pull request belonged to a native stack. `stacked` carries `prs` and `changed`, while `stack-failed` carries `prs` and `problems`. `landed` carries `prs` and `mergeCommit`. `armed` carries `prs`, an optional `method`, and `stackScoped`. `queued` carries `prs` and `queue`. `pending` carries `prs` and `uuid`. `land-failed` carries `prs`, `problems`, and an optional `uuid`. `land-expired` carries `prs` and `problems`. `lint-failed` carries `problems`, `title` and `body`. `failed` carries `problems`, `pushed`, `draft`, an optional `directory`, and `committed` when a commit step ran.
- **Errors:** a lint finding returns `status: "lint-failed"` and touches nothing. A git or gh failure returns `status: "failed"` with the tool's own message. Neither path throws, so a caller reads `status` rather than catching.

The body renders `## Summary` first. It renders `## How it fixes it` next, with the `fix` prose and then the `scopeItems` bullets. `## Tradeoffs` follows when `tradeoffs` is present. The body then renders `## Validation` and `## Risk and Rollback`. `## Breaking Changes` comes last when `breaking` is present.

`closes` renders `Fixes #<n>` as the first line under `## Summary`, followed by `. ` before the summary text. GitHub closes the named issues only when the pull request targets the default branch. GitLab honors the same closing pattern in the MR description. A stacked pull request whose `base` is not the default branch renders the keyword, but GitHub ignores it. Put `closes` on the pull request that targets the default branch.

### `tools.spectre.stack`

- **Kind:** tool, namespace `spectre`, `codemode.idempotent`, permission `read`
- **Signature:** `stack(directory: string): Tool.Info<typeof Input, typeof Output>` at `tools/definitions/stack/index.ts:11`, with `execute(input: { prs?: number[], allowDraft?: boolean })` returning an `Effect` of `{ output }`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `prs` | `number[]` | no | every open PR | numbers in the order to evaluate, lowest first |
| `stackNumber` | `number` | no | none | native stack number to read bottom to top, exclusive with `prs` |
| `allowDraft` | `boolean` | no | `false` | treat a draft as landable |

- **Returns / effects:** `stack` is `blocker`, `waiting` or `clear`. `blocker` names one `{ kind, pr, detail }` where `kind` is `merge-conflicts`, `review-threads`, `failing-checks`, `merge-gate` or `unreadable`. `ready` lists the numbers that pass on their own. `rows` carries one entry per pull request, with `decision` and an optional `blocker`, `stack`, `queue`, and `autoMerge`. `problems` reports rows that `gh` could not fully read. `topology`, `landing`, and `capabilities` add native stack order, the ready frontier and ceiling, and host field availability.
- **Errors:** when `gh` cannot list the pull requests, the call fails with `Tool.Error` and the message `gh could not list the open pull requests, so this stack decides nothing`. An empty listing returns `clear` with empty `ready` and `rows`. Passing both `prs` and `stackNumber` fails before any process runs.

A merge-queue entry in `QUEUED`, `AWAITING_CHECKS`, `MERGEABLE`, or `LOCKED` maps to `waiting`. An `UNMERGEABLE` entry maps to the existing `merge-gate` blocker with detail `merge-queue-unmergeable`. An inconsistent queue read maps to `unknown` and waits. A host without the queue fields leaves legacy decisions intact and sets `capabilities.queue` false.

### `tools.spectre.pr` stack and land actions

`action: "stack"` links or extends a native GitHub stack through the REST Stacks API. It validates two to one hundred distinct open pull requests in bottom-to-top order, refuses a broken base chain, creates or appends through fixed REST paths, and returns `stacked` with `changed: false` on an idempotent repeat.

`action: "land"` submits one `merge-async` request with a required caller-verified `sha` when `when` is `now`, the default. It resolves `into: "default"` to direct or queue before preflight, refuses a moved head with `stale-head`, adopts an existing UUID on 409, and returns `pending` plus the UUID without polling. When `when` is `ready`, it calls GraphQL `enablePullRequestAutoMerge` with `includeStack: true` for a native stack and returns `armed`; `gh pr merge --auto` does not arm stacks. `action: "land-status"` reads the merge-async UUID once and returns `landed`, `queued`, `pending`, `land-failed`, or `land-expired` on a 404. Stack auto-merge belongs to the GraphQL mutation, while `merge-async` performs an immediate merge or queue action. A native stack never uses the legacy synchronous merge endpoint.

### `tools.spectre.ghStack`

`tools.spectre.ghStack` wraps the optional `github/gh-stack` extension in typed actions. `inspect` runs `gh stack view --json` and validates the observed shape. `init`, `add`, `checkout`, `navigate`, `sync`, `rebase`, and `push` build fixed argv arrays with no shell string and no raw arguments. Mutating actions check a clean working tree, map extension exit codes to typed outcomes, assert the `worktree` permission, and assert `pr` for push actions. A missing extension or exit 9 returns `unavailable`, and no playbook shells `gh stack`.

### `/pr`

- **Kind:** command at `commands/definitions/pr/index.ts:5`
- **Signature:** `promptCommand(ctx, import.meta.dir, { name: "pr", description: "open a pull request for this branch", skills: [Skill.ID.make("playbook-opening-a-pr")], context: collectPreflight })`, with `ctx: CommandContext`
- **Parameters / properties:** typed text is optional and lands behind the marker line. `collectPreflight` reads the directory, branch, base, forge, signing flag, `ripwire` presence, status, commits ahead and two diff stats. Branch, base, status, worktree inventory and both diffs come from `ctx.vcs` and `ctx.worktree`; forge, signing and the commit log come from git.
- **Returns / effects:** one prompt that carries the playbook, the `<pr-preflight>` block when the host answers, and the typed text.
- **Errors:** the preflight returns `undefined` when the host branch read fails, and the prompt still arrives without the block. Each host read and each remaining git call has a 2.5 s cap at `commands/definitions/pr/preflight.ts:1`.

### `playbook-opening-a-pr`

- **Kind:** skill, attached by `/pr` and loadable by id
- **Signature:** a procedure with phases A to H at `skills/definitions/playbook-opening-a-pr/SKILL.md:24`
- **Parameters / properties:** Phase B prefers `commit` over a manual commit, Phase E fixes the field set and the lint rules, Phase F passes `base: "<parent-branch>"` for a stack, and Phase G reads the verdict.
- **Returns / effects:** no code runs from the skill. It instructs the model to call `tools.spectre.pr` once and to stop at the verdict.
- **Errors:** none of its own. Every refusal arrives from the tool, and the playbook names the recovery for each field.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Caller
  participant Tool as tools.spectre.pr
  participant Job as tools/jobs.ts
  participant Run as run(cwd, input)
  participant Remote as git and gh
  Caller->>Tool: pr({ action, ...fields })
  Tool->>Tool: assertPermission unless compose, then resolve cwd
  Tool->>Job: startJob({ cwd, input })
  Job->>Run: run(cwd, input)
  Job-->>Tool: { job, input }
  alt direct call, or a resume in the same process
    Tool->>Job: waitJob(data)
    Job-->>Tool: the promise start launched
  else a resume in a fresh process
    Tool->>Job: waitJob(data)
    Job->>Run: run(data.input)
  end
  Run->>Remote: commit, push, pr create or update
  Remote-->>Run: verdict
  Tool-->>Caller: { output }
```

Registration happens once. `tools/index.ts:50` binds the directory into `stack`, and `tools/index.ts:66` adds both tools in one transform. Nothing runs until a call arrives. `pr` is a `Tool.durable` call. The host runs `start` and then `wait`. A Code Mode suspend runs `wait` again on resume (`packages/schema/src/tool.ts:212`). `start` asserts the permission and resolves the directory. It then calls `startJob` at `tools/jobs.ts:125`, which launches `run` and returns JSON `{ job, input }`. `wait` calls `waitJob` at `tools/jobs.ts:138`. It awaits the promise `start` launched. When the job id is absent because the resume runs in a fresh process, it runs `run` again from `data.input`. `cancel` calls `cancelJob` at `tools/jobs.ts:162` and drops the job. Cancel interrupts the fiber, and interruption kills the `git` or `gh` child in flight through the Process service.

The job data is the only state that crosses the suspend: `{ job, input: { cwd, input } }`. Everything durable lives in git refs and the GitHub pull-request record, so a re-run converges rather than duplicates. `commitChanges` returns `committed: false` when `HEAD` already carries the message and the named files are clean at `tools/definitions/pr/read.ts:153`. `push` returns `pushed: false` when the upstream holds every commit at `tools/definitions/pr/read.ts:210`. `edit` returns `changed: false` when the title and body match at `tools/definitions/pr/read.ts:414`. A job whose promise settles before `wait` runs stays in the map, so `wait` returns that result instead of re-running it. `stack` keeps no cache and declares `codemode.idempotent`, so it needs none of this. It resolves the repository slug once per listing at `tools/definitions/stack/service.ts:164`. A long-lived process would outlive an auth lapse or a rename, as the comment at `tools/definitions/stack/read.ts:73` states.

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| a field fails lint | `status: "lint-failed"` with one line per finding, and no process runs | fix the named field and call again |
| a declared or direct child reviewer is pending, failed, interrupted, unreadable, or owned by another session | `status: "failed"` with `pushed: false`, no commit, and every blocking session named | wait or replace the reviewer, then call again |
| `gh` is not on PATH | `status: "failed"` with `` `gh` is not on PATH `` at `tools/definitions/pr/read.ts:102` | install `gh` and authenticate it |
| the directory is not a repository, or `HEAD` is detached | `failed` with the reason from `branchOf` at `tools/definitions/pr/read.ts:56` | run in a branch checkout |
| `commit.files` changed nothing | `failed` with `nothing is staged after git add` at `tools/definitions/pr/read.ts:167` | pass paths that carry a change |
| the commit signature fails | `failed` naming the signing error and the `yubikey_unlock` step at `tools/definitions/pr/read.ts:177` | unlock the key, then call again |
| the push is refused for SSH auth | a retry over `gh` HTTPS credentials when the remote is SSH at `tools/definitions/pr/read.ts:222`, then `failed` | authenticate `gh` for the host |
| the open pull request cannot be read | `failed` with the `gh pr list` message at `tools/definitions/pr/read.ts:271` | fix the `gh` access, then call again |
| `gh pr create` returns no URL | `failed` with `reported success without a URL` at `tools/definitions/pr/read.ts:378` | read the branch on GitHub, then call again |
| the edit does not stick | `failed` with `does not carry the composed title and body` at `tools/definitions/pr/read.ts:431` | read the pull request, then call again |
| `gh` cannot list for `stack` | `Tool.Error` with `so this stack decides nothing` at `tools/definitions/stack/service.ts:157` | authenticate `gh` |
| a row cannot be read | that row reads `threads: -1` and `ci: "pending"`, so it never becomes `ready` | fix the access and call again |
| mergeability is `UNKNOWN` | the stack reports `waiting`, not `clear`, at `tools/definitions/stack/classify.ts:85` | call again after GitHub finishes computing |
| queue fields are absent on an older host | `capabilities.queue` is false, queue reads `unavailable`, and legacy decisions hold | continue, or upgrade the host |
| the host is GitHub Enterprise Server | stack capability is false, `ghStack` returns `unavailable`, and stack linking refuses | Spectre supports github.com and GitHub Enterprise Cloud only. GHES is unsupported |
| a queued row reports `UNMERGEABLE` | blocker `merge-gate` with detail `merge-queue-unmergeable` | fix the conflict or check. Dequeue stays an owner action |
| `land` returns pending or 409 | `pending` carries the request UUID | call `land-status` later. Never resubmit |
| the gh-stack extension is absent | `ghStack` returns `unavailable` | use the manual git workflow, or run `land` and `stack` through `pr` |

## 8. Evidence

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/feature-docs
bun test test/pr test/stack test/commands/pr.test.ts
# 107 pass, 0 fail, 213 expect() calls
# Ran 107 tests across 6 files. [2.11s]

bun run ~/.local/share/spectre/feature-docs/swarms/docs/pr-and-stacks/probe-pr.ts
# A compose: {"output":{"status":"composed","title":"feat(pr): add compose probe","body":"## Summary ...
# B two clauses: {"output":{"status":"lint-failed","problems":"title-one-clause: an `and` in the subject joins two changes, which is two pull requests",...
# C open outside a repo: {"output":{"status":"failed","problems":"`git add` failed: fatal: not a git repository (or any of the parent directories): .git","committed":false,"pushed":false,...

bun run ~/.local/share/spectre/feature-docs/swarms/docs/pr-and-stacks/probe-stack.ts
# A clean PR: {"kind":"ready","pr":1}
# B unknown mergeability: {"kind":"waiting","pr":1}
# C tiers: {"kind":"blocker","blocker":{"kind":"merge-conflicts","pr":9,"detail":"CLEAN"}}
# D pending: {"kind":"waiting","pr":2}
# E clear: {"kind":"clear","prs":[4,9]}
# F draft default: {"kind":"blocker","blocker":{"kind":"merge-gate","pr":1,"detail":"draft-pr"}}
# G draft allowed: {"kind":"ready","pr":1}
# H listing order: {"numbers":[4,12,31]}
# I listing failure: {"problem":"gh: could not authenticate"}
# J decode: {"prs":[4,9],"allowDraft":true}
# K decode wrong type: refused

env PATH=/Users/yriveiro/Development/github/spectre-worktrees/feature-docs/test/stack/fixtures \
  bun run ~/.local/share/spectre/feature-docs/swarms/docs/pr-and-stacks/probe-stack-tool.ts
# FAILED gh could not list the open pull requests, so this stack decides nothing: gh: could not authenticate
```

Probe C above ran in a fresh `mktemp -d` directory with no git repository, so the commit step refused before any push. The two compose probes call the tool's real `execute` with a stub `ctx` and no second argument, and neither reaches a process. Tests cover the paths this page cannot probe offline. `test/pr/compose.test.ts` composes `closes: [255]` and asserts the closing line opens the `## Summary` body. `test/pr/read.test.ts:87` drives the SSH refusal and the HTTPS retry through a fake runner. `test/pr/read.test.ts:130` asserts the REST PATCH with stdin JSON. `test/pr/read.test.ts:190` asserts the PATCH body carries that prefix and a second call reports `changed: false`. `test/pr/read.test.ts:283` proves commit convergence and the untouched untracked file. `test/pr/read.test.ts:315` proves the moved session directory wins over the boot directory.

```sh
cd /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev
git show v2.6.3:packages/plugin/src/effect/plugin.ts | sed -n '30p;60p;65p'
#   readonly location: Location.Info
#   readonly session: SessionDomain
#   readonly vcs: VcsDomain
git show v2.6.3:packages/schema/src/tool.ts | sed -n '79,80p;116p'
#   readonly permission?: string
#   readonly codemode?:
# export class Error extends Schema.TaggedError<Error>()("Tool.Error", {
git show v2.6.3:packages/plugin/src/effect/vcs.ts | sed -n '31,34p'
#   readonly info: (input: VcsScope) => Effect.Effect<Vcs.Info, unknown>
#   readonly base?: (input: VcsScope) => Effect.Effect<Vcs.Base | null, unknown>
#   readonly branches: (input: VcsBranchesInput) => Effect.Effect<Vcs.BranchList, unknown>
#   readonly status: (input: VcsScope) => Effect.Effect<readonly Vcs.FileStatus[], unknown>
git show v2.6.3:packages/core/src/tool.ts | sed -n '637p'
#             if (PermissionPolicy.isActionDenied(policy, tool.options?.permission ?? name)) continue
```

One claim is unprobed. No live `gh pr create`, `gh api PATCH` or `gh pr list` ran against GitHub for this page, because that needs a remote and a token. The create, edit, push and real stack read rest on the source lines above and on the fake-runner tests.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| `pr` reads the branch and the default base with raw `git` and `gh`, although `ctx.vcs` exposes `info.branch` and `base` at the pin | `tools/definitions/pr/read.ts:56-97` against `packages/plugin/src/effect/vcs.ts:31-34` | #182 |

The seven checks give one gap. Registration passes: both tools arrive through `ctx.tool.transform` and nothing patches the registry after startup. Permission passes: the host policy reads `options.permission`. `pr` also asks `ctx.permission.assert` in `start`, before it starts a job at `tools/definitions/pr/service.ts:151`. Schema passes: the decode probe accepts `{ prs: [4, 9], allowDraft: true }` and refuses `{ prs: ["4"] }`. Every output field is a JSON-safe primitive. Suspend passes for both tools. `stack` declares `codemode.idempotent` because it only reads. `pr` declares `Tool.durable` with `start`, `wait` and `cancel` at `tools/definitions/pr/index.ts:20`. The scope check passes: both tools hold no hook, timer or subscription, and each process belongs to one call.

The durable split leaves one tradeoff rather than a gap. `cancel` drops the job. A caller that really aborts learns nothing about a create that landed after the drop. An in-flight `git push` is not killed. That is deliberate: killing a push mid-flight leaves a remote that may or may not hold the branch. The next call converges because commit, push and edit each check before they write. The remaining row is a plain primitive gap, and the fix belongs in `pr/read.ts` rather than in the host.

`stack` binds its directory at registration while `pr` resolves one per call, so a moved session keeps the boot directory for `stack`. No architecture rule covers that difference, so it stays in this paragraph rather than in the table.

## 10. References

- **Entry points:** `tools/definitions/pr/index.ts:11`, `tools/definitions/stack/index.ts:11`, `commands/definitions/pr/index.ts:5`
- **Internals:** `tools/definitions/pr/render.ts:27`, `tools/definitions/pr/lint.ts:229`, `tools/definitions/pr/read.ts:99`, `tools/definitions/pr/read.ts:440`, `tools/definitions/stack/classify.ts:155`, `tools/definitions/stack/read.ts:398`
- **Tests:** `test/pr/compose.test.ts`, `test/pr/read.test.ts`, `test/durable/phases.test.ts`, `test/stack/classify.test.ts`, `test/stack/read.test.ts`, `test/commands/pr.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/plugin.ts:30`, `packages/plugin/src/effect/tool.ts:12`, `packages/plugin/src/effect/vcs.ts:31`, `packages/schema/src/tool.ts:79`, `packages/schema/src/session.ts:57`
- **Related:** [ARCHITECTURE.md](../ARCHITECTURE.md), [commands.md](./commands.md), [tools-system.md](./tools-system.md)
