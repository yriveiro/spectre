# Ripwire

## What this skill is

A leaf of Spectre mode, and the only one that names a tool. One rule: **a
principle whose test can be run should not be asserted.**

Every leaf in this set states a test. Some of those tests have a command that
answers them. When one does, run it, because the answer is a fact and the
assertion is a hypothesis. This skill is the map from principle to command.

It also states the other half, which is the half that keeps the map honest: where
ripwire is wrong, what its silence means, and which moments belong to one of the
sixteen moment-skills ripwire installs rather than to a verb you run by hand.

## The rule

Name the principle. Name the test it states. Name the verb that answers the test.
Run it. Report what it said.

```text
principle-verification: its test is "which claim no longer holds"
verb: ripwire --doc-drift
result: two anchors in README.md no longer resolve
```

Write the leaf name and the verb down, because a step you cannot fail is a step
nobody runs. If no verb answers the test, write `no instrument` and say what
stands in for it. That is a complete answer, and it is more useful than a
principle quoted at something it was never about.

## The search moment

For a code search, call `spectre_search`. It routes the question to the right verb and returns an answer-first page. For plain text, logs, docs prose, fixtures, and lock files, call `ripgrep`. `references/spectre-search.md` lists the call shapes, pagination, and batching.

## The map

Find the row for the principle you are checking in `references/principle-map.md`. The map keys on the test, not the name, and names the verb that answers the test.

Covers: `principle-laziness-protocol` `principle-verification` `principle-evidence`
`principle-make-states-unrepresentable` `principle-boundary-discipline`
`principle-hygiene` `principle-migrate-callers-then-delete-legacy-apis`
`principle-test-behavior-not-implementation` `principle-test-for-truth`
`principle-outcome-oriented-execution` `principle-make-operations-idempotent`
`code-hygiene` `principle-guard-the-context-window` `grammar` `model-router`
`principle-attack-the-premise` `principle-build-the-lever`
`principle-encode-lessons-in-structure` `principle-exhaust-the-design-space`
`principle-experience-first` `principle-fix-root-causes`
`principle-foundational-thinking` `principle-minimize-reader-load`
`principle-model-the-domain` `principle-never-block-on-the-human`
`principle-progressive-disclosure` `principle-prove-it-works`
`principle-redesign-from-first-principles`
`principle-separate-before-serializing-shared-state`
`principle-sequence-verifiable-units` `principle-subtract-before-you-add`
`principle-type-system-discipline` `look-first`

## Before landing edits

Before landing code edits, call `tools.spectre.ripwire` in `execute` to run `--quality-delta --scope` and `--test-gate --json`. A dirty-tree answer opens with a `<verdict>` row (`block`, `warn`, or `pass`). `references/interfaces.md` lists the tool actions, the MCP server, and the CLI flags.

## Where ripwire is wrong

Ripwire reports what the index can see, so a zero is usually a floor, not proof of absence. Read `references/limits.md` before you quote a count, delete a symbol, or trust a zero. That file lists the false-positive classes and the cases where a flag misleads.

## Hand off to the moment-skills

When the moment belongs to one of the sixteen skills ripwire installs, load the routing from `ripwire-router` rather than copying it here. `references/moment-skills.md` names the three worth reading from this side and the seventeenth contributor skill.

## References

Read only the reference the task needs.

| File | Read it when |
| --- | --- |
| `references/spectre-search.md` | You need the `spectre_search` call shapes, pagination, batching, or plain-text rule. |
| `references/principle-map.md` | You have a principle and need its test and the ripwire verb that answers it. |
| `references/interfaces.md` | You need the `tools.spectre.ripwire` actions, the MCP server surface, or CLI-only flags. |
| `references/limits.md` | You need the ways a ripwire answer misleads: zero grades, snapshots, stale binaries, hedges, and approximations. |
| `references/moment-skills.md` | Your task is a ripwire moment-skill, or you are about to route through `ripwire-router`. |

## What this skill is not

- **Not a substitute for the leaf.** It routes to the verb. The judgement about
  what the number means belongs to the principle, and a number with no principle
  attached is a fact nobody acted on.
- **Not a claim that the tools are accurate.** Every row in the map is a place to
  measure, and `references/limits.md` lists the ways the measurement misleads.
- **Not a reason to run ripwire on everything.** The map has thirty-three rows.
  Ten of them answer `none`, and twenty-three name a verb. Running a verb because
  it exists is the same as asserting a principle because it sounds right.
- **Not portable to a machine without ripwire.** This skill names a tool on
  purpose, which the principles themselves are written not to do, because naming
  the instrument is this skill's entire content. If ripwire is not installed,
  every principle still stands and this file is the only thing that stops
  applying.
