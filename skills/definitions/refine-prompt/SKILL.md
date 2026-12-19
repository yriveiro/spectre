# Refine prompt

Turn a rough description of a problem or task into a structured prompt another
model can act on without guessing. The input can be one sentence, a paragraph of
notes, or a disorganized list. The output is the same request in clear fields,
with gaps filled from what the model knows about similar work and the best
matching Spectre skills injected.

This skill is general. It applies to coding, writing, analysis, planning,
research, comparison, or any other task. It does not do the task it describes.

## Start

1. Read the request
2. Recognize the task type
3. Fill the gaps with model knowledge
4. Match skills from the catalog
5. Write the structured prompt
6. Verify
7. Hand back

## Phase A: Read the request

Read the description as written. In one sentence, state the goal and the
deliverable: a file change, a document, an answer, a plan, a comparison, or a
decision. Keep every explicit requirement, constraint, and reference. Do not
swap the goal, widen the scope, or drop the user's words where they are already
precise.

When the request names a file, source, command, or version you can access, read
it instead of describing it from memory.

If the request already states a clear goal, inputs, output shape, and quality
bar, return it with light cleanup and say it is ready.

## Phase B: Recognize the task type

Classify what kind of work the description asks for, then pick its template from
`references/templates.md`:

- **Debug:** a defect, crash, failing test, or wrong output.
- **Code change:** a new behaviour, endpoint, flag, or field.
- **Refactor:** the same behaviour with a cleaner structure.
- **Performance:** a slow path, latency, memory, or bundle size.
- **Investigate:** a question about an existing codebase or system.
- **Compare:** two or more options with a decision to make.
- **Write:** a document, message, or rewrite for a known reader.
- **Research:** an explanation or answer from outside the repository.
- **Plan:** an ordered set of steps for a multi-part job.
- **Brainstorm:** a set of options before a choice.

The type tells you which fields a useful prompt usually needs. Use the template
as the starting outline, not a rigid format. When a task spans two types, take
the fields from both templates and keep the overlap once.

## Phase C: Fill the gaps with model knowledge

Check the slots below. A missing slot is a gap. For each gap, use what you know
about similar tasks to fill it with the most likely and useful default, and mark
that default as an assumption.

- **Goal and deliverable:** what must exist after the work.
- **Context:** the situation, audience, artifact, and why the task matters.
- **Inputs:** files, links, data, examples, versions, and references.
- **Requirements:** numbered outcomes the result must satisfy.
- **Constraints and non-goals:** tools, formats, limits, and what stays out.
- **Output:** the shape, length, language, and destination.
- **Done when:** the check or condition that makes the result acceptable.

Fill a gap when the default will very likely hold for this kind of task, or when
the user can easily correct a wrong default. Examples: add acceptance checks to
a code task, a structure to a planning request, and a length plus audience to a
writing request. State each filled value as an assumption so the user can accept
or change it.

Never present private facts as known: a name, number, path, deadline, secret, or
decision only the user holds stays an open question. Ask a question when a
missing answer changes the deliverable and no default can recover it. One
question is enough to unblock. Otherwise choose the best default and continue.

Avoid overfilling. A small task gets a short prompt with the slots it needs, not
every heading in the template.

## Phase D: Match skills from the catalog

When the Spectre skill catalog is available, query it with the task type and the
core requirements before you draft:

```js
const found = await tools.spectre.skills({ query: "<task type and requirements>" })
```

Read the returned `items` and pick at most three skills whose descriptions cover
a stated requirement. Prefer a playbook for a multi-step job and a leaf for a
single check. Drop a match that only shares words with the request. Copy each id
exactly from the answer and never write an id from memory.

Put the picks in the prompt's `# Skills` section as
`- skill({ id: "<id>" }) — <the requirement it covers>`, marked for use when the
Spectre plugin is available. When no returned skill covers the work, omit the
section and say no catalog match fits. When the tool is unavailable, omit the
section and name that in the hand-back.

## Phase E: Write the structured prompt

Start from the template for the task type in `references/templates.md`. Fill its
sections with the user's facts, the filled gaps, and the picks from Phase D.
Omit a section that has nothing to say. Keep the heading order from the template.

Rewrite the request in the user's language and keep their intent. Apply these
rules to every template:

- Keep one requirement per line and make each requirement testable.
- Replace a vague word such as "better", "clean", "fast", or "handle it" with
  the concrete condition that shows it for this task. "Handle errors" becomes
  "rejects empty input with a 400 response". If no such condition exists, turn
  the word into an assumption or a question.
- Name the actor, the object, and the action: "the parser returns 404 for an
  unknown id", not "handle the case".
- Give each sentence one reading. Keep "only" and "at least" beside the word
  they change, replace pronouns with the noun, and write "both" or "either"
  instead of "and/or".
- Add an example or a pattern only when it makes the expected output clearer.
- Keep what the user said. Remove only noise, repetition, and ambiguity.

## Phase F: Verify

Each line can come out false against the refined prompt:

- The prompt uses the template for the task type, with no empty section.
- The goal and deliverable are clear in one sentence.
- Every explicit requirement, constraint, and reference from the original
  survives.
- Every gap is either a marked assumption, a sensible default, or an open
  question. Do not invent a private fact.
- Every injected skill id came from the catalog answer and covers a stated
  requirement.
- No requirement has two readings and no vague word survives without a concrete
  condition.
- A model with no access to this conversation knows the inputs, output shape,
  and the condition for done.
- The prompt is not padded with sections the task does not need.
- The rewrite adds no scope the user did not ask for.

If a line fails, fix the prompt and run this list once more. If the flaw stays,
report the failing line instead of shipping the prompt.

## Outputs

The structured prompt in one fenced block, including its `# Skills` section when
a skill matched. Below it: the assumptions numbered as in the prompt, the open
questions if any, and one line naming what changed. When a missing answer blocks
the task, state the question first and stop before the rewrite.
