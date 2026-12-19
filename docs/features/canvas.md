---
feature: canvas
title: Canvas artifacts
description: Publish, update, and patch durable HTML artifacts from a tool call, with typed layouts, diagrams, charts, and review evidence
status: built
owner: tools/definitions/canvas/index.ts, tools/definitions/canvas/contract.ts, tools/definitions/canvas/service.ts, tools/definitions/canvas/verify.ts, tools/definitions/canvas/artifact.ts, tools/definitions/canvas/patch.ts, tools/definitions/canvas/assets.ts, tools/definitions/canvas/render/, tools/definitions/canvas/producers/, tools/definitions/canvas/diff/, skills/definitions/{canvas,diagram,pr-canvas}/, commands/definitions/{brain,session-dag}/
opencode: 2.6.3
verified: 2026-12-16
issues: 196
---

# Canvas artifacts

> Publish, update, and patch durable HTML artifacts from a tool call, with typed layouts, diagrams, charts, and review evidence.

**What you get**

- One `art_` id and relative URL that survive the next turn and can be updated or patched in place.
- Typed document kinds rendered by code: reports with static Pele Mermaid figures, typed boards, seven typed layouts, PR reviews, and custom pages.
- A validation gate that refuses unsafe links, missing local assets, design-system drift, invalid citations, invalid layouts, and invalid patches before any artifact call.

## At a glance

| | |
| --- | --- |
| Status | built: four actions, nine content kinds (six stored, three recipes) and seven typed layouts |
| OpenCode surface | `ctx.tool.transform` for the tool, `ctx.tool.list` plus `artifact_create`/`artifact_update`/`artifact_read`, `ctx.tool.call` for every artifact call, `ctx.permission.assert` for canvas and Nocturna, `ctx.session.get` for the brain directory, `ctx.location` |
| Entry points | `tools.spectre.canvas`, skills `canvas`, `diagram`, `pr-canvas`, commands `/brain`, `/session-dag` |
| Configuration | host flag `experimental.artifacts` or `OPENCODE_FLAGS=artifacts`, no `spectre.json` key |
| Tests | `test/canvas/`: 24 files, 333 tests |

## 1. Problem

A review, an audit, or a design arrives as chat prose. The reader scrolls through it, loses the thread, and cannot return to it tomorrow. One turn may carry a diff, a diagram, and a set of numbers, and plain text flattens all three. Copying the answer into a file leaves the reader to rebuild the layout, the escaping, and the figures. The model can describe a page, yet the transcript stays the only place that page lives. A pull request review makes the loss worse, because the reader needs the diff beside every claim.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Canvas | One OpenCode artifact, published by this tool, addressed by an `art_` id and a relative URL |
| Action | The input discriminant: `diff`, `publish`, `update`, or `patch` |
| Stored document | One of `page`, `report`, `diagram`, `pr`, `board`, or `layout`; it has authored state and a kind-tagged patch plan |
| Recipe | One of `brain`, `session`, or `nocturna`; it collects live data, and `nocturna` resolves to a stored `board` |
| Plan | The typed intermediate (`canvas`, `bare`, or `raw`) a producer builds before rendering and verification |
| Verified artifact | A file map sealed with a receipt by the one validation gate; only this proof reaches the artifact gateway |
| Evidence token | A content-addressed handle for one parsed diff, written by `diff` and consumed by `pr` |
| Canvas state | `.spectre-canvas.json`, a versioned envelope in the artifact file map that `patch` reads and rewrites |
| Design system | One token palette, document shell, kit rules, and consistency check shared by every designed page (`tools/definitions/canvas/render/design.ts:314`) |
| Renderer | Pele for Mermaid to static SVG, d3 for statistical charts from the installed bundle |

```mermaid Boundary
flowchart LR
  subgraph OpenCode
    registry["ctx.tool.list()"]
    create["artifact_create"]
    update["artifact_update"]
    read["artifact_read"]
  end
  subgraph Spectre
    tool["tools.spectre.canvas"]
    contract["contract + normalize"]
    producers["producers + plans"]
    gate["verify"]
    state[".spectre-canvas.json"]
    cache["diff evidence cache"]
  end
  tool -->|"diff: write manifest"| cache
  cache -->|"token"| tool
  tool -->|"publish, update: normalize"| contract
  contract -->|"document or recipe"| producers
  producers -->|"Plan"| gate
  gate -->|"VerifiedArtifact"| tool
  tool -->|"encode state"| state
  tool -->|"lookup by name"| registry
  registry -->|"return host tool"| tool
  tool -->|"call(name, title, files)"| create
  tool -->|"call(name, id, title, files)"| update
  tool -->|"call(name, id)"| read
  read -->|"Artifact.Content"| tool
  create -->|"Artifact.Info"| tool
  update -->|"Artifact.Info"| tool
```

