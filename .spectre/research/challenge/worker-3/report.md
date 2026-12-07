# Report: workflow capabilities (worker 3)

Audited against OpenCode 2.4.5 and repository commit `0c5fce4`.
No repository file was edited.

## Verdict table

| Capability | Verdict | Loaded model tokens | Features | Key measurement | Main issue |
| --- | --- | ---: | ---: | --- | --- |
| worktrees | keep | 3,790 | 4 | 93 tests pass; real list classifies 3 trees; a master-trunk repo returns an empty audit | trunk identity is hard-coded to `main` |
| goal-autonomy | redesign | 10,042 | 6 | 33 tests pass; host `/goal` has no predicate/check/ledger; `schedule_create` absent at 2.4.5 | native-wake instructions target a removed host surface |
| pr-stack | redesign | 7,683 | 6 | 76 tests pass; real PR #139 read `clear` while `mergeable: UNKNOWN`, then `CONFLICTING/DIRTY` | the stack classifier treats an uncomputed mergeability as ready |

The three-capability union is 19,844 loaded tokens, not 21,515: `skill:playbook-autopilot-stack`
(1,671) is counted by both goal-autonomy and pr-stack in `capabilities.json`.

## Issues

### I1 (high): `stack` reports `ready` while GitHub has not computed mergeability

The first live call on open PR #139 returned `stack: "clear"`, `ready: [139]`,
with `mergeable: "UNKNOWN"` and `mergeStateStatus: "UNKNOWN"`. A direct
`gh pr view 139` then returned `mergeable: "CONFLICTING"`,
`mergeStateStatus: "DIRTY"`, and the next `stack` call returned a
`merge-conflicts` blocker. The classifier treats `UNKNOWN` as "not conflicting";
GitHub's `UNKNOWN` means "not answered yet". A goal whose predicate is the
`stack` verdict (the `/babysit` design) can therefore declare merge-ready on a
conflicting PR. `tools/definitions/stack/classify.ts:37-41` only checks
`CONFLICTING`/`DIRTY`; `read.ts:114-131` has the unknown row for a failed read,
but a successful read with `mergeable: "UNKNOWN"` is not routed to it.

Fix in the sketch: type `Mergeability = MERGEABLE | CONFLICTING | UNKNOWN`, type
`MergeState` likewise, and return `waiting` for `UNKNOWN`; add a test row.

### I2 (high): the autonomous wake instructions name a surface removed at 2.4.5

`tools.opencode.schedule_create` does not exist at `v2.4.5`
(`git grep schedule_create v2.4.5 -- packages/core/src` exits 1), and
`packages/core/src/config/normalize.ts:505-513` diagnoses `experimental.schedules`
as `removed` with "Use the top-level automations setting." The replacement is the
`automation` namespace (`packages/core/src/tool/plugin/automation.ts:88-153`).
The stale references are in four playbooks, `/drive`, and `/babysit`:

```
skills/definitions/playbook-autonomous-run/SKILL.md:3
skills/definitions/playbook-autopilot-full/SKILL.md:7
skills/definitions/playbook-autopilot-stack/SKILL.md:6
skills/definitions/playbook-babysit/SKILL.md:3
commands/definitions/drive/prompt.md:1
commands/definitions/babysit/prompt.md:1
```

The goal contract tool itself is sound; the redesign re-bases the wake path on
`tools.automation.create` (or the explicit no-automation fallback).

### I3 (medium): `worktrees` cannot audit or start a worktree on a `master` trunk

`mainOf` matches only a branch named `main` (`tools/definitions/worktrees/read.ts:91`),
and `survey.ts` compares `origin/main`. A temp repo initialized with `master`
and a feature worktree produced:

```json
{
  "worktrees": [],
  "problems": [
    "git reported no worktree on main in .../repo"
  ]
}
```

and the pure `refusal` returns:

```json
{
  "kind": "wrong-session",
  "why": "git lists no worktree on main, so this session at /repo cannot be placed, and the new worktree would be created inside it. Get onto main and call again."
}
```

