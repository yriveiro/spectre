# Architecture: workflow capabilities (worker 3)

Audited against OpenCode 2.4.5 (`v2.4.5` tag) and the repository at `0c5fce4`.
Costs are from `.spectre/research/evaluation/capabilities.json`; quality is from
`bun test` and the runs quoted in `report.md`.

## worktrees

### 1. Usage first

- A root session types `/wt fix-login`. The tool opens a worktree on a new
  `fix-login` branch cut from `origin/HEAD`, moves the session into it, reads the
  head and branch back, and returns `opened { directory, branch, cut, head }`.
- The same session later calls `tools.spectre.worktrees({})` before cleanup and
  reads `counts` plus one row per tree: `merged`, `dirty`, `remote`, `pr`, and
  `bucket`. Only `safe` rows are candidates; `review` rows are a person's call.
- A verifier subagent is told to open its own tree first with
  `tools.spectre.worktrees({ action: "start", name, base, detached: true })`.
  Because the tool is one worktree per session, the verifier owns the tree, and a
  removed tree leaves no orphan branch.
- From a session standing in the tree being removed,
  `tools.spectre.worktrees({ action: "remove", directory })` escorts the session
  to the main worktree first, then removes without force, then reports `moved`
  and the branch that was kept.

### 2. Data

The records are the listing, the evidence, and the three actions:

```
ListedWorktree { directory, branch?, head?, bare? }        // git worktree list --porcelain
Row { path, branch, head, ageDays,
      merged: boolean | "unknown", dirty, remote, pr,
      bucket: "hold-wip" | "hold-unpushed" | "safe" | "review" }
Evidence { dirty: Tracked, merged, patches, pushed }        // Tracked = clean | wip | scratch | unknown
Start { name, branch?, base?, detached? }
Remove { directory }
Output = List | Opened | Unverified | Rejected | Failed | Removed | AlreadyGone
```

Flow:

1. `audit` parses `git worktree list --porcelain`, then per row reads
   `status --porcelain`, `log`/`merge-base`/`cherry` against the trunk, and
   `gh pr list` for the branch.
2. `bucket` is a pure function of `Evidence`. Tracked edits outrank everything;
   a merged or landed branch is `safe` only when the tree is clean (a ledger-only
   scratch file is allowed); no remote-tracking ref is `hold-unpushed`.
3. `start` runs `refusal` before any host call, then `ctx.worktree.create`, then
   `prepareWorktree`, `verifyWorktree`, and `ctx.session.move`.
4. `remove` refuses the main worktree, runs `goalHolding` for a live/paused goal,
   runs `escort` for a caller standing in the target, calls
   `ctx.worktree.remove({ force: false })`, and reports git's refusal as `failed`.

The redesign changes one input to the model: the trunk is not `"main"`. `mainOf`
(`tools/definitions/worktrees/read.ts:91`) matches only a branch named `main`,
and `survey.ts` compares `origin/main`. A `master` repository returns an empty
audit and refuses `start` (measured). The sketch uses
`trunkOf(rows, projectDirectory)`:

```
trunkOf(rows, projectDirectory):
  branch = symbolic-ref refs/remotes/origin/HEAD -> origin/<branch>, else the first
           non-bare row's branch, else "main"
  directory = the row whose directory is the project's own root, else the first non-bare row
```

`Evidence.merged` and `patches` compare against `origin/<trunk>`; the refusal and
escort messages name the trunk directory instead of "main".

### 3. Seams

Exact OpenCode 2.4.5 extension points:

