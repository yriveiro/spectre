# model-router

Read the task, ask the resolver for a model, spend the ref it returns, and say what you chose.

## The four steps

1. **Evaluate.** Read the task and state what it asks for. Do this before you look at any profile. State how much reading it needs, how much judgement it needs, and what a wrong answer would cost. One or two sentences are enough.
2. **Ask.** Call `tools.spectre.routing({ task: "<the task>" })`. The `task` is the statement the judge reads. The tool reads `spectre.json` from the directory of the session, or `spectre.jsonc` when that is the file there. It merges the global file with the project file and resolves every profile against the live catalogue. A session that moved into a worktree reads that worktree's file on the next call.
3. **Choose.** Read `judge` first. When it is `used`, take the row it names. `skipped` appears only when the call names a profile, so take that row. A missing task, a missing profile, a judge failure, or a task no profile fits fails closed with an error. The profile states the thinking it needs, or pins a model. The resolver turns that into one model. You do not pick a rung.
4. **Spawn.** Call `subagent` with `agent: profile.agent` and `model: profile.model.ref`, copied exactly, variant included. Every new subagent spawn must have an attached routed profile: the `resolved` answer recorded a pending choice for the selected profile, and the guard requires a non-empty `model` plus a pending choice matching that exact `agent` and `model.ref`. One answer attaches its primary ref and optional `crosscheck.ref`, each claimable once by a matching spawn; a missing model, missing choice, mismatch, or reused side fails closed. The `mechanical`, `search`, and `worker` profiles default to `operator`, and higher profiles default to `spectre`. Then say the choice in one line.

If your evaluation already settled on a profile, pass its name: `routing({ profile: "refactor" })` returns only that row and puts the name in `asked`. A named profile is the decision, so the tool does not ask the judge, and `judge.status` is `skipped`. A named-profile answer records its selected row as the pending choice. A skipped judge without a named profile attaches no choice, so call `routing` again with a profile name or a task before spawning. A profile name the config does not define fails closed and names the missing definition. Every routing call names a task or a profile, and each new call replaces or clears the caller session's pending choice.

You need no permission. In the ordinary case there is no follow-up question. You choose the model before the work starts, not the spawned agent. The one exception is `setup`, where the user answers once.

## The judge

The judge answers one question: which profile a task belongs to. It names a profile, and a probability when its arm reports one, but never a model. The resolver still picks the model. The judge cannot widen the allowlist or change a pin. When the config names no judge, or names no explicit `judge.model`, the active session LLM answers. An explicit `judge.model` pin uses the decision transport.

Read `judge` on a `resolved` answer:

```text
judge: { status: "used", profile: "worker", confidence: 0.82 }
judge: { status: "skipped", reason: "The call names a profile, so the choice is already made." }
```

- **`used`.** The judge chose, and the tool attached that row's pending choice. Take the row whose `name` is `judge.profile`, and spend it. `confidence` is the probability the judge reported, when its arm reports one. Say the number beside the choice when it is there.
- **`skipped`.** The call named a profile, and the tool attached that named row's pending choice. Take that row. A skipped judge without a named profile attaches no choice; call `routing` again with a profile or task before spawning.

The judge fails closed. A task the judge answers with `none` or with no configured profile is unroutable, and the tool returns an unroutable-task error. A host failure, timeout, malformed answer, or invalid judge model returns a judge-failure error. A config with no profile `match` text is a configuration problem. Do not pick a profile from the `match` lines yourself when the tool fails, and do not call the tool again for a judge answer.

## When nobody knows, play safe

A probability below the threshold means the judge does not know which profile this is. Not knowing is a reason to spend **more**, not less. The tool asks for that profile one effort step higher and sets `judge.escalated` to `true`. `judge.effort` names the effort it used. The resolver resolves the profile again at the higher effort, so the row can name a different model. At the top rung there is nothing above, so the row stays at its own effort. A name the effort order cannot rank has no step above it, so that row stays too.

The judge's other readings come with it in `judge.alternatives`, best first. They are the second readings of the same task, not mistakes. When the judge was unsure, look at the rows you can see. If one fits your own evaluation better, take it and say so in one line. The routing call attached only the selected profile, so call `routing({ profile: "<that name>" })` to attach that row before spawning. When nothing fits better, spend the escalated row.

The session LLM judge reports no confidence, so the policy does not escalate its choice. When the task is too unclear for the judge, it answers `none` and the tool fails closed as an unroutable task. Restate the task so it names a kind of work, or name a configured profile directly.

## What a profile is for

A profile has two prose fields, and only one of them routes.

- `match` is the routing surface. It names the moment the profile is for, with the nouns a prompt would carry, and one exclusion. Match the task against this line. A profile with no `match` line is invisible to the judge, so you can take it only by name.
- `why` is the rationale, for the human who wrote the config. The resolver never reads it. A `why` line that sounds like a better fit than `match` is not a reason to pick that profile.

