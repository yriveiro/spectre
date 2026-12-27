# The subagent call

Read this page when you are about to spawn a routed subagent, or when you need the model precedence and the agent rules.

## Arguments

| Argument | Required | What it is |
| --- | --- | --- |
| `agent` | yes | The spectre agent to spawn. |
| `description` | yes | A 3-5 word label for the task. |
| `prompt` | yes | The task itself. |
| `model` | new spawns: yes | `providerID/modelID` or `providerID/modelID#variant`, copied from the attached routed profile. |
| `sessionID` | no | Continue a child this session spawned. A follow-up keeps the child's context and attached profile. |
| `background` | no | Run without blocking the caller. |

`agent` must name an agent the session can run as a subagent. The routing config accepts only a spectre agent, and the permission ruleset refuses every id outside the seven at spawn time, so take `agent` from the profile. A profile that names none uses `spectre`.

## Profile attachment

Every new subagent spawn must have an attached routed profile. A `resolved`
routing call from a task the judge chose (`judge.status === "used"`) or from a
named profile (`routing({ profile: "..." })`, `judge.status === "skipped"`)
records one pending choice for the caller session. That choice holds the
selected row's primary `model.ref` and its optional `crosscheck.ref`. Each side
can be claimed once by a new spawn whose `agent` and exact `model` match. A
primary spawn and its crosscheck reviewer can both attach from one routing
answer. A missing model, missing pending choice, agent or ref mismatch, or
reuse of an already consumed side fails closed at the `subagent` guard. Each
new routing call replaces or clears the pending choice for that session, so
spawn the row before routing again. A `skipped` judge without a named profile,
such as the setup answer, attaches no choice. Call `routing` again with a
profile or task first.

The guard writes the claimed attachment onto the child's session metadata and
replaces it on a deliberate switch, appending the prior attachment to history.

## A follow-up

Only the direct parent can continue a child. A sibling, a grandparent, or a new
top-level session cannot.

Omit `model` and the child keeps its model and its attached routed
profile. This is a plain resume and needs no new routing call. Pass a `model`
that differs from the attached `ref`, or a different `agent`, to switch. That
switch requires a newly claimed pending choice from the caller session matching
that exact `agent` and `model` ref, so call `tools.spectre.routing` first. An
agent switch without a model or route fails closed. A resume of a child with no
valid attached profile also fails closed.

Send the prompt as-is. Do not repeat the original brief. Name the defect, the
gap, or the evidence.

The host steers a running child and wakes a finished one. A resumed child stays
in the directory it is in. Resume consumes no depth.

## Model precedence

For a new child, an explicit `model` wins over the agent's own model, and the agent's model wins over the model of the parent session. The host applies the choice before the run starts. One agent therefore serves every profile.

The host checks the ref against the models the session can see. It rejects an unknown provider or model, a variant the model does not declare, and an image or decision model. On a new spawn the Spectre guard also checks the routing allowlist. It requires the exact agent and model ref from a pending routed profile attachment. On a resume switch the guard requires a newly claimed pending choice matching the new agent and model ref. That is why the skill treats the routing answer as the only vocabulary.

## The spectre agents

| Agent | Mode | What it is for |
| --- | --- | --- |
| `spectre` | all | The default. Selectable in a chat and spawnable as a subagent. |
| `spectre-lean` | all | The same mode without the always-on catalog, for single-session work. |
| `wraith` | all | Contract enforcer for work that must be made correct and proven. |
| `operator` | subagent | Focused execution for `mechanical`, `search`, and `worker` profiles without hub bootstrap overhead. |
| `sicko` | subagent | A narrow persona for comment work. The wrong agent for anything else. |
| `mnemonic` | subagent | A brain sweep. The only agent that may write `.spectre/brain`. |
| `nocturna` | subagent | Read-only auditor over past OpenCode sessions and Spectre skills, principles, playbooks, and tools. |

The routing config refuses any other agent name. The permission ruleset also refuses any id outside the seven at spawn time. A routed run therefore cannot drop out of spectre mode by being some other agent. The agents differ in persona, in chat visibility, and in two permissions. Only `mnemonic` may write the brain. Only `nocturna` and `wraith` may file findings through the issues tool. The tool's `issues` label stays open for every agent. Its view, edit, comment, close, and project actions then work in any session.

## Writing an operator brief

Write four short lines in `prompt` when spawning `operator` on `mechanical`, `search`, or `worker`:

- **Scope:** exact file paths or globs.
- **Invariants:** contract rules and constraints.
- **Verification:** exact command to run before reporting.
- **Stop boundary:** when to stop and emit `STATUS: ESCALATE`.

A refactor is never an operator brief: `refactor` spawns `spectre`, not `operator`.

## Resolving STATUS: ESCALATE

When an `operator` child returns `STATUS: ESCALATE`, resume the same `sessionID`:

- On `AMBIGUITY` or `SCOPE`, decide the contract or adjust scope, then call `subagent` with `sessionID` and omit `model`; the child keeps its attached routed profile.
- On `FAILURE_CAP`, inspect `OPTIONS_OR_ATTEMPTS`. If the model is the defect, call `tools.spectre.routing` for a higher profile and pass its `agent` and `model.ref` on the same `sessionID`.

## The call

```text
subagent({
  agent:       profile.agent,        // from the routing row
  description: "Run tests, report failures",
  prompt:      "Run the test suite. Report which tests failed and why.",
  model:       profile.model.ref,    // copied exactly
})
```

`model` is required on a new child: an absent model or a ref without a matching
pending routed choice fails closed. On a follow-up, an absent `model` keeps the
model and attached routed profile the child already has. A provided model equal
to the attached ref does the same. A switch needs a newly routed choice.

A `sessionID` continues a child. A `background` call returns at once, and the host notifies you when it finishes. Do not poll a background child.