| Seam | Source at v2.4.5 | Use |
| --- | --- | --- |
| `ctx.worktree.create/remove` | `packages/plugin/src/effect/worktree.ts`; input types `packages/client/src/effect/api/api.ts:3009-3025` | Create and remove the project worktree. `create` takes `{ projectID, from?, branch?, directory?, name? }`; `remove` takes `{ projectID, directory, force }`. |
| `ctx.session.move` | `packages/client/src/effect/api/api.ts:205-211` | Move the session into the new tree and out of a tree before removal. Since 2.4.2 it also moves the session's subagents. |
| `ctx.location.project.id/directory` | `packages/plugin/src/effect/plugin.ts:30` | `projectID` for the host calls and the project directory for discovery. |
| `ctx.rpc(Goal.Definition).get` | `packages/schema/src/goal.ts` | Read the caller's live goal before removing its worktree. |
| Code Mode `opencode.worktree_create/list/remove`, `opencode.session.move` | `packages/core/src/tool/plugin/opencode.ts:151-241` | The host primitives an agent can call directly. `worktree_create` takes only `{ name }`; `worktree_remove` takes `{ directory, force? }` and needs edit approval. |
| `opencode run --worktree` | `packages/cli/src/commands/commands.ts:441`; `packages/cli/src/commands/handlers/run.ts:26` | A new session in a new tree; not a move of the current session. |

The host `Worktree.Info` is only `{ directory }`; the host list is a database
inventory (`{ directory, strategy? }`), not git state. The tool keeps its git
reads for that reason.

### 4. Module map

| Module | Owns |
| --- | --- |
| `tools/definitions/worktrees/index.ts` | Schemas, policy ordering, `start`/`remove`/`list` orchestration, host calls, readback. |
| `tools/definitions/worktrees/classify.ts` | Pure bucket, refusal, branch state, mismatch, escort. |
| `tools/definitions/worktrees/read.ts` | git reads, porcelain parse, branch/head/status, `mainOf` (becomes `trunkOf`). |
| `tools/definitions/worktrees/survey.ts` | Listing audit, per-row evidence, `gh` PR join (trunk-relative refs). |
| `tools/definitions/worktrees/return/*` | Session return when a directory disappears. |
| `skills/definitions/playbook-worktree-init`, `skills/definitions/worktree-cleanup` | The two procedures and the refusal table. |
| `commands/definitions/wt` | `/wt <name>`. |

Deleted or changed: no module is deleted. `read.ts` gains one trunk resolver;
`classify.ts`, `survey.ts`, and `return/home.ts` lose their `"main"` literals. The
unused host `Worktree.List` path stays unused.

### 5. Rationale

- **Problem**: a session in the shared checkout collides with every other unit
  of work, and a directory removal can lose unmerged or unpushed work. The host
  creates and removes a directory; it does not decide whether removal is safe.
- **Shape**: one tool over the host primitives, with a pure classifier, a
  refusal policy, a readback, a goal guard, and an escort. The tool is the only
  path, so the safety rules are enforced rather than advised.
- **Alternative that lost**: a skill that tells the agent to call
  `opencode.worktree_create` and then `opencode.session.move`. It saves the tool's
  1.4k tokens but loses the readback, the bucket, and the goal guard, which are
  exactly the steps an agent skips.
- **Tradeoff accepted**: 573 source lines and a git re-read of state the host
  also stores, in exchange for a fail-closed removal. The tool also refuses some
  host-supported cases, such as starting from a non-main worktree.
- **First build**: `{ action: "start", name }` and `{ action: "remove", directory }`
  against a bare-repository fixture. Measured by `bun test test/worktrees` and a
  live host round trip; the master-trunk case is added as a fixture.

### 6. Fit

The start/remove envelope, host primitives, move, readback, goal guard, and
escort match this sketch. The trunk identity does not: the current code uses
`mainOf` and `origin/main`. Change the trunk resolver and add the `master`
fixture; no other shape change.

## goal-autonomy

### 1. Usage first

- A root session in a feature worktree types
  `/drive make the retry queue pass its tests`. The command asks for one
  objective, one exit predicate that can come out false, and one check command.
  `tools.spectre.goal({ action: "arm" })` validates them, calls the host `/goal`
  command, reads the state back, and writes `.spectre/run.md`. The host loop
  re-enters the session after every turn until the reviewer says done.
- A resumed session calls `tools.spectre.goal({ action: "status" })`, reads
  `rounds`, `remaining`, `ledger`, and `ledgerExists`, then takes the next unit
  from the ledger.
- `/babysit 412` arms a goal whose predicate is the `tools.spectre.stack`
  verdict and whose check is one `tools.spectre.stack` call. The procedure stops
  at merge-ready; the goal never authorizes a merge.