A profile states an `effort`, a pinned `model`, or both. The pin wins. The resolver spends the first pinned alias the session can use. Without a pin, the resolver reads the `priority` order and the catalogue. It takes the first allowed model that meets the requirement and records the rung it used. Do not second-guess the rung. The ref that came back is the answer.

A profile may also ask for a second opinion. Its `crosscheck` field names the effort for that opinion, and the profile's own effort applies when it names none. The field may also name a `model`. That pin wins over the fallback list, the family rule and the effort, the same precedence a profile's own `model` pin has.

Without a pin, the top-level `crosscheck` list names the models that may serve it, in fallback order, and the resolver reads that list in order. It skips a model when any of these is true:

- The model is not in the allowlist.
- The model is the primary.
- The model has no known family.
- The model has the same family as the primary.
- The model does not meet the effort.

The first remaining model is the second opinion. An absent list makes every allowed model a candidate. An empty list means no second opinion.

## The evaluation is about the task, not about difficulty

"Difficult" is a feeling, and it drifts toward whatever sounds most serious. Look at what is in front of you instead. How many files or symbols does the task name? Does the answer have to be right, or only reported? What would a wrong answer cost? Running a command and reading its log is not the work of understanding a subsystem, however serious the wording.

Say the evaluation out loud before you call. If you cannot state it in a line, you do not yet know what the task is, and a guess spends the wrong model.

## A literature or research task takes the better model

A literature, citation, or research task does not go on the cheap profile. A cheap model can return a clean, tidy bibliography whose references do not resolve, or resolve to a different paper. Nothing in the text looks wrong, so a human reading the answer cannot catch it. This is the one task where the cheap model is the wrong model, and it holds however simple the request reads.

## The model string is a closed list

`tools.spectre.routing` returns a ref checked against the live catalogue. **Use it exactly as returned**, variant suffix included.

Never write a model id from memory, assemble one from a provider, or guess a variant. If nothing in the configured list fits the task, say so and ask. Spectre enforces the configured `spectre.json` allowlist at the `subagent` boundary on new spawns. It also requires the attached routed profile. A spawn without a non-empty `model`, a pending choice, or an exact agent and ref match fails closed.

The order is `priority` in the config, never the order the `models` object happens to have. The top-level `crosscheck` list sets the fallback order for a second opinion. Call `tools.spectre.routing({ task: "<the task>" })` to route a task, or name a configured profile. The `models` and `crosscheck` arrays on a `resolved` answer carry both orders, with the catalogue facts behind each model.

## How to read the four answers

1. **`resolved`.** The `profiles` are the routing table. Read `judge`: `used` names the profile to take, and a named-profile call's `skipped` names the profile in `asked`. The tool attaches that selected row as the pending choice: `judge.profile` when `used`, or `input.profile` when the call named one. Then spawn on that row's `model.ref`. A `skipped` judge without a named profile attaches no choice; call `routing` again with a profile or task before spawning. The answer also carries the allowlist and crosscheck orders, `sources`, `asked`, `judge`, and optional `warnings`. When no `spectre.json` exists, or when no configured model is usable here, the tool falls back to the main session model. That fallback turns `crosscheck` off and reports a warning in `warnings`. `references/answer-shape.md` gives every field.
2. **`setup`.** The project has no config file, the merged config states no models, profiles, or `setup` marker, and no usable session model resolves. The answer carries `provider`, the starter `models`, and the starter `profiles`. Show the default to the user, and ask once whether to start from it. If yes, call `routing({ setup: "accepted" })` to write the starter set, then call `routing` again with a profile or task to attach a choice before spawning; the setup answer's skipped judge attaches none. If no, call `routing({ setup: "declined" })`; no routed profile is attached, so the guard refuses a subagent spawn in that repository. Do not write `spectre.json` by hand.
3. **`declined`.** The user said no before, and `source` names the file that holds that answer. Do not ask again. No routed profile is attached here, so the guard refuses a subagent spawn without a pending choice. Say once that this repository routes on no model. If the user wants routing later, they remove the `setup` key from that file.
4. **`problems`.** The config is there and wrong. `problems` lists every mistake, one per line, and each line names the key. Quote the lines, say routing is misconfigured, then ask whether to continue on the current model. When the models and the priority order are valid, the answer carries `models`. It carries `crosscheck` too when the crosscheck list is valid. Read the order while you fix the profile. Do **not** fall back to a model you remember, and do not retry with a different string.

`model` is optional in the `subagent` tool schema, but a new spawn without a non-empty model ref and a matching pending routed choice fails closed. A resume may omit `model` and keeps the child's attached routed profile.

## A correction is a follow-up, not a new child

Every `subagent` call returns a `sessionID`. Keep it. A result you reject, a
defect you find, and a challenge you accept are all follow-ups on that child:
call `subagent` again with the `sessionID`, name the defect, and omit `model`
so the child keeps the model the profile chose and its attached routed profile.
A follow-up does not call `tools.spectre.routing` again. Switch the model or
agent only when that is the defect, and say why: call `tools.spectre.routing`
for the replacement, then pass its `agent` and exact `model.ref` with the
`sessionID`; switching needs a newly claimed pending choice matching that agent
and ref, and an agent switch without a model/route fails closed. The new
attachment records the prior one in history.

