# Playbook branch sync

Sync one live branch or worktree onto a moved trunk, resolve conflicts and
semantic drift, and prove the result. Landing stays with `playbook-shipping`.
Review and CI stay with `playbook-babysit`. Opening the pull request stays with
`playbook-opening-a-pr`. You do not create a stack or merge here.

## Start

Open a `todowrite` with one entry per phase before changing a ref or a file.

1. Measure drift
2. Preserve work
3. Sync
4. Reconcile drift
5. Verify
6. Route

## Phase A: Measure drift

Fetch the trunk and read the branch, its upstream ref, and its pull request
base. Record the commits on each side, the merge base, the target trunk ref, and
the tests the branch must keep green.

Run `git rev-list --left-right --count HEAD...origin/main` and confirm the counts
match the divergence you named. Separate dirty files from untracked paths. If
the branch already sits on the trunk and holds no drift, stop and report that
state.

If another session owns the worktree, report the owner and stop.

## Phase B: Preserve work

Protect uncommitted work before any history move. Use `playbook-worktree-init`
when the diff must move to another worktree. Otherwise create a named stash that
includes untracked files, or a `wip:` commit when the user asks for one. Record
the stash name or the commit SHA.

If the chosen sync touches a file held in that stash, stop and report the
collision before you edit the file.

## Phase C: Sync

Choose one policy and state why. Rebase a single branch with private history.
Merge a shared branch whose commits others already pulled. Pass `-X ours` or
`-X theirs` only when the contract names the winning side, and say that rule in
the report. Never pass either option silently.

Resolve every conflict in the files. If a conflict needs a product decision,
stop and ask one precise question. Abort the sync and restore the pre-sync state
when the policy cannot continue.

## Phase D: Reconcile drift

A clean git tree does not prove a correct sync. Read every file that trunk
changed and the branch consumes: callers, types, imports, exports, docs, and
citations. Search for renamed symbols and old signatures. Update the callers,
docs, and citations that trunk moved. Run the probe that covers each changed
surface.

If the sync exposes an unrelated defect, route it to `playbook-bug-fix` and
record it instead of mixing it into this sync.

## Phase E: Verify

Run the branch probe or test command and the project gate. Use
`bun run check` for this repository and confirm the exit code is 0 with no
failing tests. Run `ripwire . --quality-delta` when code changed and read the
verdict. Confirm the branch sits on the target trunk ref and report the final
ahead and behind counts.

If a check fails, stop and report the failing command and output. Repair the
sync once, then report the second failure instead of retrying it.

## Phase F: Route

Report the branch, target trunk ref, policy and reason, conflicts resolved,
drift sweep results, gate result, and final ahead and behind counts. Hand
landing to `playbook-shipping`, review or CI triage to `playbook-babysit`, and
pull request creation or body updates to `playbook-opening-a-pr`.

Push with `--force-with-lease` only when the user asked to update the remote
branch and the policy rewrote history. Never merge, never open a pull request
here, and never rebase another branch in the stack.

## Outputs

The branch and target trunk ref, before and after ahead and behind counts, the
integration policy and reason, preserved stash or commit, conflicts resolved,
drift fixes, gate result, and the next playbook.