### 2. Data

```
Contract { objective, predicate, check, evidence?, playbook? }
Composed = text <= 4,000 chars, no "&", "<", ">"   // the host escapes those three
Goal.State { id, objective, status: active | paused | complete,
             reason?, rounds, maxRounds, stalls?, boot, updatedAt }   // host
Armed { status: "armed", goal, ledger, problems? }
Read  { status: "read", goal, remaining, ledger, ledgerExists }
Ledger row: round, change, check output (one line), predicate moved, head SHA
```

Flow:

1. `arm` reads the session (`parentID`, directory), resolves the place
   (`feature`, `main-worktree`, `main-branch`, `detached`, `not-a-repository`),
   and parses the contract.
2. `compose` appends the worktree, branch, predicate, check, evidence line,
   ledger path, and playbook name to the objective.
3. `ctx.session.command({ name: "goal", text: composed })` arms the host loop.
4. `ctx.rpc(Goal.Definition).get` reads the state back. If the computed objective
   is not active, the call fails; the readback is the gate against a shadowed
   command.
5. `ensureHeader` writes the ledger header. `status` reads the live goal and the
   ledger path. The host's `experimental.idle` hook continues the session.

The redesign does not change this data. It changes the wake record: the old
`schedule_create({ until })` is replaced by an automation request:

```
Automation.Request {
  name,
  trigger: { type: "at", at } | { type: "every", every } |
           { type: "cron", cron } | { type: "event", server, event, args? },
  action: { type: "prompt", prompt, to? } |
          { type: "code", code, args? } |
          { type: "shell", command },
  expires?
}
```

A one-shot wait becomes `trigger: { type: "at", at: "in N minutes" }` with a
`prompt` or `code` action; the audit tick becomes `{ type: "every", every:
"30 minutes" }` with `expires`. The Code Mode action can read state and `send` one
prompt when a check settles.

### 3. Seams

| Seam | Source at v2.4.5 | Use |
| --- | --- | --- |
| Built-in `/goal` command | `packages/core/src/plugin/goal.ts:351-353` | The loop, judge, round budget, stalls, pause/resume/clear. |
| `experimental.idle` hook | `packages/core/src/plugin/goal.ts:213`; `packages/plugin/src/effect/session.ts:223` | The host continues the session when it would go idle. Spectre does not register its own loop. |
| `Goal.Definition` RPC | `packages/schema/src/goal.ts` | `get` returns `NullOr(State)`; `changed` publishes writes. |
| `ctx.session.command` | `packages/client/src/effect/api/api.ts:227-237` | Dispatch the built-in goal command. |
| `ctx.session.get` | `packages/client/src/effect/api/api.ts:171` | Parent check and the session directory. |
| `automation.create/list/pause/delete` | `packages/core/src/tool/plugin/automation.ts:88-153`; schema `packages/schema/src/automation.ts` | The replacement wake surface at 2.4.5. |
| `ctx.experimental.automation.create/list/delete` | `packages/plugin/src/effect/plugin.ts:38-40`; `packages/core/src/plugin/host.ts:349-359` | Plugin-side automation creation, if a skill is not enough. |

The removed surface is not a seam: `git grep schedule_create v2.4.5` returns
nothing, and `packages/core/src/config/normalize.ts:505-513` diagnoses
`experimental.schedules` as removed.

### 4. Module map

| Module | Owns |
| --- | --- |
| `tools/definitions/goal/index.ts` | The arm/status boundary, host command call, readback, place refusal. |
| `tools/definitions/goal/contract.ts` | Branded `Contract`/`Composed`, parse rules, host cap and escape rules, playbook names. |
| `tools/definitions/goal/ledger.ts` | The `.spectre/run.md` header. |
| `tools/definitions/goal/read.ts` | The session place from `rev-parse`. |
| `commands/definitions/drive` | `/drive` objective intake and one-goal procedure. |
| `skills/playbook-autonomous-run` | One thread under a goal, ledger rows, native waits. |
| `skills/playbook-babysit` | Stack to merge-ready; shared with pr-stack. |
| `skills/playbook-autopilot-full`, `playbook-autopilot-stack` | Queue/stack programs; shared with pr-stack. |