The tool fails closed and says why, so no data is lost; the capability is simply
unavailable on a `master` repository. Fix: derive the trunk from `origin/HEAD`
and identify the main worktree by the project root/first non-bare row, then add a
`master` fixture.

### I4 (medium): no routing-eval row covers any of the eight skills in these capabilities

The eval corpus has 210 rows; these labels have zero:

```
playbook-worktree-init 0
worktree-cleanup 0
playbook-autonomous-run 0
playbook-autopilot-full 0
playbook-autopilot-stack 0
playbook-babysit 0
playbook-opening-a-pr 0
playbook-shipping 0
```

The unit suites are green, but whether a request reaches the right one of these
eight skills is unmeasured. This is a gap for every verdict above.

### I5 (low): the brief's API-diff path does not exist

The brief names `.spectre/research/opencode-changelog/worker-5/api-diff.json`.
That path does not exist. The merged file is
`.spectre/research/opencode-changelog/api-diff.json` (100 changes, 15 breaking);
this audit used it. No capability finding depends on the missing per-worker file.

## Measurements

### Cost (cited)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun -e 'const c=await Bun.file(".spectre/research/evaluation/capabilities.json").json();
for (const id of ["worktrees","goal-autonomy","pr-stack"]) {
  const x=c.capabilities.find(x=>x.id===id);
  console.log(id, x.modelTokens, x.sourceTokens, x.featureCount);
}'
```

```text
worktrees 3790 0 4
goal-autonomy 10042 0 6
pr-stack 7683 0 6
```

`sourceTokens` is 0 for all three: their source is not loaded into the model.
The token unit is the repository's UTF-8 bytes / 4 estimator, as stated in
`evidence.md`; it is not a provider tokenizer count.

### Tests (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun test test/worktrees test/goal test/pr test/stack \
  test/commands/wt.test.ts test/commands/drive.test.ts test/commands/pr.test.ts
```

```text
227 pass
0 fail
501 expect() calls
Ran 227 tests across 18 files. [16.66s]
```

Per capability:

```text
bun test test/worktrees
  93 pass, 0 fail
  Ran 93 tests across 6 files. [11.57s]

bun test test/goal
  33 pass, 0 fail
  Ran 33 tests across 4 files. [5.29s]

bun test test/pr test/stack
  76 pass, 0 fail
  131 expect() calls
  Ran 76 tests across 5 files. [1.59s]
```

The worktree and goal suites use real git fixtures but fake the host calls they
touch: `ctx.worktree` and `ctx.session.move` for worktrees, `ctx.session.command`
and `ctx.rpc` for goal. They prove the logic, not a live host round trip.

### Real worktree listing (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3/measure.ts
```

```json
{
  "worktrees": [
    {
      "path": "/Users/yriveiro/Development/github/spectre-worktrees/opencode-245-upgrade",
      "branch": "opencode-245-upgrade",
      "head": "b71dbc5247faa0979d0d528c5ec45288ac7a962a",
      "ageDays": 0,
      "merged": false,
      "dirty": "clean",
      "remote": "pushed",
      "pr": "#176/MERGED",
      "bucket": "review"
    },
    {
      "path": "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive",
      "branch": "opencode-v2-deep-dive",
      "head": "0c5fce43340a91ecd73851c937fe882a2c90e86d",
      "ageDays": 0,
      "merged": true,
      "dirty": "scratch:81",
      "remote": "no-remote",
      "pr": "-",
      "bucket": "review"
    },
    {
      "path": "/Users/yriveiro/Development/github/spectre-worktrees/routing-cost-ceiling",
      "branch": "routing-cost-ceiling",
      "head": "186b2ded024c29c8396cea30c154facad2f02dbf",
      "ageDays": 17,
      "merged": false,
      "dirty": "clean",
      "remote": "pushed",
      "pr": "#139/OPEN",
      "bucket": "review"
    }
  ],
  "counts": {
    "hold-wip": 0,
    "hold-unpushed": 0,
    "safe": 0,
    "review": 3
  }
}
```

The merged tree with 81 scratch files is `review`, not `safe`: the classifier
keeps anything that could be uncommitted work. That is the intended conservative
direction.

### `master` trunk (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3/measure-master-repo.ts
bun /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3/measure-master.ts
```

