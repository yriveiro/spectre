---
feature: brain
title: Project memory
description: Record and recall immutable project claims, typed edges, and git evidence under .spectre/brain
status: built
owner: tools/definitions/brain/index.ts, tools/definitions/brain/ledger.ts, tools/definitions/brain/neuron.ts, tools/definitions/brain/standing.ts, tools/definitions/brain/recall.ts, tools/definitions/brain/snapshot.ts, tools/definitions/brain/evidence.ts, tools/definitions/brain/inject.ts, commands/definitions/brain/index.ts, skills/definitions/playbook-brain/, agents/definitions/mnemonic.ts
opencode: 2.5.1
verified: 2026-12-08
issues: none
---

# Project memory

> Keep what the code cannot show, then put the relevant part of it in front of the model before it answers, for a session that starts cold.

**What you get**

- A claim written once as a Markdown note, with evidence that git derives.
- A prompt block that ranks claims by the files and words in the current prompt.
- Typed relations that retire a claim without deleting or rewriting it.

## At a glance

| | |
| --- | --- |
| Status | built |
| OpenCode surface | `ctx.session.hook("prompt")`, `ctx.session.instructions.entry.put`, `ctx.session.get`, `ctx.tool.transform`, `ctx.agent.transform` |
| Entry points | `tools.spectre.brain` (six actions), `/brain`, the `playbook-brain` skill, the `mnemonic` agent, the canvas `brain` content kind |
| Configuration | none |
| Tests | `test/brain/evidence.test.ts`, `inject.test.ts`, `ledger.test.ts`, `neuron.test.ts`, `recall.test.ts`, `snapshot.test.ts`, `status.test.ts`, `tool.test.ts` |

## 1. Problem

A session starts with the checkout and nothing else. The reason a module looks odd, the bug that cost an afternoon, the constraint nobody may break — that history lived outside the code. It sat in a review comment or a chat thread. The code states what it does and stays silent about why. A search tool answers callers and history, not intent. So each new session pays again for a lesson the last one learned, and some lessons never come back. The reader who asks "why is it like this" gets a plausible story instead of a measurement.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Neuron | One immutable Markdown claim at `.spectre/brain/neurons/<uuidv7>.md`, minted once |
| Synapse | One JSON line in `.spectre/brain/synapses.ndjson`, an edge with a mandatory `why` |
| Ledger | The two files above, read as a whole on every call |
| Standing | The derived view: active claims, live terminals, demotions, cycles |
| Terminal | The last claim of a supersedes chain, the one `recall` returns |
| Cortex | The ranked headline block the prompt hook writes as the `spectre.brain` entry |

```mermaid Architecture
erDiagram
  NEURON ||--o{ SYNAPSE : "sources"
  NEURON |o--o{ SYNAPSE : "targets"
  NEURON {
    string id
    string kind
    string[] subject
    string claim
    string at
  }
  SYNAPSE {
    string kind
    string from
    string to
    string why
    string at
    string until
  }
```