Changed or deleted: the four playbooks and `/drive` lose every
`tools.opencode.schedule_*` and `experimental.schedules` reference (3, 7, 6, 3,
and 1 matching lines respectively). The `Native wake` sections move to
`tools.automation.create`; the fallback stays "name the event in `.spectre/run.md`
and stop". No module or playbook is deleted without a measurement of the job
split.

### 5. Rationale

- **Problem**: the host `/goal` loops on a free-text objective and judges it from
  conversation evidence. It cannot require a checkable predicate, refuse a goal
  on main, write a ledger, or prove the command was not shadowed.
- **Shape**: a thin contract tool around the host loop: parse, compose, dispatch,
  read back, write the ledger. The host owns the loop; Spectre owns what the loop
  is told.
- **Alternative that lost**: a skill that tells the user to type `/goal`. The
  command is user-only, can be shadowed by another plugin, and carries no
  predicate or ledger; the readback is what makes arming a boundary.
- **Tradeoff accepted**: the check cannot contain `&`, `<`, or `>`, because the
  host escapes them in every goal prompt; a complex wait has to live in a script.
  The ledger is prose, so it is readable but not machine-validated.
- **First build**: `arm` + `status`; measured by `bun test test/goal` and one
  live `/drive` run. The redesign's first build is the static host-surface check
  plus one live `tools.automation.create` tick.

### 6. Fit

The contract tool fits. The procedure does not: at the supported floor the
native-wake instructions name a tool that no longer exists and a config key that
is diagnosed as removed. Keep the tool, re-base the four playbooks and `/drive`
on `tools.automation.*`, and add a test that fails if `schedule_create` or
`experimental.schedules` reappears.

## pr-stack

### 1. Usage first

- A session types `/pr`. The attached playbook starts from the finished branch,
  the tool composes a Conventional Commit title and a briefing-shaped body from
  structured fields, lints it, optionally stages and commits the named files,
  pushes without force, and opens or updates one pull request.
- A caller that wants only the text calls
  `tools.spectre.pr({ action: "compose", ... })`; it returns
  `{ title, body }` without calling git or `gh`.
- A stack owner calls `tools.spectre.stack({})` and reads
  `{ stack: "clear" | "waiting" | "blocker", blocker, ready, rows, problems }`.
  `/babysit` uses that verdict as a goal predicate; `/ship` verifies each PR and
  lands the verified run bottom-up.

### 2. Data

```
Fields { action, cwd?, commit?, type, scope, subject, summary, review,
         scopeItems, validation, risk, tradeoffs?, breaking?, base? }
Snapshot { number, kind: open | merged | closed,
           mergeable, mergeStateStatus, isDraft, reviewDecision,
           ci: clean | pending | failing | github-rejected,
           threads, mergedAt }
StackDecision = { blocker, pr, detail } | { waiting, pr } | { clear, prs }
BlockerKind = merge-conflicts | review-threads | failing-checks | merge-gate
```

Flow:

1. `compose` builds the title and body from the fields; `lint` enforces title
   length, Conventional Commit shape, required sections, and the ripwire
   validation entries.
2. `run` optionally commits, pushes, and calls `gh pr list/create/edit`; an
   existing open PR with the same title and body is reported `updated` and
   `changed: false`.
3. `stack` lists open PRs, reads each with `gh pr view` plus one GraphQL
   `reviewThreads` query per PR, and decides each row.
4. `decideStack` ranks every conflict above every review thread above every
   failing check above every merge gate; `clear` is a whole-stack result.

The redesign changes the state model:

```
Mergeability = "MERGEABLE" | "CONFLICTING" | "UNKNOWN"
MergeState   = "CLEAN" | "BLOCKED" | "DIRTY" | "UNKNOWN" | "BEHIND" | "DRAFT" | ...
```

`read.ts` maps `gh`'s raw strings into those unions and records a `problems`
line when it cannot. `decide` returns `waiting` for `UNKNOWN`, because GitHub has
not answered whether the PR conflicts; the caller re-reads. The rest of the
classifier (tier-major ordering, unknown threads block, draft+pending waits) is
unchanged.

