# The routing flow

This page shows the path the router follows, from the config to the model a session spends. It also shows the crosscheck review that follows the primary run. Read it when you need the full path for a scenario, or the prompt that starts a review.

## The path

```mermaid
flowchart TD
  subgraph router["tools.spectre.routing"]
    A["routing({ task })"] --> B["Load the global and project config"]
    B --> C{"Needs setup?"}
    C -- "yes" --> D["setup"]
    D --> E{"The user accepts?"}
    E -- "yes" --> F["Write the starter set"]
    E -- "no" --> G["declined"]
    F --> H["Resolve"]
    C -- "no" --> I{"Config problem?"}
    I -- "yes" --> J["problems"]
    I -- "no" --> H
    H --> K{"The profile pins a model?"}
    K -- "yes" --> L["Spend the first pinned alias"]
    K -- "no" --> M["Spend the first model in priority order that meets the effort"]
    L --> N["Profile row"]
    M --> N
    N --> O{"The profile asks for a crosscheck?"}
    O -- "no" --> P["crosscheck: absent"]
    O -- "yes, one is found" --> Q["Pick the crosscheck model"]
    O -- "yes, none is found" --> R["crosscheckProblem"]
    P --> S["Judge"]
    Q --> S
    R --> S
    S --> T{"The judge is asked?"}
    T -- "no task, no judge, a named profile, or a judge failure" --> U["judge: skipped"]
    T -- "yes" --> V{"Confidence below the threshold?"}
    V -- "no" --> W["judge: used"]
    V -- "yes" --> X["Raise the effort one step and resolve again"]
    X --> W
    U --> RES["resolved"]
    W --> RES
  end

  subgraph session["the session, following model-router"]
    RES --> Y["Spawn the primary on model.ref"]
    Y --> Z{"A crosscheck is present?"}
    Z -- "no" --> AA["Done"]
    Z -- "yes" --> AB["Spawn the crosscheck on crosscheck.ref as a reviewer"]
    AB --> AC["The reviewer returns challenges with evidence"]
    AC --> EVID{"Does the challenge carry evidence?"}
    EVID -- "yes" --> AD
    EVID -- "no" --> ASK["Continue the reviewer with its sessionID for the source and line"]
    ASK --> AC
    AD{"The judge accepts a challenge?"}
    AD -- "no" --> AA
    AD -- "yes" --> AE["Continue the primary with the accepted challenges"]
    AE --> AF["The primary revises the result"]
    AF --> AA
  end
```

`Needs setup?` is true only when the project has no config file and the merged config states no models, no profiles, and no `setup` marker. At the top rung, or on an effort name the order cannot rank, the raise changes nothing. When the raise does apply, the named row is resolved again, so its model and its crosscheck can change. The judge is not asked twice.

The router ends at `resolved`. It does not spawn a subagent, run a review, or revise a result. The session that reads the answer does those steps. A `resolved` answer from `judge: used` or a named profile attaches one pending choice for the caller session. The choice holds the selected row's primary `model.ref` and optional `crosscheck.ref`. Each side can be claimed once by a new spawn matching that exact agent and ref. A skipped judge without a named profile attaches no choice. Every new spawn requires a non-empty `model` and a matching claim. Each new routing call replaces or clears the session's pending choice. A plain resume with the same agent and `model` omitted or equal keeps the child's attachment. Switching agent or model requires a newly claimed choice matching the new agent and ref.

## The scenarios

| Scenario | The path | What the session does |
| --- | --- | --- |
| No project config | `setup` → the user accepts | Writes the starter set, resolves it with a skipped judge that attaches no choice, then calls routing again with a profile or task before spawning. |
| No project config, the user says no | `setup` → `declined` | No routed profile is attached, so the guard refuses a subagent spawn until the setup key is removed. |
| A config problem | `problems` | Quotes the lines, says routing is misconfigured, and asks whether to continue. |
| The caller names a profile | `judge: skipped` | Takes that named profile row, which the answer attached. |
| There is no task and no judge | No judge asked | Fails closed naming the missing task. |
| The judge fails | Tool.Error | Fails closed naming the judge failure. |
| The judge chooses | `judge: used` | Takes the row named by `judge.profile`, which the answer attached. |
| The judge is unsure | Raise the effort, then `judge: used` | Takes the escalated row. |
| The profile finds a crosscheck | Primary → review → judge | Spawns the primary on the claimed primary ref and the reviewer on the claimed crosscheck ref, accepts or rejects each challenge, then revises once when it accepts one. |
| A challenge is unclear | Resume the reviewer once | Asks for the source and line, omitting `model` to keep its attachment, then rejects it when none arrives. |
| The profile asks and finds no crosscheck | `crosscheckProblem` | Says the problem and spawns the primary without a review. |
| Worker emits `STATUS: ESCALATE` | Resume same `sessionID` | Omit `model` on `AMBIGUITY` or `SCOPE` to keep the attachment; route a higher profile and pass its agent and `model.ref` on `FAILURE_CAP`. |

## Escalation handling

An `operator` child reports `STATUS: DONE` when verification passes, or `STATUS: ESCALATE` when it hits `AMBIGUITY`, `SCOPE`, or `FAILURE_CAP`. Resume the child's `sessionID` directly and omit `model` when the parent resolves `AMBIGUITY` or `SCOPE`. The child keeps its attached routed profile. Pass a higher profile's `agent` and `model.ref` on the same `sessionID` when `FAILURE_CAP` shows the model is the defect. That routing call attaches a new choice the switch claims, and the prior attachment lands in history.

## The crosscheck review

The crosscheck is a reviewer, not a second attempt at the task. The primary does the work. The reviewer reads that work and tries to break it. The session that routed the work is the judge.

### 1. Run the primary

Spawn the primary on `profile.model.ref`. Keep the child `sessionID`, because the revision continues that child.

### 2. Run the reviewer

Spawn the crosscheck on `profile.crosscheck.ref`, with the agent from the profile. Give it the task and the primary's result. Use this prompt:

```text
You are the crosscheck reviewer.

Task: <the task>
Primary result: <the result>

Review the result. List only concrete defects:
- a failing test or command, with its output
- a source that contradicts a claim, with the path and line
- a requirement the result missed
- an unsupported claim, with the evidence that is missing

Each defect needs evidence. If you find none, reply exactly: no challenge.
```

For a code change, tell the reviewer to read the worktree and run the checks it needs. It has the same tools as the primary.

Keep the reviewer's `sessionID` too. A challenge that is unclear goes back to the reviewer once for evidence.

### 3. Judge the challenges

Accept a challenge only when the evidence supports it. A different opinion is not a challenge. A style preference is not a challenge. A second guess with no evidence is not a challenge. A challenge without evidence is not rejected on sight. Continue the reviewer with its `sessionID` and ask for the source and line. Reject it when the evidence still does not come.

When you accept a challenge, keep the exact evidence. You will send it to the primary.

### 4. Revise once

Continue the primary with its `sessionID`. Give it the accepted challenges and their evidence. Ask for a revised result and a list of what changed. Do not run the whole task again, and do not start a new child. A follow-up is not a new review round.

One revision round ends the review. If the revision raises a new question, report it. Do not start a second review loop.

### 5. Say the outcome

One line: the profile, both refs, and the challenges you accepted. When you accepted none, say that the reviewer found no supported challenge.
