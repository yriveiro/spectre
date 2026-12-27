# Playbook autopilot-full

One owner per pull request, each driven to merged, with a root verdict on every
round. Capacity is `subagent`, whose children always run in the background, and every worker shares
this filesystem, so owner paths are disjoint by construction or two of them will
collide. When the host exposes automations, a native automation runs the audit tick.
Without automations, the tick is when the human returns.

## Start

Call `todowrite` with one entry per phase when the host exposes it (`experimental.todo` on a released build). State the plan when asked and stop: a
request to state the protocol is not a go. Execution starts on an explicit go, and
it begins by writing the objective down.

1. Take the go, write the objective down
2. Mark the operator's items
3. Spawn one owner per pull request
4. Verify each round
5. Merge on a clean verdict
6. Run the audit tick
7. Stand down

## Native wake

The shared wake rules live in `playbook`'s `references/automations.md`.

Start the audit tick with `tools.automation.create`:

```js
await tools.automation.create({
  name: "autopilot-audit",
  trigger: { type: "every", every: "30 minutes" },
  action: {
    type: "code",
    code: `const digest = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };
const files = await tools.spectre.files({ paths: [".spectre/autopilot.md"] });
if (files.status !== "ok" || files.files.length === 0) return { done: true };
const stack = await tools.spectre.stack({});
const stamp = digest(files.files[0].text + JSON.stringify(stack.output.rows || []));
if (input.state && input.state.stamp === stamp) return;
return { state: { stamp }, send: { prompt: "Read .spectre/autopilot.md and playbook-autopilot-full. Audit every owner against the queue, count side effects since the last tick, stand down a stuck owner, dispatch a replacement, and append the rows. Do not start a round while the operator's hold is on." } };`,
  },
  expires: "in 8 hours",
})
```

The code action hashes the objective file and the open PR stack, and stores that stamp in
`input.state`. It sends the standalone prompt only when the stamp changed, so an idle tick
costs no model call. It returns `done: true` when `.spectre/autopilot.md` is gone. The
automation runs under `opencode serve`, so the server must be up when it is due. The
prompt must stand alone, because the automation has no conversation around it. Set
`expires` to the run's budget or the working day, and create it again at the next run.
`tools.automation.list` shows the id and next run.
`tools.automation.pause` and `tools.automation.delete` stop it. The
automation runs when the host exposes automations. Without them, run the tick when you
are next in the room.

## Phase A: Take the go, write the objective down

Resolve the forge once: `gh` by default, `origin` if it resolves the repository, and record
which one. Never require `gt`.

Put the objective in `.spectre/autopilot.md` at the
project root, in a form a run that has never seen this conversation can act on: the queue
as it stands, each item's owner and state, the verification bar, and the exit condition.
That file is all a later run reads, so a row is written when it changes.

## Phase B: Mark the operator's items

Items the operator names stay with the operator. You do not build them, verify them, or let
an owner merge one: that owner's job stops at merge-ready and waits for the human's click.
When the operator is present, ask which items they keep with `question`. When they are
absent, keep the items `.spectre/autopilot.md` already marks.

## Phase C: Spawn one owner per pull request

One owner per PR owns the whole lifecycle: build, first push, a ready PR opened before
self-proof, the repo's own pre-review checks from its `AGENTS.md`, a review-comment sweep,
a rebase onto trunk, and its own merge.

Within roughly one run, every owner has started a `decisions.tsv` trail
(`show-me-your-work`), pushed its first branch snapshot, and opened the PR ready rather
than draft. Keep the trail uncommitted and return it with the report. Each owner also keeps
a `children.tsv`: the `sessionID` the spawn returned, expected runtime, state, added
when the subagent starts. The `sessionID` is how a correction reaches the same child.

**Keep owner paths disjoint.** Every worker shares one filesystem, and the collision reads as a corrupted file rather than a scheduling bug, so
prevention is structural: one writer per branch, disjoint files, and sequenced work merged
before the dependent PR branches. Where two items genuinely overlap, run them in separate
runs.

Never stack here. Self-contained PRs branch off trunk. Sequenced work is merge-then-branch.

## Phase D: Verify each round

A round starts at the owner's code-ready head SHA, and again at each later push that
changes the patch. At that SHA, fan out independent verifiers in one message,
one model per verifier from `tools.spectre.routing({})`, and aggregate
to one verdict. The lanes:

- Re-run the gates at that exact SHA.
- Prove the load-bearing behaviour on the real surface the change touches. A verdict
  without this lane is not clean.
- Audit the diff and distrust the pull request body.
- Run the same scenario against current trunk, and where trunk lacks the feature, record
  that fact and gate the behaviour the diff adds.

**Call and read.** `tools.spectre.stack({ prs: [218] })` returns once with a verdict and `rows` you can check.
`stack: "waiting"` means a check is still running, so come back rather than intervene. `stack: "blocker"` names the PR to fix first. One call reads that moment, so re-run it before acting on a clear.

Send every proven finding back to the owner in one fix-forward, with a red test requested
for every site carrying the same defect. A new head SHA starts a fresh round.

## Phase E: Merge on a clean verdict

The owner merges only from a head freshly rebased onto trunk, and only when the verdict
matches the merge-ready head. Squash-merge its own PR, then re-run
`tools.spectre.stack({})`, because the next PR's base just moved. It picks up its next
self-contained item in the same run and appends its row to `.spectre/autopilot.md` first.

The merge is the one step an owner may not take on babysitting alone. An operator's
autonomy grant plus a clean root verdict is the authorisation. Neither substitutes for the
other.

## Phase F: Run the audit tick

The tick runs from `autopilot-audit`, or when the human returns without automations.
The automation is the cadence, not the runner.

Re-read this file from trunk, then re-read the objective in `.spectre/autopilot.md`, and
audit the operation against both. Fix drift during that tick. Count only side effects as
progress: commits, pushes, PR or check deltas, and reports. An owner that passed its
expected runtime with no side effect is stuck. Stand it down and dispatch a replacement at
once. A stall is never evidence the work is wrong, and never a reason to drop it.

The tick ends only when no delegated work is left, even after the last merge.

## Phase G: Stand down

The operator's hold is a zero-writes order that reaches every owner the moment it is
given. Pause `autopilot-audit` with `tools.automation.pause` while the hold is
on, and delete it with `tools.automation.delete` on stand-down. Owners hold
their briefs until the hold is released, nothing is left mid-push, and the state file
is written last so the next run picks the queue up where it stood.

## Outputs

The queue with each PR's owner, state, and head SHA. Each verdict and the round that
produced it. What merged and what each owner took next, the open operator gates, and where
the `decisions.tsv` trails live.