```text
MASTER_REPO_AUDIT
{
  "worktrees": [],
  "problems": [
    "git reported no worktree on main in .../repo"
  ]
}

MASTER_TRUNK_REFUSAL
{
  "kind": "wrong-session",
  "why": "git lists no worktree on main, so this session at /repo cannot be placed, and the new worktree would be created inside it. Get onto main and call again."
}
```

The fixture is a real temp git repository on `master` with one feature worktree.

### Host worktree capability (cited)

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/core/src/tool/plugin/opencode.ts | sed -n '151,241p'
```

```text
opencode.session.move  : { sessionID?, directory }  (separate tool)
opencode.worktree_create: { name } -> { directory }
opencode.worktree_list  : {} -> { worktrees }
opencode.worktree_remove: { directory, force? } -> { directory, removed }
```

`worktree_create` has no branch, base, or detached choice, and does not move the
session. The plugin API adds the fields:
`packages/client/src/effect/api/api.ts:3009-3038`.

### Host `/goal` (cited)

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/core/src/plugin/goal.ts | sed -n '16,18p;213,215p;351,353p'
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/core/src/plugin/goal/judge.txt
```

```text
MAX_OBJECTIVE 4_000
MAX_ROUNDS 50
MAX_STALLS 3
ctx.session.hook("experimental.idle", ...)
ctx.command.transform -> name: "goal"
judge.txt: objective + conversation only; no predicate, check, or ledger field
```

### Removed schedule surface (measured)

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  grep -n 'schedule_create' v2.4.5 -- 'packages/core/src/**/*.ts'
# exit 1, no output

git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/core/src/tool/plugin/automation.ts | grep -n 'namespace: "automation"'
# 98: options: { namespace: "automation", codemode: true },
# 109: options: { namespace: "automation", codemode: { idempotent: true } },
# 126: options: { namespace: "automation", codemode: true },

git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/core/src/config/normalize.ts | sed -n '505,513p'
```

```text
      for (const key of ["automations", "schedules"]) {
        if (!own(experimental, key)) continue
        diagnostics.push({
          kind: "removed",
          path: ["experimental", key],
          message: "Use the top-level automations setting. Automations are enabled by default.",
        })
      }
```

### Real stack verdict (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3/measure.ts
# first call, on PR #139
```

```json
{
  "stack": "clear",
  "ready": [139],
  "rows": [
    {
      "number": 139,
      "kind": "open",
      "mergeable": "UNKNOWN",
      "mergeStateStatus": "UNKNOWN",
      "isDraft": false,
      "reviewDecision": "",
      "ci": "clean",
      "threads": 0,
      "mergedAt": null,
      "decision": "ready"
    }
  ]
}
```

```sh
gh pr view 139 --json number,state,mergeable,mergeStateStatus,isDraft,reviewDecision
```

```json
{"isDraft":false,"mergeStateStatus":"DIRTY","mergeable":"CONFLICTING","number":139,"reviewDecision":"","state":"OPEN","statusCheckRollup":[]}
```

```sh
bun /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3/measure.ts
# second call, same PR
```

```json
{
  "stack": "blocker",
  "blocker": { "kind": "merge-conflicts", "pr": 139, "detail": "DIRTY" },
  "ready": [],
  "rows": [
    {
      "number": 139,
      "kind": "open",
      "mergeable": "CONFLICTING",
      "mergeStateStatus": "DIRTY",
      "isDraft": false,
      "reviewDecision": "",
      "ci": "clean",
      "threads": 0,
      "mergedAt": null,
      "decision": "blocker",
      "blocker": { "kind": "merge-conflicts", "pr": 139, "detail": "DIRTY" }
    }
  ]
}
```

