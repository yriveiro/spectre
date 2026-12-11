# Playbook Brain

Keep what the code cannot show: which surfaces are one feature, why a decision
was made, what bit someone last month. The brain lives at `.spectre/brain/` as
plain files, diffed and reviewed like everything else. A neuron is an immutable
claim, a synapse is a dated relation with a reason, and neither is ever
rewritten. Only `mnemonic` may write there. A session reads and hands off,
and `mnemonic` asserts and relates. This owns the shape of the task for a
session that only reads.

`ripwire` owns the code as it is: callers, blast radius, history, co-change.
This owns what no index can answer, and the test is one line: would `ripwire`
answer this? A `feature` claim per feature with its sub-points in the body,
never one claim per sub-point. Load this when the question is what the project
already knows, or when a fact landed that the repo does not contain.

## Start

Open a `todowrite` with one entry per phase before touching anything.

1. Recall
2. Assert
3. Relate
4. Retire
5. Delegate
6. Stop

## Phase A: Recall

Recall first, always. One `tools.spectre.brain({action:"recall"})` before
answering a question about this project's history, decisions or gotchas. The
answer arrives as headlines and edges, never bodies: read the one note that
decides the answer, cite it, and carry nothing else into context. A recall that
returns no claims on a cold brain is not a failure. It is the invitation to
assert, and the injected line already says so.

## Phase B: Assert

Assert only what the code cannot show. A why, a gotcha, a lesson, a
constraint. Never re-derivable layout, never a symbol index. The `subject`
paths are what the claim is about, and the tool derives the evidence —
co-change, last touched, churn — because a model cannot type its own evidence.
A claim whose subject does not exist is refused, and rightly: a claim with no
reachable subject is a hallucinated feature.

## Phase C: Relate

Relate when two surfaces are one feature. `subject` carries the paths and the
evidence comes back with the call, so read it before moving on. Evidence that
says the members never co-change and never share a symbol means the grouping
is wrong. Supersede it rather than leaving it. A relation the evidence
contradicts is a guess, and the return value is where the guess is caught.

## Phase D: Retire

Supersede, never edit. Demote, never delete. Both are synapses with a `why`,
and `git log` is the recovery path. A replaced fact is an edge from the old
claim to the new one. A disproven one is an edge with an end. There is no
delete path and no rewrite path, so a retirement you cannot justify in one
sentence is a retirement you do not make.

## Phase E: Delegate

Hand a sweep to `mnemonic`. Seeding, reconciling and pruning are a scan of up
to a few hundred notes. Doing that in the session that asked the question
evicts the question. A session reads and hands off. `mnemonic` asserts and
relates. Spawn it with the scope — seed, reconcile, or prune — and the outcome
word it owes back: cold, seeded, or partial, with the refusals named.

## Phase F: Stop

Stop when `ripwire` is the right instrument. Callers, blast radius, history
and co-change already have a tool, a measurement and a map row, and a neuron
that duplicates them is a second representation that goes stale. The brain is
not a code index. A fact `ripwire` can answer is not a neuron.

## Outputs

What was recalled and which note decided the answer, the claims asserted with
their subjects, the relations drawn with their reasons, and the sweep handed to
`mnemonic` with its scope. Plus the groupings the evidence refuted and what
replaced them, which is the part a reviewer cannot reconstruct. When the reader
asks to inspect neurons and synapses visually, call `tools.spectre.canvas` with
`{ action: "publish", content: { kind: "brain" } }`.
