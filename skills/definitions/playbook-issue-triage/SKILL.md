# Playbook issue triage

Triage a queue of unverified issues into verified outcomes: duplicates, stale or
merged closures, split issues, routed work, and a closing ledger. Per-issue
design and code stay with `playbook-resolve-issue` and its shape playbooks. You
do not land a pull request stack or file audit findings here.

## Start

Open a `todowrite` with one entry per phase before you read the tracker.

1. Inventory
2. Check
3. Size and split
4. Route
5. Drain
6. Report

## Phase A: Inventory

List every open issue in the scope with `gh issue list` or
`tools.spectre.issues({ action: "search", state: "open" })` when the calling
agent has access. Add `withBody: true` when the check reads issue bodies. Include
linked pull requests, labels, author, age, and comments. Name the scope: a label,
a milestone, a date range, or the full tracker. Snapshot the list before any
change.

Run `gh issue list --state open --json number` and confirm the result count
matches the snapshot total. If the tracker is not reachable, stop and report the
query that failed.

## Phase B: Check

For each issue, restate the claim as six fields from `playbook-resolve-issue`
Phase A: surface, version, observed, expected, acceptance criteria, and close
condition. Search for duplicates with state all. Mark each issue accepted,
duplicate, stale, already merged, not a defect, or upstream-blocked. A duplicate
names its canonical issue. A merged close cites the commit or release.

Confirm every row has a verdict and a source link. If a verdict lacks evidence,
open deeper verification with `playbook-resolve-issue` and record the reason.

## Phase C: Size and split

Size each accepted issue as S, M, or L. Split an issue that names unrelated
defects or exceeds one focused branch. A split names the parent and each linked
child, and every child carries its own contract. Order split children after the
parent unless they are independent.

Confirm each child has a scoped contract and the parent lists every child link.
If an issue cannot be sized without reading code, route it to
`playbook-resolve-issue` and record why.

## Phase D: Route

Route each accepted issue to `playbook-resolve-issue`. Route split children
separately. Give disjoint owners or worktrees, and never assign two writers to
one file. Use `playbook-worktree-init` when an owner needs a fresh worktree.
Route dependency upgrades to `playbook-dependency-update`. Pull request opening
belongs to `playbook-opening-a-pr` inside the per-issue flow.

Confirm every accepted issue has an owner, route, and worktree or file scope.
Confirm every rejection has evidence and a closing verdict.

## Phase E: Drain

Call `playbook-resolve-issue` for each accepted issue. Keep a closing ledger with
one row per issue: number, verdict, route, pull request URL or closing comment,
and evidence kind (direct, circumstantial, or not evidence). Mark a row done only
when the live issue state shows it closed or routed with a cited blocker. Never
merge a pull request here. Hand landing to `playbook-shipping` and review or CI
to `playbook-babysit`.

If an owner stalls, stop assigning new work and report the stalled issue and
owner. Resume when the owner returns or the issue returns to the queue.

Reconcile every ledger row against the live issue state and confirm the open
count plus closed count equals the starting snapshot.

## Phase F: Report

Report the starting count, closing ledger, open blockers, upstream-blocked
issues, and follow-ups. Hand multi-day persistence to `playbook-orchestrate` and
pull request queue execution to `playbook-autopilot-full`. Stop when the scope
has no open issue or every remaining issue names a blocker and an owner.

## Outputs

The inventory scope and count, the verdict table with evidence, the splits and
linked children, owners and routes, the closing ledger, remaining blockers, and
the next playbook.
