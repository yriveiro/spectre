# Playbook dependency update

Move a dependency family to its target versions and leave the code using the APIs
each new version provides, not the ones that still compile. The target is the
version the prompt names, or the latest stable release when it names none. The
changelog supplies the changes, a probe is the acceptance test, and a tracker
issue is the destination for everything the bump must not fix. `tdd` owns the
red-to-green order. This playbook owns the bump around it.

## Start

1. Pin the target versions
2. Collect the changelogs
3. Classify every change
4. Probe before the edit
5. Bump and verify
6. File what you will not fix
7. Run hygiene and land

## Phase A: Pin the target versions

Read the manifest and lockfile, then run the project's outdated command —
`bun outdated` on a Bun project — and keep its output. Write one row per package
in scope: installed version, target version, and the peer ranges that constrain
it. A family that ships in lockstep (the `effect` packages, a Babel preset and
its plugins) is one row, bumped together: a partial bump leaves a peer graph
half-updated.

The target is the version the prompt names, or the latest stable release when it
names none. A range or major line such as `^4.1.0` resolves to the newest release
it admits. A named version wins over a newer one, so a pin to `4.1.2` stays
`4.1.2`. Take a pre-release only when the prompt names it. When a peer range
blocks the target, stop and report it, then bump the constraining package first.

The row list is the fan-out input, so it is complete before Phase B starts.
Compare the rows against the lockfile and the outdated output: every installed
version matches the lockfile, and every target is the named version or that
package's `latest` entry.

## Phase B: Collect the changelogs

Fan out with `swarm`: one worker per package family, each with its own output
path and a brief naming the package, the installed version, and the target
version. A worker returns only the entries between those versions, quoted, with a
link to the release or `CHANGELOG.md` section. A summary with no quote is
rejected.

Read the migration guide when the release publishes one, and read the docs at the
target tag, not at `main`. Rank each entry by what it does to this repository:
removed export, renamed export, changed default, changed error type, new required
peer, new recommended idiom, deprecation only.

An empty changelog is a failed search, not "no changes": check the release list
for a tag between the two versions. If the changelog is missing, mark that family
unverified and stop it from moving in Phase E.

## Phase C: Classify every change

For each entry, find every call site with `spectre_search` or
`ripwire . --impact=<symbol>`, then write a row: symbol, call sites as
`path:line`, class, probe. The four classes:

- **Mechanical:** a rename or signature reshuffle the migration guide maps one-to-one.
- **Behavioral:** the same call now returns a different value, order, or error.
- **Idiom:** the old API still works but the design moved, and the guide names the replacement.
- **Defect:** the dependency is wrong, or the repository cannot adopt the change safely.

Idiom rows follow the guide. A compatibility shim survives only with a named
reason and a probe. `principle-migrate-callers-then-delete-legacy-apis` owns the
deletion rule. A defect row becomes a Phase F issue, never a silent fix inside
the bump.

## Phase D: Probe before the edit

`principle-evidence` and `principle-verification` own why the probe comes before
the change and what makes it evidence. This phase owns the dependency-specific
gate: every accepted change has a probe that fails on the installed version and
passes on the target. `tdd` owns the order. Behavioral rows get a test, mechanical
rows get a typecheck of the call site, and idiom rows get the guide's example as an
executable check.

When the repository has no mechanism to observe the behavior, building that
mechanism is part of the bump. `principle-build-the-lever` owns the general form.
Here the smallest acceptable lever is a script that calls the API and asserts its
output.

Run the probe against the installed version before the bump. `tdd` owns the rule
that a failure must name the intended behavior, not a missing import.

## Phase E: Bump and verify

Bump one family per commit: manifest and lockfile together, then the call sites
from Phase C. Run the Phase D probes, then the project gate (`bun run check`, or
the command in the manifest), and read the exit status. Delete the old idiom in
the same commit. A parallel old path hides an incomplete migration behind a green
suite.

Resolve red by isolating: revert that family's bump, re-run the gate, and confirm
the failure is gone before touching code. Allow two fix attempts per probe, then
stop and file the row as a Phase F issue. Do not downgrade the dependency to make
the gate green unless the changelog says the target is broken.

Finish the family when its probes pass, the gate is green, and the old API no
longer appears in the diff.

## Phase F: File what you will not fix

Anything outside the bump's scope — a dependency defect, a repository bug the new
version exposed, a migration that needs a design decision — becomes an issue in
the project's tracker before anyone edits around it. Search first with
`tools.spectre.issues({ action: "search", query: "<package> <symbol>", state: "all" })`
and reuse the issue that already names the defect. A duplicate is a failed write.

Read the tracker's labels with `tools.spectre.issues({ action: "labels" })`: one
existing type label and one existing topic label, so issues stay filterable by
kind and by subject. When no topic label fits, say so in the issue instead of
creating label sprawl.

The tool's filing action is for Nocturna findings, so create a generic issue with
the tracker's CLI and the template the repository ships
(`.github/ISSUE_TEMPLATE/` or `.gitlab/issue_templates/`). When the tool refuses
the origin, fall back to `gh issue list --state all --search "<package> <symbol>"`
on GitHub or `glab issue list --search "<package> <symbol>"` on GitLab. When no
template fits, the body carries: package and version range, changelog link,
observed against expected behavior, the failing probe or reproduction, and the
smallest evidence line. The bump branch does not contain the fix. Link the issue
from the change request body.

## Phase G: Run hygiene and land

`code-hygiene` and `principle-hygiene` are mandatory before the branch leaves the
machine, not a review pass after it. Look for what the migration left behind: a
compat wrapper with no caller, a deleted export still re-exported, a flag that
only served the old API, a comment that narrates the bump.

Delete it in a commit of its own, then re-run the gate and the probes: a deletion
that turns the suite red is a live dependency, not dead code.
`playbook-opening-a-pr` owns the commit split and the change request body. The body
names each family, the versions, the changelog entries absorbed, and the probes
that cover them.

## Opt-in release watch

When the user asks to keep watch for a dependency release, create a weekly prompt
automation with a standalone prompt:

```js
await tools.automation.create({
  name: "dependency-watch",
  trigger: { type: "every", every: "1 week" },
  action: {
    type: "prompt",
    prompt: "Read playbook-dependency-update. Run Phase A's outdated check. Report any package with a newer target, or say nothing changed.",
  },
  expires: "in 30 days",
})
```

Set `expires` to the watch window, and delete the automation when the watch ends. The
playbook stays user-invoked by default.

## Outputs

- The version table: package, installed, target, constraint.
- The changelog entries that changed code, each with its link.
- One line per probe: what fails before, what passes after.
- The issues filed, with numbers and labels.
- The hygiene deletions, and the gate result after them.
