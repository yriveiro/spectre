# The subagent call

Read this page when you are about to spawn a routed subagent, or when you need the model precedence and the agent rules.

## Arguments

| Argument | Required | What it is |
| --- | --- | --- |
| `agent` | yes | The spectre agent to spawn. |
| `description` | yes | A 3-5 word label for the task. |
| `prompt` | yes | The task itself. |
| `model` | no | `providerID/modelID` or `providerID/modelID#variant`. |
| `sessionID` | no | Continue a child this session spawned. A follow-up keeps the child's context. |
| `background` | no | Run without blocking the caller. |

`agent` must name an agent the session can run as a subagent. The routing config accepts only a spectre agent, and the permission ruleset refuses every id outside the seven at spawn time, so take `agent` from the profile. A profile that names none uses `spectre`.

## A follow-up

Only the direct parent can continue a child. A sibling, a grandparent, or a new
top-level session cannot.

Omit `model` and the child keeps its model. Pass `model` to switch it. Pass a
different `agent` to switch the agent, and its model applies unless `model`
overrides it.

Send the prompt as-is. Do not repeat the original brief. Name the defect, the
gap, or the evidence.

The host steers a running child and wakes a finished one. A resumed child stays
in the directory it is in. Resume consumes no depth.

## Model precedence

For a new child, an explicit `model` wins over the agent's own model, and the agent's model wins over the model of the parent session. The host applies the choice before the run starts. One agent therefore serves every profile.

The host checks the ref against the models the session can see. It rejects an unknown provider or model, a variant the model does not declare, and an image or decision model. It does not check the routing allowlist, so a ref outside that list can still run. That is why the skill treats the routing answer as the only vocabulary.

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

The routing config refuses any other agent name. The permission ruleset also refuses any id outside the seven at spawn time. A routed run therefore cannot drop out of spectre mode by being some other agent. The agents differ in persona, in chat visibility, and in two permissions. Only `mnemonic` may write the brain. Only `nocturna` and `wraith` may file issues.

## Writing an operator brief

Write four short lines in `prompt` when spawning `operator` on `mechanical`, `search`, or `worker`:

- **Scope:** exact file paths or globs.
- **Invariants:** contract rules and constraints.
- **Verification:** exact command to run before reporting.
- **Stop boundary:** when to stop and emit `STATUS: ESCALATE`.

## Resolving STATUS: ESCALATE

When an `operator` child returns `STATUS: ESCALATE`, resume the same `sessionID`:

- On `AMBIGUITY` or `SCOPE`, decide the contract or adjust scope, then call `subagent` with `sessionID` and omit `model`.
- On `FAILURE_CAP`, inspect `OPTIONS_OR_ATTEMPTS`. If the model is the defect, call `tools.spectre.routing` for a higher profile and pass its `model.ref` on the same `sessionID`.

## The call

```text
subagent({
  agent:       profile.agent,        // from the routing row
  description: "Run tests, report failures",
  prompt:      "Run the test suite. Report which tests failed and why.",
  model:       profile.model.ref,    // copied exactly
})
```

`model` is optional. For a new child, an absent `model` uses the agent's model,
then the parent's. On a follow-up, an absent `model` keeps the model the child
already has.

A `sessionID` continues a child. A `background` call returns at once, and the host notifies you when it finishes. Do not poll a background child.