The left lane is the host registry and the right lane is the one tool the model calls. A `diff` call asks `diff/read` for the diff and `diff/evidence` for a cache entry. A `publish` or `update` call normalizes content through smart constructors and renders a `Plan`. Layout plans inline their kit rules. Brain and session plans attach d3. A `page` attaches d3 or linked kit CSS when its HTML references those paths. `verify` seals the file map into a `VerifiedArtifact`. The gateway resolves the host artifact tool on every call through `ctx.tool.list` and calls it through `context.tool.call`. A `patch` decodes the versioned state envelope, accepts legacy bare state, applies the kind-tagged plan, re-renders, verifies, and updates the same id. Brain and session plans carry no state file. `ctx.permission.assert` runs for `canvas` before a document resolves. Nocturna asserts a `read` permission on `*` before collection.

## 3. How it integrates with OpenCode

OpenCode citations name a file and a line as `path#Lnn`, read with `git show v2.6.3:<path>` in the OpenCode checkout.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | one tool, `canvas`, in the `spectre` namespace, with `codemode: true` and `permission: "canvas"` | `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/tool.ts:12` |
| `ctx.tool.list` | resolves `artifact_create`, `artifact_update`, and `artifact_read` from the live registry on every call | `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/tool.ts:67` |
| `ctx.tool.call` | runs the named artifact tool with the host's input checks, `execute` hooks, and permission rules | `@opencode/plugin` `v2.6.3` `packages/schema/src/tool.ts:66` |
| `artifact_create` | publishes a new artifact from the verified file map | `@opencode/plugin` `v2.6.3` `packages/core/src/tool/plugin/artifact.ts:205` |
| `artifact_update` | replaces the file map at the same id and URL | `@opencode/plugin` `v2.6.3` `packages/core/src/tool/plugin/artifact.ts:259` |
| `artifact_read` | returns the stored files so `patch` can decode the canvas state | `@opencode/plugin` `v2.6.3` `packages/core/src/tool/plugin/artifact.ts:238-239` |
| `Artifact.Info` | the output the tool decodes before it reports an id and URL | `@opencode/plugin` `v2.6.3` `packages/schema/src/artifact.ts:89` |
| `Artifact.Content` | the read shape carrying the file map back. `canvas` decodes only the consumed `info` fields and `files` | `@opencode/plugin` `v2.6.3` `packages/schema/src/artifact.ts:102` |
| `ctx.permission.assert` | asks for `read` on `*` before Nocturna telemetry collection and for `canvas` before every stored mutation | `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/permission.ts:32` |
| `ctx.session.get` | finds the calling session's directory for the brain snapshot | `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/session.ts:246` |
| `ctx.location` | the project directory for evidence and citations, the call directory for `git` | `@opencode/plugin` `v2.6.3` `packages/schema/src/location.ts:19` |

The tool registers through the same `ctx.tool.transform` call as every other Spectre tool (`tools/index.ts:64`). OpenCode owns its lifecycle and the plugin scope disposes it. Spectre adds no artifact provider and no second store. The host artifact tools exist only while the `artifacts` flag is on (`packages/schema/src/config/flag.ts:15`). Without them, the gateway refuses with a message naming the flag and `OPENCODE_FLAGS=artifacts`, before any permission prompt or Nocturna collection. Every artifact call passes the host's input checks, `execute` hooks, and permission rules. The artifact entry is always `index.html` with provider `local`. Native markdown, mermaid, or table entries would lose the design tokens, validation, Pele controls, and canvas state.

## 4. Using it

### Publish a report

```ts
await tools.spectre.canvas({
  action: "publish",
  content: {
    kind: "report",
    title: "Checkout latency audit",
    markdown: "## Finding\n\nHTTP/2 retries follow RFC 9113.\n\n```mermaid\nflowchart LR\n  Edge --> Service\n```",
  },
});
```

