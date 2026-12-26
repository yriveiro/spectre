# Playbook Resolve Issue

An issue is a claim from someone else: a symptom, a proposed fix, and a
reporter's theory of the cause, none of it proven against this tree. This
playbook verifies the claim, checks whether the installed or target dependency
already solved it, chooses the route, and hands the actual change to
`playbook-bug-fix`, `playbook-feature`, or `playbook-dependency-update`. It owns
intake, the capability verdict, the stack profile, and the close-out ledger, so
one branch closes one issue with evidence.

## Start

Open a `todowrite` with one entry per phase before touching anything.

1. Intake
2. Reproduce
3. Capability
4. Route, scope, stack profile
5. Design and blast radius
6. Build and prove
7. Hygiene, ship, close

## Phase A: Intake

Read the issue body, every comment, the labels, and the linked pull requests and
commits with `tools.spectre.issues({ action: "view", number })` when the issue
API is available. Search for duplicates first with
`tools.spectre.issues({ action: "search", query, state: "all" })`, or
`gh issue list --search` when the tool has no index.

Restate the issue as six fields: the surface, the version, the observed
behavior, the expected behavior, the acceptance criteria, and the close
condition. The fix the reporter proposed is a hypothesis, not a specification.
When the issue names a file, symbol, or stack trace, seed the reading with
`tools.spectre.history` and `ripwire . --from-trace`.

Verification: confirm the restatement names the acceptance surface, the close
condition, and the reproduction output to expect.

If the restatement is ambiguous or a field is missing, ask one precise question
or hand the issue to `playbook-investigation`. Do not fill the gap with an
invented requirement.

## Phase B: Reproduce

Run the exact reproduction on current `HEAD` on the surface the issue names, in a
scratch worktree or throwaway directory. If the issue names a version, run that
version too. Keep the command so it can run before and after the fix.

If it does not reproduce on the first attempt, do not close the issue. Check
`git log -S`, `tools.spectre.history`, and the release notes first. An issue
already fixed upstream closes with the commit or changelog URL plus a passing
reproduction on `HEAD`. A cannot-reproduce close needs every recorded attempt
and one precise question, and Phase D owns that decision. For a feature request,
write the smallest failing script or test that demonstrates the missing
capability.

Verification: run the reproduction command and confirm the failing output is
captured verbatim, or document the non-reproduction with every attempt recorded.

If it will not fire after a faithful attempt, stop and name the missing surface.
Do not diagnose from the issue text, and do not hand a defective repro forward.

## Phase C: Capability

Run the `swarm` only when the failure surface touches a dependency or the fix may
need a bump. Otherwise record "no dependency in scope" and skip it with a reason.
Scope one worker per dependency family, read from the imports, the stack, and
`bun.lock`. A single family is one worker, not a ceremony.

Each worker gets the installed version from the lockfile, the target version, the
exact failure, the changelog range, its own output path, and the return format.
It returns quoted changelog entries with links, whether the changelog names the
failure or the target fixes it, the new APIs that replace the local workaround,
and a probe sketch.

Aggregate the capability matrix with one verdict per row: `fixed-at-current`,
`fixed-by-upgrade`, `enabled-by-upgrade`, `still-absent`, `regression-risk`, or
`unknown`. Label each row `direct`, `circumstantial`, or `not evidence`. A row
that changes the route must be direct. A release note is a lead. A probe on
installed versus target is evidence. `principle-evidence` owns the oracle and
`principle-verification` owns the receipt. For Effect, `effect-gh` is the map and
the installed `node_modules/effect/dist/*.d.ts` at the pin is the law. Reject a
worker that quotes `main` as installed behaviour.

Verification: read the capability matrix and confirm every route-changing row
cites a probe on installed versus target, and each `unknown` names its next
probe.

If a verdict stays `unknown` after its probe, stop and run a time-boxed prototype
or ask the reporter. Do not guess a version.

## Phase D: Route, scope, stack profile

Choose the route from the verdict: `playbook-bug-fix` plus `tdd` for a
reproducible defect, `playbook-feature` for a missing capability,
`playbook-dependency-update` when the dependency is the fix, and
`playbook-investigation` when the question is still unclear. Close with evidence,
no branch, for already-fixed, duplicate, not-a-defect, or cannot-reproduce.

