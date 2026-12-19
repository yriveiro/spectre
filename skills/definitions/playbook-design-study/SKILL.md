# Playbook design study

Research an open architecture or platform question to an evidenced design and a
ranked task list. The report or canvas is the deliverable. You do not edit
production source, cut a branch, or open a pull request here.

This sits beside `playbook-investigation`, which answers one read-only question,
`playbook-multi-phase-plan`, which writes a phased plan, `playbook-prototype`,
which settles one decision in a throwaway artifact, and `playbook-feature`,
which starts after the shape settles.

## Start

Open a `todowrite` with one entry per phase before reading anything.

1. Frame
2. Ground
3. Probe
4. Compare
5. Publish
6. Route

## Phase A: Frame

Write the decision as one sentence with a success test. Name the surface: a
subsystem, an upstream version range, a platform contract, or a set of rival
designs. State what would make the design wrong.

If the question is one read-only answer about this tree, route to
`playbook-investigation`. If the shape is settled and the work is a change, route
to `playbook-feature` or `playbook-bug-fix`. If one throwaway experiment settles
the fork, route to `playbook-prototype`. If the work spans several pull requests
with a known order, route to `playbook-multi-phase-plan`.

Verification: state the acceptance test as one command or observable result the
report must satisfy.

## Phase B: Ground

Collect evidence from the repository and from outside it. Read the code, git
history, pull requests, upstream release notes, specifications, papers, and
public examples. Use `ripwire.explore`, `how`, and `tools.spectre.history` for
the tree. Use `webfetch` and `websearch` for upstream sources.

Tag every load-bearing claim as direct, circumstantial, or not evidence, the way
`principle-evidence` defines those words. Cite each source with a repository
path and line, a commit or version, or a URL. List the constraints and invariants
the design must keep.

If a cited path or version does not resolve, stop and correct the citation before
Phase C. Do not build a design on a source you did not read.

## Phase C: Probe

Turn each assumption that could sink the design into a probe. A probe is the
smallest command, script, typecheck, benchmark, screenshot, or test that returns
an observable result. Record the exact command and the observed result beside
the claim.

Use `architect` for the module and type shape, `arena` for competing designs, and
`swarm` only for independent evidence slices. Use `playbook-eval` when the study
compares candidate prompts or skills. Use `playbook-prototype` for an empirical
fork, and call its scratch path rather than copying its build.

If a probe contradicts the design, stop and report the failed claim before Phase
E. Mark a probe that cannot run as unproven and name the next check that would
settle it.

## Phase D: Compare

When two or more designs survive, give every option the same contract and
compare them in one table: option, cost, constraints, ruled-out cases, and
verdict. A single option needs a stated reason, such as an existing contract or
an absent alternative.

Record the rejected options and why they lost. Keep the design to the smallest
shape that satisfies the success test.

## Phase E: Publish

Publish the design as a canvas report, or write a Markdown report at the path
the user names. Lead with the decision and the success test. Then list the
evidence with its kind, the probes and results, the alternatives, the risks, the
open questions, and a ranked task list. Each task names a concrete outcome and
the check that proves it.

Run `tools.spectre.prose({ targets: ["<report path>"] })` on a disk report and
confirm the `hard` count is zero. Read the rendered canvas or report back and
confirm every task has an acceptance check and every evidence row cites a source.

If an evidence row has no source or a task has no check, repair the report before
Phase F and report the gap.

## Phase F: Route

Present the report path or canvas id and the ranked tasks. Hand one task to
`playbook-bug-fix`, `playbook-feature`, or `playbook-resolve-issue`. Hand a
multi-pull-request programme with an order to `playbook-multi-phase-plan`. Hand
a new issue to `playbook-nocturna-issues` only when the user asks to file it.

Stop without editing production files. State what remains unproven and which
playbook owns the next step.

## Outputs

The decision and success test, the evidence rows with their kind, the probes and
observed results, the rejected alternatives, the open questions, the report path
or canvas id, the ranked tasks with acceptance checks, the Phase E result, and
the next playbook.