The result carries `status: "published"`, the `art_` id, the relative `url`, the provider, title, byte count, and warnings. Report the id and the relative URL. The host serves `/api/experimental/artifacts/<id>/view/` from the artifact file map.

### Publish a typed layout

```ts
await tools.spectre.canvas({
  action: "publish",
  content: {
    kind: "layout",
    layout: "comparison",
    title: "Choose the event transport",
    lead: "Keep the existing queue; a second broker adds no capability.",
    meta: [{ label: "Decision", value: "Keep the queue" }],
    blocks: [{
      kind: "options",
      heading: "Options",
      items: [
        { name: "Queue", badge: "Recommended", summary: "No migration.", effort: 2 },
        { name: "Broker", summary: "New operation.", effort: 4 },
      ],
    }],
  },
});
```

The seven layout ids are `map`, `explainer`, `comparison`, `pr-story`, `plan`, `dashboard`, and `runbook`. Each layout has its own block union. Code renders every class name and panel head and inlines that layout's kit rules. A block from another layout does not decode. `page` remains the escape hatch for custom HTML, CSS, and JavaScript.

### Publish a board with live evidence

```ts
await tools.spectre.canvas({
  action: "publish",
  content: {
    kind: "board",
    title: "Cache health",
    sections: [
      { kind: "kpi", heading: "At a glance", items: [{ label: "Hit rate", value: "94.2%" }] },
      { kind: "evidence", heading: "Complexity", source: { kind: "ripwire", report: "hotspots" } },
    ],
  },
});
```

Code verifies every `at` citation against the project and resolves `brain`, `goal`, and `ripwire` evidence before rendering. Section keys are optional slugs and must be unique.

### Patch a stored canvas

```ts
await tools.spectre.canvas({
  action: "patch",
  id: "art_01J8Z8",
  patch: {
    kind: "report",
    ops: [
      { op: "set-title", title: "Checkout latency audit (revised)" },
      { op: "replace-section", heading: "Finding", markdown: "Updated finding." },
    ],
  },
});
```

The plan is tagged by stored kind, so an impossible operation does not decode. `page` and `layout` accept `set-title`. `report` accepts `set-title`, `replace-section`, and `append-markdown`. `diagram` accepts `set-title` and `set-diagram`. `board` accepts `set-title`, `set-summary`, `upsert-board-section`, and `remove-board-section`. `pr` accepts `set-summary`, `upsert-point`, `remove-point`, and `upsert-group`. A failed operation leaves the document untouched and performs no artifact call.

### Read a diff and review a pull request

```ts
const read = await tools.spectre.canvas({ action: "diff", target: { kind: "pull-request", number: 42 } });
await tools.spectre.canvas({
  action: "publish",
  content: { kind: "pr", token: read.token, review: { summary: "Adds retry-once writes.", groups: [], points: [] } },
});
```

`target` is one explicit union arm: `pull-request` with `number`, `url` with a GitHub PR URL, or `local` with `base` and `head`. No target is inferred from the branch. The review names paths and lines that must exist in the parsed evidence. A wrong path or line refuses with the nearest path or the actual side range in `diagnostics[].repair`.

### Brain and session commands

The `/brain` and `/session-dag` commands load the `canvas` skill and publish through the same tool. `brain` takes optional `focus`. `session` takes optional `sessionID` and `includeChildren`. Neither writes state. Update replaces the artifact and patch does not apply.

## 5. Contract

### `tools.spectre.canvas`

- **Kind:** tool, Code Mode, namespace `spectre`, permission `canvas`
- **Signature:**

```ts
export const canvases = (
  ctx: Plugin.Context,
  context?: Context.Context<Canvas | BrainService | Process | NocturnaService>,
): Tool.Info<typeof Input, typeof Output> => ({
  name: "canvas",
  description: DESCRIPTION,
  input: Input,
  output: Output,
  options: { namespace: "spectre", codemode: true, permission: "canvas" },
  execute: Tool.durable({ start, wait, cancel }),
});

export const Input = Schema.Union([DiffInput, PublishInput, UpdateInput, PatchInput]);
export const Output = Schema.Union([Published, ReadOutput, Refused]);
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"diff" \| "publish" \| "update" \| "patch"` | yes | none | selects the arm |
| `target` | `DiffTarget` union | diff | none | explicit PR number, PR URL, or local base and head |
| `content` | `Content` | publish, update | none | stored document or recipe |
| `id` | string | update, patch | none | artifact id beginning `art_` |
| `patch` | `PatchPlan` | patch | none | kind-tagged plan with at least one op |