Call `tools.spectre.stackProfile({ paths })` with the files the issue touches and
put the result's `rows` in the contract as `stack`. Each row names `skill`,
`principles`, `oracle`, and `confidence`. If `rows` is empty, write
`stack: unknown` and let Phase F fall back to `typescript-best-practices` plus the
general principles. If `problems` is non-empty, report it: a failed read is not a
clean profile.

Write the contract: issue link, claim, reproduction, capability verdict, in-scope
and out-of-scope paths, acceptance command, constraints, and the arena decision.
Split an issue that names unrelated defects. One branch closes one issue.

Verification: confirm the contract names the acceptance command and the
reproduction output a subagent can execute without the issue thread.

If the route or the scope is genuinely ambiguous, stop and ask one precise
question rather than starting a branch on a guess.

## Phase E: Design and blast radius

One clear target: skip `arena` with a stated reason and run `architect` if the
change crosses a function or module boundary. Two or more honest shapes: run
`arena`, giving every candidate the same contract, the failing reproduction, and
the stack profile. They return a plan, not the branch.

After the pick, run `blast-radius` on the chosen symbols and types. Record the one
fact the design is safe because of and the cheapest proof of it. High blast means
a public API, serialized format, database column, shared type, config key,
feature flag, or cross-module contract. Run `blast-radius` at design time for
those. For a small local change, run it on the diff in Phase G instead.
`interrogate` reviews the plan or the diff for correctness and structural fit.
It does not replace `blast-radius`, and a green interrogate verdict is not a
blast radius.

Verification: run `ripwire . --impact=<sym>` and confirm the blast radius output
lists every consumer before writing code.

If the safety fact is `unproven` at the gate, return to design or take it to
`playbook-prototype`. Do not write code on an unproven fact.

## Phase F: Build and prove

Load every `rows[].skill` from the contract with `skill({ id })` and apply every
`rows[].principles` leaf. If the profile names `effect-best-practices`, load it.
If it names only SolidJS, do not load Effect. A mixed diff loads both. The stack
skill's preload is the version oracle: for Effect, read the installed declaration
before writing the call.

Load the routed playbook and, when the route names it, `tdd`. Keep one owner for
the branch. Delegate
with `tools.spectre.routing`, passing `profile.agent` and `profile.model.ref`.
Never write a model id by hand. If the matrix says the fix needs a bump, land the
bump first through `playbook-dependency-update`, or as a stacked prerequisite. Do
not hide a bump inside the issue fix.

Verification: run the reproduction and the project gate, confirm the
same-surface failing-then-passing output, and read the diff.

If the probe fails a second time, stop, revert the failed attempt, and re-read the
safety fact. Two attempts per probe is the cap.

## Phase G: Hygiene, ship, close

Run `code-hygiene` on the diff and `principle-hygiene` on the touched files.
Delete the workaround the fix replaces, stale comments, compat wrappers with no
caller, temp files, debug prints, and widened ignores. Re-run `blast-radius` only
if the diff added or removed a symbol or type.

Run `bun run check`, `ripwire . --quality-delta`, and
`ripwire . --test-gate=<paths> --json`, and prove the fix on the real surface.
`principle-prove-it-works` owns that surface. Open the pull request with
`tools.spectre.pr` and `closes: [n]`. The body carries the claim, root cause,
capability verdict, fix, verification, and scope. Never shell out to the GitHub
CLI to open it.

Close ledger: the PR body is the source of truth and the issue gets one line
linking it. A close without a PR puts the ledger in an issue comment. Do the
close-out through `tools.spectre.issues`: `edit` checks checklist items or
replaces the body, `comment` posts the ledger, `close` closes with an optional
comment and reason, and `project` sets a single-select board field. Do not write
a throwaway script for these calls. Label each row `direct`, `circumstantial`,
or `not evidence`. `principle-evidence` binds the close. A stacked child PR's
`Fixes #N` is inert until a default-branch PR merges.

Verification: confirm the PR URL and read the failing and passing evidence plus
the issue state.

If the gate fails, stop and name the failing check. Do not widen an ignore to pass
it.

## Outputs

What was broken or missing, the capability verdict, the route, the stack profile,
the chosen design and the rejected alternatives, the failing-then-passing
evidence, the hygiene deletions, the PR URL and issue state, and the follow-ups
filed.