Spawn a new child only when the child's context is the defect, the work is a
new unit, or the session is gone.

The crosscheck is the worked case. One routing answer attaches its primary ref
and its `crosscheck.ref`, each claimable once by a matching spawn. Run the
primary on the primary ref, keep its `sessionID`, and run the reviewer as a
review of that result on the crosscheck ref. Keep the reviewer's `sessionID`
too. You are the judge, and a different opinion is not a challenge.

1. A challenge with evidence you accept: continue the primary with its
   `sessionID`, give it the evidence, and ask for a revised result and what
   changed. Do not run the whole task again.
2. A challenge too vague to judge: continue the reviewer with its `sessionID`
   once, and ask for the source and line. If the evidence still does not come,
   reject the challenge.
3. No accepted challenge: the primary result stands.

One revision round ends the review. Say the outcome in one line: the profile,
both refs, and the challenges you accepted. The `judge` field in the routing
answer is the profile classifier and does not review results. The reviewer
prompt and the full path are in `references/routing-flow.md`.

## Split the task, do not only delegate

A task that spans several kinds of work is usually three tasks. Evaluate each part on its own, then route and spawn each part separately, in sequence, in parallel where they do not depend on each other. Each routing call replaces the caller session's pending choice, so spawn the row it attached before calling routing again:

```text
const find = await tools.spectre.routing({ task: "find the call sites" })
const findRow = find.profiles.find((p) => p.name === find.judge.profile)
await subagent({ agent: findRow.agent, prompt: "find the call sites", model: findRow.model.ref })

const change = await tools.spectre.routing({ task: "choose the change" })
const changeRow = change.profiles.find((p) => p.name === change.judge.profile)
await subagent({ agent: changeRow.agent, prompt: "choose the change", model: changeRow.model.ref })
```

Take the row named by `judge.profile` from each answer. If the judge answer was a named profile, take that row. A cheap profile is good at the mechanical parts: grep, read, run, and report. Spending the expensive profile on that is waste. Spending the cheap one on the judgement is the failure above. Split the task when the parts differ, and both parts get the model they need.

## Delegate bounded slices to operator

Keep 1-2 file reads, a single `spectre_search`, 1-2 file edits, framing, tradeoffs, integration, and final acceptance inline without `model-router`.

Delegate bounded work to `operator` profiles:

- `mechanical`: test suites, builds, typechecks, and log-heavy commands.
- `search`: call-site discovery, blast-radius sweeps, and unfamiliar code across `>=3` files.
- `worker`: generic execution that is not mechanical, search, or a refactor.

A refactor is not operator work. Route restructures (rename, move, extract, split, consolidate, reorganize, port) through the `refactor` profile with `routing({ task: "<the refactor brief>" })` or `routing({ profile: "refactor" })`. Then spawn `agent: profile.agent` (`spectre`) with `model: profile.model.ref`. Never name `worker` for a refactor.

Include four fields in every `operator` brief:

1. **Scope:** exact files or globs the child may read or edit.
2. **Invariants:** contract rules and constraints the edit must keep.
3. **Verification:** the exact command the child must run before reporting.
4. **Stop boundary:** when to halt and emit `STATUS: ESCALATE`.

`operator` finishes with `STATUS: DONE` (`TOUCHED:`, `VERIFIED:`, `OUTCOME:`) or `STATUS: ESCALATE`.

## Handling an operator escalation

When `operator` returns `STATUS: ESCALATE`, inspect `REASON`, `BLOCKER`, and `OPTIONS_OR_ATTEMPTS`. Keep the child `sessionID` and resume it rather than starting a fresh child:

- `AMBIGUITY`: decide the contract (or ask the user once), then call `subagent` with that `sessionID` and omit `model` so the child keeps its routed model.
- `SCOPE`: widen or redirect scope in the follow-up prompt, pass that `sessionID`, and omit `model`.
- `FAILURE_CAP`: check `OPTIONS_OR_ATTEMPTS`. If one inline read settles the defect, pass that `sessionID` and omit `model`, keeping the child's attached routed profile. When the model is the defect, call `tools.spectre.routing` for a higher profile (`judgment`, `thinking`, `refactor`, or `deep`) and pass its `agent` and `model.ref` on the same `sessionID`; that claims the new pending choice and appends the prior attachment to the child's history.

## References

Load only what the task needs.

| File | Read it when |
| --- | --- |
| `references/answer-shape.md` | You need the exact fields on a profile row, a model row, the crosscheck, or a `problems` answer. |
| `references/subagent-call.md` | You are about to call `subagent`, or you need the model precedence and the agent rules. |
| `references/routing-flow.md` | You need the full path for a scenario, the reviewer prompt, or the crosscheck review loop. |
| `references/worked-example.md` | You want one full run from the task statement to the spoken line. |
