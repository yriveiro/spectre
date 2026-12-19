# Playbook Brain

Keep what the code cannot show: which surfaces are one feature, why a decision
was made, what bit someone last month. The brain lives at `.spectre/brain/` as
plain files, diffed and reviewed like everything else. A neuron is an immutable
claim, a synapse is a dated relation with a reason, and neither is ever
rewritten. Only `mnemonic` may write there. A session reads and routes write work
to `mnemonic`.

`ripwire` owns the code as it is: callers, blast radius, history, co-change.
This owns what no index can answer. Load it when the question is what the
project already knows, or when a fact landed that the repo does not contain.

## Start

Open a `todowrite` with one entry per phase before touching the brain.

1. Recall
2. Delegate
3. Stop

## Phase A: Recall

Recall first. Call `tools.spectre.brain({ action: "recall" })` before answering
a question about this project's history, decisions, or gotchas. The answer
arrives as headlines and edges, never bodies: read the one note that decides the
answer, cite it, and carry nothing else into context. A recall that returns no
claims on a cold brain is not a failure. It is the invitation to delegate a
seed.

Run `tools.spectre.brain({ action: "status" })` and confirm totals and anomalies
match the notes you rely on. If recall fails or returns an unreadable note, stop
and report the failing query.

## Phase B: Delegate

A session does not assert, relate, supersede, or demote. Those write actions
need a `mnemonic` session. Spawn `mnemonic` with the scope — seed, reconcile, or
prune — and the outcome word it owes back: cold, seeded, or partial. Give it the
claims and subjects in the brief:

- New claims: kind, subject paths, and a one-sentence claim. The tool derives
  evidence from git.
- Relations: the two surfaces and the reason they are one feature.
- Retirements: supersede or demote with a dated reason.

Stop when `ripwire` is the right instrument. Callers, blast radius, history, and
co-change already have a tool, a measurement, and a map row. The brain is not a
code index. A fact `ripwire` can answer is not a neuron.

Read the returned `mnemonic` report and confirm each request names its scope and
outcome. If the agent refuses a write for lack of a mnemonic session, stop and
route the write to `mnemonic` instead of retrying.

## Phase C: Stop

Stop when the recall answers the question or the write handoff has an owner and
scope. Report what was recalled and which note decided the answer, the handoff
scope and outcome, and any gap `mnemonic` left. When the reader asks to inspect
neurons and synapses visually, call `tools.spectre.canvas` with
`{ action: "publish", content: { kind: "brain" } }`.

## Outputs

What was recalled and which note decided the answer, the write handoff with its
scope and outcome word, any gap, and the visual canvas request when asked.