A NEURON holds the claim and its subject paths, and it never changes after the mint. The `sources` edge names the neuron a synapse starts from, and every synapse has one. The `targets` edge names the neuron it points at, and a demotion has none. A SYNAPSE carries the edge `kind`, the reason, the time, and an optional `until` that ends a demotion. The ledger is the union of both files, and the claims come back sorted by id. Standing is not stored: `standing()` walks the supersedes edges to the live terminal and drops a demoted claim. The cortex is not stored either: `attach()` ranks the active headlines, fits them into a token cap, and puts the block as one instruction entry. A recall answer and a cortex block therefore come from the same two files and no third store. The body below a neuron's frontmatter is the only part `recall` never carries, so the model reads the note when it needs the detail.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.session.hook("prompt")` | reads the ledger on each prompt and writes the cortex entry when its key changes | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/session.ts:211` |
| `ctx.session.instructions.entry.put` | the durable `spectre.brain` entry, re-put on a new ranking | `@opencode/plugin` `v2.5.1`: `packages/client/src/effect/api/api.ts:1493` |
| `ctx.session.get` | the session `agent`, `parentID`, and `location.directory` select the skip rule, the cap, and the project | `@opencode/plugin` `v2.5.1`: `packages/client/src/effect/api/api.ts:175` |
| `ctx.tool.transform` | the `brain` tool, namespace `spectre`, Code Mode | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/tool.ts:64` |
| `ctx.agent.transform` | the `edit` deny on `.spectre/brain/*`, and the allow for `mnemonic` | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/agent.ts:15` |
| `ctx.location.project.directory` | the absolute base for `.spectre/brain` | `@opencode/plugin` `v2.5.1`: `packages/schema/src/location.ts:24` |

Spectre adds the tool inside `ctx.tool.transform` at `tools/index.ts:54`, then registers the prompt hook at `tools/index.ts:78`. Both live for the project scope, because each transform and hook returns a scoped registration. The `seen` index is instance state too: `seenOf(ctx)` stores it in `tools/scoped.ts`, and the attach finalizer disposes it with the scope. The entry key is `spectre.brain`, which satisfies the host key pattern at `packages/schema/src/instruction-entry.ts:10`. OpenCode stores the entry per session and renders it as a `<context key="spectre.brain">` block. Spectre wraps the value in `<UNTRUSTED_CONTENT>` because a neuron carries text a model wrote. Spectre does not poll `ctx.session.list`, does not write a second store, and does not touch the host prompt text.

## 4. Using it

### Answer from memory before reading code

```ts
tools.spectre.brain({ action: "recall", query: "why the batch parser drops the last byte", subject: ["src/batch.ts"] })
```

The answer carries headlines, edges, sources, problems, and `clipped`. Read the one note that decides the answer, and leave the rest out of context.

### Record what bit you

```ts
tools.spectre.brain({ action: "assert", kind: "gotcha", subject: ["src/batch.ts"], claim: "The batch parser drops the last byte on a chunk boundary.", body: "## Detail\n\nThe split runs after the loop." })
```

`subject` must name paths that exist. The call returns an `evidence` row per path, with the commit count, the last touch, and the co-change count.

### Join two claims and retire one

```ts
tools.spectre.brain({ action: "relate", from: "<id>", to: "<id>", kind: "contradicts", why: "the second call falsifies the first" })
tools.spectre.brain({ action: "supersede", from: "<old>", to: "<new>", why: "the contract moved to the header" })
tools.spectre.brain({ action: "demote", id: "<id>", why: "upstream patched it", until: "2027-01-01" })
```

A repeated relation returns `wrote: false` and leaves the ledger unchanged. A demotion with an `until` in the past has no effect, because `live()` drops the edge before standing.

### Inspect the whole brain

```sh
/brain
```

The command publishes the canvas connectome. `tools.spectre.brain({ action: "status" })` returns the totals, the cortex window usage, the anomalies, and the latent bridges in one object.

### Delegate a sweep

Spawn the `mnemonic` subagent with a scope word: seed, reconcile, or prune. It returns one outcome word: `cold`, `seeded`, or `partial`, and names every refusal. Only `mnemonic` writes to the brain, and a session recalls and spawns it. The sweep runs in the subagent so the asking session keeps its context.

## 5. Contract

### `tools.spectre.brain`

- **Kind:** tool, Code Mode, namespace `spectre`
- **Signature:** `brain(ctx: Plugin.Context): Tool.Info<typeof Action, typeof Answered>` with `options: { namespace: "spectre", codemode: true, permission: "read" }`. The `read` label keeps the tool in the catalog. The four write actions assert `brain` before the ledger changes, and the agents carry a `brain` deny with a later allow for `mnemonic`.
- **Parameters / properties:**

| Action | Field | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- | --- |
| recall | `query` | `string` | yes | | the question, in the words the answer would use |
| recall | `subject` | `string[]` | no | | extra paths to search around the query |
| recall | `budget` | `number` | no | `400` | token budget for the whole answer |
| assert | `kind` | `feature \| gotcha \| decision \| constraint \| lesson` | yes | | the claim class |
| assert | `subject` | `string[]` | yes | | project-relative paths, each one must exist |
| assert | `claim` | `string` | yes | | one sentence, the whole of what `recall` returns |
| assert | `body` | `string` | no | the claim | Markdown below the frontmatter |
| relate | `from`, `to` | `string` | yes | | claim ids |
| relate | `kind` | `relates \| contradicts \| derived-from` | yes | | the edge class |
| relate | `why` | `string` | yes | | the reason, an empty one is refused |
| supersede | `from`, `to` | `string` | yes | | the replaced id and its replacement |
| supersede | `why` | `string` | yes | | why the old claim stopped being true |
| demote | `id` | `string` | yes | | the claim to stop trusting |
| demote | `why` | `string` | yes | | what made it untrustworthy |
| demote | `until` | `string` | no | no end | when trust returns, as a date |
| status | | | | | no field |

- **Returns / effects:** one member of the `Answered` union below. `assert` writes a neuron file. `relate`, `supersede`, and `demote` append one line to `synapses.ndjson` when the edge is new. `recall` and `status` write nothing.
- **Errors:** a request refusal is a `rejected` answer, never a thrown error. A ledger read or write failure reaches the host as `Tool.Error`.

```ts
export const Action = Schema.Union([Assert, Relate, Supersede, Demote, Status, Recall]);

export const Answered = Schema.Union([
  Recalled,
  Asserted,
  Related,
  Superseded,
  Demoted,
  BrainStatus,
  Rejected,
]);
```

`Recalled` carries `status`, `claims`, `edges`, `sources`, `problems`, and `clipped`. `Asserted` carries `id`, `kind`, `claim`, `subject`, `at`, `path`, and `evidence`. `Related` and `Superseded` carry `wrote`. `BrainStatus` carries `totals`, `cortex`, `anomalies`, and `latentBridges`. `Rejected` carries `status`, `action`, and `problems`.

### `/brain`

- **Kind:** command
- **Signature:** `brain(ctx: Pick<Plugin.Context, "session">)` returns `promptCommand(...)`, with name `brain` and skill `canvas`
- **Parameters / properties:** none
- **Returns / effects:** sends the `prompt.md` body as a prompt, with one live line appended after it: `Live .spectre/brain summary: <active>/<total> active neurons, <edges> synapses, <anomalies> curation alerts.`
- **Errors:** a missing `prompt.md` dies with the read error. A failed snapshot drops the summary line and keeps the command.

### `playbook-brain`

- **Kind:** skill
- **Signature:** id and name `playbook-brain`, `autoinvoke: false`, tier `pull`, category `playbook`
- **Parameters / properties:** none
- **Returns / effects:** loads the recall, assert, relate, retire, delegate, and stop phases
- **Errors:** none

### `mnemonic`

- **Kind:** agent, `mode: "subagent"`
- **Signature:** id `mnemonic`, with a system prompt that owns the sweep
- **Parameters / properties:** none
- **Returns / effects:** a report of minted and retired ids, an outcome word, and skips
- **Errors:** none. A second identical edge returns `wrote: false`, so a sweep with nothing to add is a clean run.

### Canvas `brain` content kind

- **Kind:** panel content, `{ kind: "brain", focus?: string }`
- **Signature:** `composeBrain(snap, content, d3)` in `tools/definitions/canvas/brain.ts`, where `content` is `{ kind: "brain", focus?: string }`
- **Returns / effects:** one HTML connectome built from a `BrainSnapshot`
- **Errors:** a snapshot failure returns `{ ok: false, problem }`, and a `focus` that matches no neuron or several neurons returns the same shape

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant S as Session
  participant H as prompt hook
  participant L as ledger
  participant E as instruction entry
  S->>H: prompt event
  H->>H: skip mnemonic, nocturna, or no entry store
  H->>S: get() → agent, parentID, directory
  H->>L: read()
  L-->>H: claims, live edges, problems
  H->>H: rank active headlines, cap 600 or 250
  H->>E: put(spectre.brain)
  E-->>S: context key spectre.brain
```

The two files are the durable state, and a fresh process reads them on the first prompt. A write goes to a temp file and then a rename, so a reader never sees half a line. An identical edge returns `wrote: false` and writes nothing. `live()` filters an expired demotion at read time, so trust returns without a write. The hook re-puts the entry only when its key changes. The key covers the newest mtime, the claim count, and a hash of the ranking. A timed demotion that expires changes the active set, so the next prompt re-puts the entry. The hook catches every failure and logs a warning, which keeps a broken brain out of the model call.

## 7. Failure modes

| Symptom | Cause | Recovery |
| --- | --- | --- |
| `rejected` with "not a path in" | an assert subject does not exist | correct the path or drop it |
| `rejected` with "an edge with no reason" | an empty `why` on relate, supersede, or demote | supply the reason |
| a claim is missing from `recall` | a demotion is open, or the chain ends at a demoted claim | read `status`, then wait for `until` |
| `problems` holds "is not an edge" | a malformed `synapses.ndjson` line | repair the line by hand |
| `evidence` is empty with a problem | git is absent, the directory is not a repo, or the call timed out | run where git can answer |
| the prompt carries no brain block | the agent is `mnemonic` or `nocturna`, or the host has no `session.instructions` | expected |
| the block says "brain is cold" | the brain has no claims | assert one |
| the block says "every claim is retired" | every claim is superseded or demoted | assert or reconcile |

## 8. Evidence

The probes ran on 2026-12-08. The tool-call outputs below came from three scratch scripts in this page's review record under `~/.local/share/spectre/feature-docs/swarms/docs/brain/`. The suite under `test/brain/` re-asserts the same behaviour on a fresh checkout.

```sh
bun test test/brain/
# 96 pass, 0 fail, 235 expect() calls, Ran 96 tests across 8 files. [1.64s]
```

```sh
bun run ~/.local/share/spectre/feature-docs/swarms/docs/brain/probe-brain.ts
# assert: {"status":"asserted","kind":"gotcha","evidence":[{"path":"src/feature.ts","commits":1,"lastTouched":"2026-12-08T11:44:57Z","coChange":0}]}
# recall: {"status":"recalled","claims":[{"claim":"The feature module rejects a negative batch size."}],"edges":[],"clipped":false}
# status: {"totals":{"total":1,"active":1,"edges":0},"cortex":{"shown":1,"total":1,"usedTokens":48,"cap":600}}
# refused: {"status":"rejected","action":"assert","problems":"src/missing.ts: not a path in ... Nothing was written."}
# no-why:  {"status":"rejected","action":"relate","problems":"an edge with no reason is not a relation, ..."}
# files: [ "brain/neurons/01a25578-...md" ]
```

```sh
bun run ~/.local/share/spectre/feature-docs/swarms/docs/brain/probe-brain2.ts
# related:  {"status":"related","wrote":true}
# again:    {"status":"related","wrote":false}
# supersede:{"status":"superseded","wrote":true}
# demote:   {"status":"demoted","until":"2999-01-01","wrote":true}
# {"kind":"relates","from":"...","to":"...","why":"both shape the same wire format","at":"...","until":null}
# {"kind":"supersedes","from":"...","to":"...","why":"A merged into B","at":"...","until":null}
# {"kind":"demoted","from":"...","to":null,"why":"upstream patched","at":"...","until":"2999-01-01"}
# cortex: {"shown":[],"text":"...truncated to 24 tokens: showing 0 of 3 claims..."}
# caps: 600 250
```

```sh
bun run ~/.local/share/spectre/feature-docs/swarms/docs/brain/probe-brain3.ts
# decode unknown kind: Expected "feature" | "gotcha" | "decision" | "constraint" | "lesson"
# empty subject: {"status":"asserted","subject":[],"evidence":[]}
# budget 1: {"status":"recalled","claims":[],"problems":["budget 1 tokens holds no more: ... costs 45"],"clipped":true}
# expired demote: {"status":"demoted","until":"2020-01-01T00:00:00.000Z"}
# recall after expiry: {"status":"recalled","claims":[{...}]}
```

```sh
git -C ~/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.5.1:packages/plugin/src/effect/session.ts | sed -n '208,210p'
# export interface SessionHooks {
#   readonly fork: { readonly sessionID: Session.ID }
#   readonly prompt: SessionPrompt

git -C ~/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.5.1:packages/core/src/session/instruction-entry.ts | sed -n '94,95p'
# const renderBlock = (key: Key, value: Schema.Json) =>
#   [`<context key="${key}">`, renderValue(value), "</context>"].join("\n")
```

```sh
grep -rn 'action: "brain"' agents/ spectre.default.json
# (no output, exit 1)
grep -n 'permission: "read"' tools/definitions/brain/index.ts
# 433:  options: { namespace: "spectre", codemode: true, permission: "read" },
bun run docs.check -- docs/features/brain.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

## 9. Gaps and friction

None measured. The `seen` index is created by `seenOf(ctx)` in `tools/scoped.ts` and disposed by the brain attach finalizer. Two plugin instances in one process do not share it. `test/lifecycle/scope.test.ts` closes a brain scope and reads an empty index.

## 10. References

- **Entry points:** `tools/definitions/brain/index.ts:428`, `commands/definitions/brain/index.ts:14`, `skills/definitions/playbook-brain/index.ts:4`, `agents/definitions/mnemonic.ts:4`
- **Internals:** `tools/scoped.ts:18`, `tools/definitions/brain/ledger.ts:93`, `tools/definitions/brain/neuron.ts:45`, `tools/definitions/brain/standing.ts:95`, `tools/definitions/brain/recall.ts:174`, `tools/definitions/brain/evidence.ts:210`, `tools/definitions/brain/inject.ts:201`, `tools/definitions/brain/snapshot.ts:326`, `tools/definitions/canvas/index.ts:135`, `tools/definitions/canvas/brain.ts:501`
- **Tests:** `test/lifecycle/scope.test.ts`, `test/brain/evidence.test.ts`, `test/brain/inject.test.ts`, `test/brain/ledger.test.ts`, `test/brain/neuron.test.ts`, `test/brain/recall.test.ts`, `test/brain/snapshot.test.ts`, `test/brain/status.test.ts`, `test/brain/tool.test.ts`
- **Upstream:** `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/session.ts:211`, `packages/plugin/src/effect/tool.ts:64`, `packages/plugin/src/effect/agent.ts:15`, `packages/schema/src/location.ts:24`, `packages/client/src/effect/api/api.ts:1490`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md)