The content kinds and their write behaviour:

| Kind | Fields | State file | Producer |
| --- | --- | --- | --- |
| `page` | `title`, `html` | yes | `tools/definitions/canvas/render/documents.ts:66` |
| `report` | `title`, `markdown` | yes | `tools/definitions/canvas/render/documents.ts:14` |
| `diagram` | `title`, `takeaway`, `mermaid`, optional `caption` | yes | `tools/definitions/canvas/render/documents.ts:45` |
| `pr` | `token`, `review` | yes | `tools/definitions/canvas/producers/pr.ts:604` |
| `board` | `title`, optional `summary`, `sections` | yes | `tools/definitions/canvas/producers/board.ts:372` |
| `layout` | `layout`, `title`, optional `lead`, `meta`, `blocks` | yes | `tools/definitions/canvas/render/layout.ts:954` |
| `brain` | optional `focus` | no | `tools/definitions/canvas/producers/brain.ts:226` |
| `session` | optional `sessionID`, `includeChildren` | no | `tools/definitions/canvas/producers/session.ts:74` |
| `nocturna` | optional `days`, `limit`, `includeAnalyzed` | as a board | `tools/definitions/canvas/producers/nocturna.ts:244` |

- **Returns / effects:** `Published` carries `status`, `id`, `url`, `provider`, `title`, `bytes`, and `warnings`. `ReadOutput` carries `status`, `token`, `subject`, `totals`, `cross`, `files`, and `warnings`. `Refused` carries `status: "refused"`, `problem`, and a non-empty `diagnostics` list of `{ code, message, at?, repair? }`. The tool is `Tool.durable({ start, wait, cancel })` (`tools/definitions/canvas/index.ts:20`); `wait` returns the stored output without a second artifact call.
- **Errors:** expected refusals return a `Refused` output with ordered diagnostics. A permission decline from `ctx.permission.assert` fails the call as a `Tool.Error` so the host keeps the user's decision. Smart constructors enforce brands such as `ArtifactId`, `Title`, `Body`, `Mermaid`, `EvidenceToken`, `RelativePath`, `LineNumber`, and `SectionKey` (`tools/definitions/canvas/contract.ts:65`).

### `canvas`, `diagram`, `pr-canvas`

- **Kind:** skills
- **Signature:** `Skill.Info` with `autoinvoke: false` and a `catalog` entry (`skills/definitions/canvas/index.ts:4`, `skills/definitions/diagram/index.ts:4`, `skills/definitions/pr-canvas/index.ts:4`)
- **Parameters / properties:** `id` and `name` equal the skill id, `description` states when to load it, `catalog.tier` is `pull`, `catalog.category` is `visual`
- **Returns / effects:** the model loads the skill body from its definition folder, and the body names the tool call, content kind, and refusal shape
- **Errors:** none, because a skill is prompt text

### `/brain`

- **Kind:** command
- **Signature:** `promptCommand(ctx, import.meta.dir, { name: "brain", description, skills: [Skill.ID.make("canvas")], context: summarizeBrain })` (`commands/definitions/brain/index.ts:26`)
- **Parameters / properties:** `skills` names `canvas`, and `context` adds a live neuron and synapse count
- **Returns / effects:** a prompt that drives a `brain` publish or update
- **Errors:** a snapshot failure drops the context line and the command still runs

### `/session-dag`

- **Kind:** command
- **Signature:** `promptCommand(ctx, import.meta.dir, { name: "session-dag", description, skills: [Skill.ID.make("canvas")] })` (`commands/definitions/session-dag/index.ts:10`)
- **Parameters / properties:** `skills` names `canvas`
- **Returns / effects:** a prompt that drives a `session` publish or update
- **Errors:** none beyond the tool's own refusals

### Configuration