The first call is the defect: a successful `gh` read with `UNKNOWN` mergeability
was classified `ready`; the PR was in fact conflicting. The first output is the
transcript of the first call; re-running the command now yields the blocker,
because GitHub has since computed `mergeable`.

### PR composer lint (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3/measure-pr-lint.ts
```

```json
{
  "status": "lint-failed",
  "problems": "title-length: 75 characters, over the 72 this tool allows\nvalidation-ripwire: `validation` must include `ripwire . --quality-delta` and `ripwire . --affected=<paths>`, or state that the branch changed no code file",
  "title": "feat(worktrees): refuse a worktree start that would leave the caller behind",
  "body": "..."
}
```

With a 60-character subject and both ripwire entries,
`measure-pr.ts` returns `status: "composed"` with the full title and body. The
lint path and the body renderer both work.

### Routing-eval coverage (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun -e 'const s=await Bun.file("eval/fixture.ts").text();
for (const id of ["playbook-worktree-init","worktree-cleanup","playbook-autonomous-run",
                  "playbook-autopilot-full","playbook-autopilot-stack","playbook-babysit",
                  "playbook-opening-a-pr","playbook-shipping"]) {
  console.log(id, (s.match(new RegExp(`label: "${id}"`,"g"))||[]).length);
}'
```

```text
playbook-worktree-init 0
worktree-cleanup 0
playbook-autonomous-run 0
playbook-autopilot-full 0
playbook-autopilot-stack 0
playbook-babysit 0
playbook-opening-a-pr 0
playbook-shipping 0
```

### Stale wake references (measured)

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
grep -c 'schedule_create\|schedule_list\|schedule_pause\|schedule_delete\|experimental.schedules' \
  skills/definitions/playbook-autonomous-run/SKILL.md \
  skills/definitions/playbook-autopilot-full/SKILL.md \
  skills/definitions/playbook-autopilot-stack/SKILL.md \
  skills/definitions/playbook-babysit/SKILL.md \
  commands/definitions/drive/prompt.md \
  commands/definitions/babysit/prompt.md
```

```text
skills/definitions/playbook-autonomous-run/SKILL.md:3
skills/definitions/playbook-autopilot-full/SKILL.md:7
skills/definitions/playbook-autopilot-stack/SKILL.md:6
skills/definitions/playbook-babysit/SKILL.md:3
commands/definitions/drive/prompt.md:1
commands/definitions/babysit/prompt.md:1
```

These are matching lines, not occurrences; several lines name more than one
removed tool.

## Gaps

- No live end-to-end run of the plugin at 2.4.5 in this worktree. The host calls
  are read at source; the worktree tests fake them. Typecheck and unit tests do
  not prove registration or a live create/move/remove.
- No live `/drive` run. The host goal loop, judge, idle hook, and automations are
  read at source, not exercised. A live run would need a TUI session:
  `/wt goal-test`, then `/drive <objective>` in a temp repository; read
  `tools.spectre.goal({ action: "status" })` and `.spectre/run.md` each round.
- No live PR was created or updated. Compose/lint ran in memory; stack reads were
  real but read-only. The `UNKNOWN` mergeability window was caught once on
  PR #139; its duration is not bounded.
- No live automation was created. The `tools.automation.create` replacement is
  read from the 2.4.5 source, not exercised.
- No routing-eval row for any of the eight skills in these three capabilities;
  the 210-row corpus does not cover them.
- No measurement of rounds-to-done, ledger completeness, disk reclaimed, or
  lost-work incidents prevented.
- The `worktrees` suite has no `master` fixture; the defect in I3 is covered by a
  temp-repo run, not by the committed suite.
- The cost model double-counts features assigned to several capabilities. The
  three-capability union is 19,844, and the all-capability sum (244,336) exceeds
  the 118-feature total (178,643) for the same reason.

## Verification output

```text
$ cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
capabilities 3
verdicts {
  keep: 1,
  redesign: 2,
}
noMeasurement 0
noOverlap []
```
