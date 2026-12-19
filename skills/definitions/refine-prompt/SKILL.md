# Refine prompt

Rewrite a rough request into a prompt another agent can execute without guessing.
A refined prompt names its outcome, inputs, constraints, and the check that
proves the result, and it separates what the caller said from what the rewrite
added.

This is the `spectre-mode` contract applied to the prompt itself: a guess never
takes the present tense. A gap becomes a labelled assumption or a question, never
a silent fact. `technical-writing` owns the prose of a finished document and
`grammar` owns the sentence. This file owns the slots a prompt must fill and the
readings it must remove. It does not do the work the prompt describes.

## Start

1. Fix the target and outcome
2. List gaps and double readings
3. Decide each gap
4. Rewrite
5. Verify
6. Hand back

## Phase A: Fix the target and outcome

Read the prompt as written and name the deliverable and the executor. A prompt
for a coding agent names the repository or path, the target files or symbols
when known, and the output the caller receives. Do not invent any of them.

When the prompt names a path, symbol, command, or version, read it at source
before writing it back: `spectre_search` for code, `tools.spectre.history` for
why the code has its shape. A rewrite that guesses a path or flag replaces one
ambiguity with a false fact.

If the prompt already fills these slots and has one reading, return it unchanged
and name the checks it satisfies. Adding sections to look thorough is scope the
caller did not ask for.

## Phase B: List gaps and double readings

Check the slots below against the prompt. An empty slot is a gap. A sentence
with two readings is a double reading. Keep the exact words of each and write
the candidate meanings beside it.

- **Outcome:** what is different when the work lands, stated as a result that
  can come out false.
- **Targets:** repository, paths, symbols, versions, and the executor.
- **Inputs:** the data, examples, references, or commands the executor starts
  from.
- **Constraints:** tools, versions, conventions, limits, and must-nots.
- **Scope edges:** what is out, so the executor does not widen the task.
- **Acceptance:** the check that proves the outcome: a command, a test, a
  number, a diff.
- **Output:** the shape, destination, and length the executor returns.
- **When blocked:** what the executor does on an unclear or missing input.

## Phase C: Decide each gap

Take the first move that applies to each gap.

1. **Derivable and verified.** The answer is in the prompt, the repository, the
   caller's earlier words, or a file read at source. Fill it as a fact and name
   the source in one clause where the executor needs it.
2. **Safe default.** Two readings lead to the same work, or being wrong is cheap
   to reverse. Write the reading into the prompt and record it under
   `Assumptions` with one line saying why it is safe.
3. **Material ambiguity.** Two readings produce different work, and the wrong
   guess wastes a run. Ask one question that puts both readings to the caller,
   then stop. Do not pick one.

Never invent an input, path, version, constraint, or acceptance check to make
the prompt look complete. If a second gap blocks too, keep it as an open
question instead of stacking questions.

## Phase D: Rewrite

Write the prompt in the caller's language. Keep their words where they already
say the thing precisely, cut repetition, and give each requirement one line.
Drop a section the prompt does not need rather than filling it with filler.

```markdown
# Goal
<the result, one sentence>

# Inputs
<paths, versions, references, data>

# Requirements
1. <one testable requirement>

# Constraints and non-goals
- <limit or thing that is out>

# Acceptance
<the command or check that can come out false>

# Output
<format, destination, length>

# If blocked
Ask one question with the candidate readings; do not guess.

# Assumptions
- Assumption 1: <what this prompt fills in and why it is safe>
```

Rules for the rewrite:

- Aim each requirement at an outcome the executor can verify, not an action
  that can be completed in name only.
- Replace a vague word such as "better", "clean", "robust", "fast", "handle
  it", or "improve" with a measurable condition or a named target. When no
  condition exists, the word becomes an open question.
- Name the actor and the object: "the endpoint returns 404 for a deleted id",
  not "handle the case".
- Give each requirement one reading. Keep `only` and `at least` beside the word
  they change, repeat the noun instead of `it`, `this`, or `they`, and replace
  `and/or` with `both` or `either`.
- State the executor's freedom: what it may choose and what it must not decide.
- Keep the task undone. The prompt is the deliverable.

## Phase E: Verify

Each line can come out false against the rewritten prompt:

- Every gap from Phase B is filled from a source, labelled an assumption, or
  listed as an open question.
- Every path, symbol, command, and version was read at source or is labelled
  unverified in the same sentence.
- No requirement has two readings, and no vague adjective survives without a
  measurable test.
- The acceptance check fails unless the outcome holds, and passes when it holds.
- An executor with no memory of this conversation knows the first action, the
  inputs, the output shape, and what to do when blocked.
- The rewrite drops nothing from the original prompt and adds no scope the
  caller did not ask for.

If a line fails, fix the prompt and run this list once more. If it still fails,
report the failing line instead of shipping the prompt.

## Outputs

The refined prompt in one fenced block, then the assumptions numbered as in the
prompt, the open questions if any, and one line naming the gap the rewrite
filled or the reading it removed. When a question still blocks, lead with it
and stop before the rewrite.