- **Kind:** config
- **Signature:** host flag `experimental.artifacts: true` in `opencode.json`, or `OPENCODE_FLAGS=artifacts`
- **Parameters / properties:** the flag controls whether `artifact_create`, `artifact_update`, and `artifact_read` exist at all
- **Returns / effects:** with the flag off, `diff` still works and `publish`/`update` refuse with the flag name (`tools/definitions/canvas/artifact.ts:138`)
- **Errors:** no `spectre.json` key exists for this feature

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Model
  participant Tool as tools.spectre.canvas
  participant Plan as contract, producers, verify
  participant Host as host artifact tools
  Model->>Tool: canvas(diff, target)
  Tool->>Tool: read gh or git, parse diff, write evidence
  Tool-->>Model: read (token, totals, rows)
  Model->>Tool: canvas(publish, content)
  Tool->>Host: list artifact tools, preflight
  Host-->>Tool: artifact_create
  Tool->>Plan: normalize, resolve recipe, render Plan, attach, verify
  Plan-->>Tool: VerifiedArtifact and receipt
  Tool->>Host: call(artifact_create, title, files, entry)
  Host-->>Tool: Artifact.Info
  Tool-->>Model: published (id, url)
  Model->>Tool: canvas(patch, id, patch)
  Tool->>Host: call(artifact_read, id)
  Host-->>Tool: Artifact.Content
  Tool->>Plan: decode state, apply kind-tagged ops, re-render, verify
  Tool->>Host: call(artifact_update, id, files)
  Host-->>Tool: Artifact.Info
  Tool-->>Model: published (same id)