### 3. Seams

| Seam | Source at v2.4.5 | Use |
| --- | --- | --- |
| `gh` CLI | host has no PR API; the tool spawns `gh pr list/view/create/edit` and `gh api graphql` | Compose, idempotent open/update, PR state, review threads. |
| `ctx.location.directory` | `packages/plugin/src/effect/plugin.ts:30` | Default working directory for the tool. |
| `ctx.session.get` | `packages/client/src/effect/api/api.ts:171` | The calling session's worktree directory when `cwd` is omitted. |
| `ctx.vcs.branches/base/status/diff` | `packages/plugin/src/effect/vcs.ts` | Optional replacement for the git reads; no PR state. |
| `automation.create` | `packages/core/src/tool/plugin/automation.ts:93` | The audit tick that re-reads the stack. |
| `experimental.console_watches` | `packages/schema/src/config/flag.ts:14-15` | Optional wake when a watched PR changes; not a composer or a verdict. |

No host capability composes a PR or decides a stack order. `gh` is the source of
truth, and the tool's value is the schema, lint, idempotence, and tiering around
it.

### 4. Module map

| Module | Owns |
| --- | --- |
| `tools/definitions/pr/index.ts` | The open/compose pipeline, cwd resolution, commit/push/write sequence. |
| `tools/definitions/pr/fields.ts` | The input/output schemas and descriptions. |
| `tools/definitions/pr/read.ts` | `git`/`gh` spawn, branch/base facts, commit, push with SSH fallback, existing PR read/write. |
| `tools/definitions/pr/render.ts` | Title and body rendering. |
| `tools/definitions/pr/lint.ts` | Title, body, and validation findings. |
| `tools/definitions/stack/index.ts` | The read-only stack tool and problems aggregation. |
| `tools/definitions/stack/classify.ts` | `decide`/`decideStack` and blocker ranking. |
| `tools/definitions/stack/read.ts` | `gh pr list/view`, GraphQL review threads, slug resolution. |
| `commands/definitions/pr` | `/pr` prompt, attached playbook, preflight. |
| `skills/playbook-opening-a-pr`, `playbook-shipping` | Compose and land procedures. |
| `skills/playbook-autopilot-stack` | Build the stack; shared with goal-autonomy. |

Changed or deleted: `Snapshot.mergeable` and `mergeStateStatus` stop being raw
strings; `classify.ts` and `read.ts` move to the two unions and the `waiting`
case. `playbook-autopilot-stack` loses its six `schedule_*`/`experimental.schedules`
lines and gains an automation tick. No other module changes.

### 5. Rationale

- **Problem**: the host has no PR composer and no stack order. `gh` can create a
  PR, but not with the repository's body contract, lint, idempotent update, SSH
  fallback, or the tiered blocker that tells an agent which PR to fix first.
- **Shape**: one strict composer and one read-only classifier. The composer owns
  what a reviewer reads; the classifier owns what a landing agent may trust.
- **Alternative that lost**: calling `gh pr create` directly from a skill. It
  saves the tool's 1.6k tokens but loses the merge gate, the validation
  evidence, the update path, and the blocked/unknown distinction.
- **Tradeoff accepted**: the tool depends on `gh` auth and on GitHub having
  computed mergeability. The redesign treats the first `UNKNOWN` read as
  `waiting` rather than pretending it is ready; the cost is one more read.
- **First build**: `/pr` compose plus `stack`; measured by the 76 tests, the real
  PR #139 sequence, and a `gh` shim that returns `UNKNOWN` followed by
  `CONFLICTING`.

### 6. Fit

The composer matches this sketch. The stack classifier does not: a successful
`gh pr view` with `mergeable: UNKNOWN` is currently `ready`, and a real open PR
read `clear` on the first call while `gh` reported `CONFLICTING` minutes later.
Change the state model to the two unions and return `waiting` for `UNKNOWN`; add
the missing test row. The autopilot-stack wake section also changes to
automations.