```

The tool is durable (`tools/definitions/canvas/index.ts:20`). `start` completes the artifact operation and returns `{ kind: "answer", output }` as its job data. `wait` returns that output, and `cancel` is a no-op. A fresh-process wait reports the same publication without another artifact call. The evidence write is content-addressed and idempotent. A second write for the same token returns the stored manifest. Older token directories are pruned after seven days. A stored kind writes `.spectre-canvas.json` as a versioned envelope and reads legacy bare state on its next patch. Brain and session skip state. Nocturna resolves to a stored board and keeps state. A session `update` reads the existing artifact first and refuses a non-local provider.

## 7. Failure modes

| Failure | Surfaces as | Recovers by |
| --- | --- | --- |
| artifact flag off | `refused` naming `experimental.artifacts` and `OPENCODE_FLAGS=artifacts` before permission or collection (`tools/definitions/canvas/artifact.ts:138`) | turn on `experimental.artifacts` or set `OPENCODE_FLAGS=artifacts` |
| empty title or body | `refused` with `canvas/empty` naming the field (`tools/definitions/canvas/contract.ts:2170`) | set the title and body |
| layout block invalid | `refused` with `canvas/layout-block` and the offending field (`tools/definitions/canvas/contract.ts:2076`) | satisfy the block brand or non-empty list named |
| invalid or missing patch state | `refused` naming `.spectre-canvas.json` and `update` (`tools/definitions/canvas/patch.ts:48`) | run `update` once, then `patch` |
| patch kind or op mismatch | `refused` with `patch/kind-mismatch` or `patch/index` and the valid range (`tools/definitions/canvas/patch.ts:357`) | send a plan matching the stored kind and index |
| `pr` token missing or expired | `refused` naming the token and asking for `diff` again (`tools/definitions/canvas/service.ts:419`) | run `diff` again |
| id without the `art_` prefix | `refused` with `canvas/id` before any host call (`tools/definitions/canvas/contract.ts:78`) | pass the id `publish` returned |
| d3 missing or unresolvable | `refused` with an install hint (`tools/definitions/canvas/assets.ts:224`) | run `bun install` or `bun update d3` |
| Mermaid invalid | `refused` with Pele's message, block, and line (`tools/definitions/canvas/render/markdown.ts:150`) | fix the fence |
| page loads an absent artifact file | `refused` with `canvas/asset-missing` naming the path (`tools/definitions/canvas/verify.ts:273`) | add the file to the page or drop the load |
| design-system drift in a designed page | `refused` naming the rule and drift (`tools/definitions/canvas/verify.ts:273`) | use a design token and fix the font, id, or contrast |
| unsafe link or dead anchor | `refused` with `canvas/unsafe-link` or `canvas/dead-anchor` (`tools/definitions/canvas/verify.ts:273`) | use a safe target that exists |
| unlinked RFC reference | `refused` with `canvas/rfc-link` and the RFC Editor URL (`tools/definitions/canvas/render/design.ts:662`) | write the RFC in prose or add the link |
| risk verdict in review text | `refused` with `pr/risk-verdict` naming the verdict (`tools/definitions/canvas/producers/pr.ts:611`) | replace the verdict with evidence, a change, or a question |
| Nocturna read denied | the permission decision fails the call without a refusal value (`tools/definitions/canvas/service.ts:168`) | grant read, or publish another kind |
| Nocturna collection fails | `refused` with a stable problem and a logged cause (`tools/definitions/canvas/service.ts:220`) | retry, or inspect the log |

## 8. Evidence

```sh
bun test test/canvas
# 333 pass, 0 fail, 1280 expect() calls
# Ran 333 tests across 24 files.
```

```sh
bun run docs.check
# docs check: ... page(s) pass frontmatter, headings, gap tables, mermaid, links, references, citations, length, and prose
```

```sh
bun -e 'import { Schema } from "effect"; import { Input } from "./tools/definitions/canvas/contract.ts"; console.log(Schema.decodeUnknownOption(Input)({ action: "diff", target: { kind: "local", base: "main" } })._tag)'
# None
```

```sh
bun -e 'import { Schema } from "effect"; import { Input } from "./tools/definitions/canvas/contract.ts"; console.log(Schema.decodeUnknownOption(Input)({ action: "publish", content: { kind: "layout", layout: "comparison", title: "T", blocks: [{ kind: "gantt", rows: [] }] } })._tag)'
# None
```

```sh
bun -e 'import { normalizeContent } from "./tools/definitions/canvas/contract.ts"; const r = normalizeContent({ kind: "report", title: "", markdown: "x" }); console.log(r._tag, r.failure.diagnostics[0].message)'
# Failure the report title must not be empty
```

```sh
rg -n "tool\.execute" tools/definitions/canvas/artifact.ts
# no matches
```

```sh
rg -n "Bun\.write|git mv" tools/definitions/canvas/
# no matches
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.3:packages/plugin/src/effect/tool.ts | sed -n '67p'
#   readonly list: () => Effect.Effect<readonly (Tool.Info & { readonly id: string })[]>
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.3:packages/core/test/tool-registry.test.ts | sed -n '1258p'
#   it.effect("lets a tool call another through context.tool.call, with that tool's checks and hooks", () =>
```

The test that proves host storage of the state file is `test/canvas/tool.test.ts` `patch reads .spectre-canvas.json from artifact_read and updates one section in place`. The test that proves typed layouts render through each kit is `test/canvas/layout.test.ts`.

## 9. Gaps and friction

None measured.

## 10. References

- **Entry points:** `tools/definitions/canvas/index.ts:20`, `tools/definitions/canvas/service.ts:502`, `tools/definitions/canvas/contract.ts:1274`, `skills/definitions/canvas/index.ts:4`, `skills/definitions/diagram/index.ts:4`, `skills/definitions/pr-canvas/index.ts:4`, `commands/definitions/brain/index.ts:26`, `commands/definitions/session-dag/index.ts:10`
- **Internals:** `tools/definitions/canvas/contract.ts:1137`, `tools/definitions/canvas/contract.ts:1257`, `tools/definitions/canvas/contract.ts:2170`, `tools/definitions/canvas/document.ts:63`, `tools/definitions/canvas/verify.ts:273`, `tools/definitions/canvas/artifact.ts:138`, `tools/definitions/canvas/patch.ts:367`, `tools/definitions/canvas/assets.ts:256`, `tools/definitions/canvas/render/design.ts:1464`, `tools/definitions/canvas/render/layout.ts:954`, `tools/definitions/canvas/render/documents.ts:14`, `tools/definitions/canvas/producers/board.ts:372`, `tools/definitions/canvas/producers/pr.ts:604`, `tools/definitions/canvas/producers/brain.ts:226`, `tools/definitions/canvas/producers/session.ts:74`, `tools/definitions/canvas/producers/nocturna.ts:244`, `tools/definitions/canvas/diff/evidence.ts:113`, `tools/definitions/canvas/diff/read.ts:360`
- **Tests:** `test/canvas/`
- **Upstream:** `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/tool.ts:67`, `packages/plugin/src/effect/permission.ts:32`, `packages/schema/src/artifact.ts:89`, `packages/schema/src/config/flag.ts:15`, `packages/core/src/tool/plugin/artifact.ts:205`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md)
