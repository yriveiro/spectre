---
feature: canvas
title: Canvas artifacts
description: Publish, update, and patch HTML pages, reports, diagrams, dashboards, brain graphs, and PR reviews as OpenCode artifacts
status: built
owner: tools/definitions/canvas/index.ts, tools/definitions/canvas/content.ts, tools/definitions/canvas/publish.ts, tools/definitions/canvas/patch.ts, tools/definitions/canvas/compose.ts, tools/definitions/canvas/design.ts, tools/definitions/canvas/map-kit.ts, tools/definitions/canvas/explainer-kit.ts, tools/definitions/canvas/comparison-kit.ts, tools/definitions/canvas/pr-story-kit.ts, tools/definitions/canvas/plan-kit.ts, tools/definitions/canvas/dashboard-kit.ts, tools/definitions/canvas/runbook-kit.ts, tools/definitions/canvas/rfc.ts, tools/definitions/canvas/markdown.ts, tools/definitions/canvas/evidence.ts, tools/definitions/canvas/board.ts, tools/definitions/canvas/pr.ts, tools/definitions/canvas/brain.ts, tools/definitions/canvas/session.ts, tools/definitions/canvas/nocturna.ts, tools/definitions/canvas/d3.ts, skills/definitions/{canvas,diagram,pr-canvas}/, commands/definitions/{brain,session-dag}/
opencode: 2.5.1
verified: 2026-12-16
issues: 196
---

# Canvas artifacts

> Publish, update, and patch durable HTML artifacts from a tool call, with the diagrams, charts, and review evidence the page needs.

**What you get**

- One artifact id and relative URL that survive the next turn and can be updated in place.
- Mermaid rendered to static SVG, and d3 charts served from the installed bundle when the page asks for it.
- A review page whose every path and line is checked against a parsed diff before anything publishes.

## At a glance

| | |
| --- | --- |
| Status | built: four actions and eight content kinds |
| OpenCode surface | `ctx.tool.transform` for the tool, `ctx.tool.list` plus the host `artifact_create`/`artifact_update`/`artifact_read` tools, `ctx.tool.call` for every artifact call, `ctx.permission.assert` for Nocturna, `ctx.session.get` for the brain directory, `ctx.location` |
| Entry points | `tools.spectre.canvas`, skills `canvas`, `diagram`, `pr-canvas`, commands `/brain`, `/session-dag` |
| Configuration | host flag `experimental.artifacts` or `OPENCODE_FLAGS=artifacts`, no `spectre.json` key |
| Tests | `test/canvas/`: 19 files, 289 tests |

## 1. Problem

A review, an audit, or a design arrives as chat prose. The reader scrolls through it, loses the thread, and cannot return to it tomorrow. One turn may carry a diff, a diagram, and a set of numbers, and plain text flattens all three. Copying the answer into a file leaves the reader to rebuild the layout, the escaping, and the figures. The model can describe a page, yet the transcript stays the only place that page lives. A pull request review makes the loss worse, because the reader needs the diff beside every claim.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Canvas | One OpenCode artifact, published by this tool, addressed by an `art_` id and a relative URL |
| Action | The input discriminant: `diff`, `publish`, `update`, or `patch` |
| Content kind | The payload shape: `page`, `report`, `diagram`, `pr`, `board`, `brain`, `session`, or `nocturna` |
| Evidence token | A content-addressed handle for one parsed diff, written by `diff` and consumed by `pr` |
| Canvas state | `.spectre-canvas.json`, an entry in the artifact file map that `patch` rewrites |
| Design system | One token palette, document shell, and consistency check shared by every composed canvas and PR page (`tools/definitions/canvas/design.ts`) |
| RFC citation | An RFC number mentioned on a canvas, linked to its RFC Editor page. Markdown and text fields link a bare mention automatically (`tools/definitions/canvas/rfc.ts`) |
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
    composers["composers"]
    state[".spectre-canvas.json"]
    cache["diff cache"]
  end
  tool -->|"diff: write manifest"| cache
  cache -->|"token"| tool
  tool -->|"publish, update: resolve content"| composers
  composers -->|"files"| tool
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

The left lane is the host registry, and the right lane is the one tool the model calls. A `diff` call writes a manifest and per-file JSON into a cache and returns a token (`tools/definitions/canvas/evidence.ts:113`). A `publish` or `update` call asks the registry for the matching host tool (`tools/definitions/canvas/publish.ts:33`). It then resolves the content kind into a file map. The call goes through `context.tool.call`, so the host applies the artifact tool's own input checks, `execute` hooks, and permission rules. The composed file map crosses the boundary on publish and update, and `Artifact.Info` crosses back with the id and URL the host assigned. A `patch` asks `artifact_read` for the stored map first. The read decodes a local shape, `{ info: { id, title, provider }, files }`, not the whole host `Artifact.Content` (`tools/definitions/canvas/publish.ts:131`). A host field the tool does not read therefore cannot break `patch`. A missing consumed field still reports `failed` (`tools/definitions/canvas/publish.ts:141`). The state file travels inside that file map, so the host stores it and `patch` reads it later. A `brain` or `session` kind skips the state file, because the composer derives those again from the session tree and the brain snapshot. The diagram leaves out two permission asserts. `ctx.permission.assert` runs for the `canvas` action before `publish`, `update`, or `patch` reaches a composer (`tools/definitions/canvas/service.ts:335`). A second assert guards the Nocturna read at `tools/definitions/canvas/service.ts:277`, before any composer sees the telemetry.

## 3. How it integrates with OpenCode

OpenCode citations name a file and a line as `path#Lnn`, read with `git show v2.5.1:<path>` in the OpenCode checkout.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | one tool, `canvas`, in the `spectre` namespace, with `codemode: true` and `permission: "canvas"` | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/tool.ts:12` |
| `ctx.tool.list` | resolves `artifact_create`, `artifact_update`, and `artifact_read` from the live registry on every call | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/tool.ts:67` |
| `ctx.tool.call` | runs the named artifact tool with the host's input checks, `execute` hooks, and permission rules | `@opencode/plugin` `v2.5.1` `packages/schema/src/tool.ts:66` |
| `artifact_create` | publishes a new artifact from the composed file map | `@opencode/plugin` `v2.5.1` `packages/core/src/tool/plugin/artifact.ts:205` |
| `artifact_update` | replaces the file map at the same id and URL | `@opencode/plugin` `v2.5.1` `packages/core/src/tool/plugin/artifact.ts:259` |
| `artifact_read` | returns the stored files so `patch` can decode the canvas state | `@opencode/plugin` `v2.5.1` `packages/core/src/tool/plugin/artifact.ts:238-239` |
| `Artifact.Info` | the output the tool decodes before it reports an id and URL | `@opencode/plugin` `v2.5.1` `packages/schema/src/artifact.ts:89` |
| `Artifact.Content` | the read shape that carries the file map back; `canvas` decodes only the consumed `info` fields and `files` | `@opencode/plugin` `v2.5.1` `packages/schema/src/artifact.ts:102` |
| `ctx.permission.assert` | asks for `read` on `*` before Nocturna telemetry collection | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/permission.ts:32` |
| `ctx.session.get` | finds the calling session's directory for the brain snapshot | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/session.ts:231` |
| `ctx.location` | the project directory for evidence and citations, the call directory for `git` | `@opencode/plugin` `v2.5.1` `packages/schema/src/location.ts:19` |

The tool registers through the same `ctx.tool.transform` call as every other Spectre tool (`tools/index.ts:50`). OpenCode owns its lifecycle, and the plugin scope disposes it. Spectre adds no artifact provider and no storage backend. The host artifact tools exist only while the `artifacts` flag is on (`packages/schema/src/config/flag.ts:13`). Without them, `publish.ts` returns a named refusal rather than a crash. The tool calls the registry name through `context.tool.call`, so the artifact call passes the host's input checks, `execute` hooks, and permission rules. It adds no second registration, and the host sees one tool call inside the canvas call.

## 4. Using it

For a custom workflow or architecture map, publish a `page` linking `vendor/spectre-map.css`. The tool
attaches the map kit with the shared tokens, layer order, tone classes, and spacing variables.
Read `skills/definitions/canvas/references/workflow-map-layout.md`.

For a one-page answer or explainer, publish a `page` linking `vendor/spectre-explainer.css`.
The tool attaches the explainer kit with the answer block, scope header, metrics, 7/5 panel
grid, chart frame, numbered timeline, tooltip icon, and citation chips. Read
`skills/definitions/canvas/references/explainer-layout.md`.

For a side-by-side comparison or decision page, publish a `page` linking
`vendor/spectre-comparison.css`. The tool attaches the comparison kit with the recommendation
block, decision meta grid, option cards, effort bars, matrix table, 7/5 panel grid, numbered
timeline, checks, and citation chips. Read `skills/definitions/canvas/references/comparison-layout.md`.

For a PR story walkthrough, publish a `page` linking `vendor/spectre-pr-story.css`. The tool
attaches the PR story kit with the overview block, story step timeline, evidence cards,
12-column panel grid, check facts, inline diff notes, numbered timeline, and citation chips. Read
`skills/definitions/canvas/references/pr-story-layout.md`.

For a plan or phased roadmap, publish a `page` linking `vendor/spectre-plan.css`. The tool attaches
the plan kit with the goal and decision meta block, 12-column panel grid, roadmap gantt, phase
cards, metrics and measurement table, numbered timeline, check list, gate ticket, and source
timeline. Read `skills/definitions/canvas/references/plan-layout.md`.

For a dashboard page, publish a `page` linking `vendor/spectre-dashboard.css`. The tool attaches the
dashboard kit with the overview, KPI tiles, panel grid, chart frame, health list, table, recent
rail, capacity meters, and alerts. Read
`skills/definitions/canvas/references/dashboard-layout.md` before you write.

For an operational runbook or incident procedure, publish a `page` linking
`vendor/spectre-runbook.css`. The tool attaches the runbook kit with the overview block, trigger
list, at a glance facts, rollback procedure, gate table, escalation ladder, source timeline, and
follow-up tickets. Read `skills/definitions/canvas/references/runbook-layout.md` before you write.

### Publish a report

```ts
await tools.spectre.canvas({
  action: "publish",
  content: { kind: "report", title: "Ledger review", markdown: "# Findings\n\n- one\n- two" },
});
```

The result carries `status: "published"`, the `art_` id, the relative `url`, the provider, and the byte count. Report the id and the relative URL. The skill forbids claiming that a page opened. The host serves that URL: `/api/experimental/artifacts/<id>/view/` returns every file in the map with `content-security-policy: sandbox allow-scripts` (`packages/server/src/handlers/artifact.ts:200-233`). The TUI gallery fetches those bytes through the authenticated `experimental.artifacts.view` client call. The browser never reaches the password-protected route.

### Update the same artifact

```ts
await tools.spectre.canvas({
  action: "update",
  id: "art_01J8Z8",
  content: { kind: "report", title: "Ledger review", markdown: "# Findings\n\n- one\n- two\n- three" },
});
```

`update` keeps the id and the URL and replaces the file map. It never creates a second artifact.

### Patch a saved canvas

```ts
await tools.spectre.canvas({
  action: "patch",
  id: "art_01J8Z8",
  ops: [{ op: "replace-section", heading: "Findings", markdown: "- one\n- three" }],
});
```

Use `patch` for a small edit. It reads `.spectre-canvas.json` from `artifact_read`, applies the operations in order, and writes the artifact again (`tools/definitions/canvas/service.ts:298`). A `brain` or `session` canvas has no state file, so publish it again with `update`.

### Review a pull request

```ts
const read = await tools.spectre.canvas({ action: "diff", pr: 42 });
// read.status === "read", read.token
await tools.spectre.canvas({
  action: "publish",
  content: { kind: "pr", token: read.token, review: { summary: "...", groups: [], points: [] } },
});
```

`diff` accepts `pr`, `url`, or `base` with `head`, and it never infers a branch (`tools/definitions/canvas/service.ts:35`). The review names paths and lines that the parsed evidence must contain (`tools/definitions/canvas/pr.ts:159`). A wrong line refuses before publish.

### Publish the brain and session graphs

```sh
/brain
/session-dag
```

Both commands load the `canvas` skill and publish through the same tool. The brain kind takes an optional `focus`, the session kind an optional `sessionID` and `includeChildren`.

## 5. Contract

### `tools.spectre.canvas`

- **Kind:** tool, Code Mode, namespace `spectre`, permission `canvas`
- **Signature:**

```ts
export const canvases = (
  ctx: Plugin.Context,
  clock: () => number = Date.now,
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
| `pr` | number | diff | none | pull request number |
| `url` | string | diff | none | GitHub pull request URL |
| `base` | string | diff | none | base ref, with `head` |
| `head` | string | diff | none | head ref, with `base` |
| `content` | `Content` | publish, update | none | the page payload |
| `id` | string | update, patch | none | artifact id, must start with `art_` |
| `ops` | `PatchOp[]` | patch | none | at least one operation |

The content kinds and their write behaviour:

| Kind | Fields | State file | Composer |
| --- | --- | --- | --- |
| `page` | `title`, `html` | yes | `tools/definitions/canvas/compose.ts:129` |
| `report` | `title`, `markdown` | yes | `tools/definitions/canvas/compose.ts:62` |
| `diagram` | `title`, `takeaway`, `mermaid`, optional `caption` | yes | `tools/definitions/canvas/compose.ts:86` |
| `pr` | `token`, `review` | yes | `tools/definitions/canvas/pr.ts:583` |
| `board` | `title`, `sections` | yes | `tools/definitions/canvas/board.ts:550` |
| `brain` | optional `focus` | no | `tools/definitions/canvas/brain.ts:476` |
| `session` | optional `sessionID`, `includeChildren` | no | `tools/definitions/canvas/session.ts:418` |
| `nocturna` | optional `days`, `limit`, `includeAnalyzed` | as a board | `tools/definitions/canvas/nocturna.ts:244` |

`PatchOp` unions ten operations: `set-title`, `set-summary`, `replace-section`, `append-markdown`, `set-diagram`, `upsert-point`, `remove-point`, `upsert-group`, `upsert-board-section`, and `remove-board-section` (`tools/definitions/canvas/content.ts:333`).

- **Returns / effects:** `Published` carries `status`, `id`, `url`, `provider`, `title`, `bytes`, and `warnings`. `ReadOutput` carries `status`, `token`, `subject`, `totals`, `cross`, `files`, and `warnings` (`tools/definitions/canvas/content.ts:402`). A `publish` or `update` calls the host artifact tool through `context.tool.call` and stores the file map. A `patch` writes a new revision of the same artifact. `execute` is `Tool.durable({ start, wait, cancel })` (`tools/definitions/canvas/index.ts:29`): `start` runs the existing publish, update, diff, or patch and returns `{ kind: "answer", output }`; `wait` returns that stored output; `cancel` is a no-op because the data already holds the result. A fresh-process wait therefore never calls `artifact_create` or `artifact_update` a second time.
- **Errors:** a recoverable problem returns `{ status: "refused", problem }` (`tools/definitions/canvas/content.ts:413`). A blank title, or a blank report body, returns the same refusal before a composer runs (`tools/definitions/canvas/content.ts:441`). A permission decline from `ctx.permission.assert` fails the call as a `Tool.Error` instead, so the host keeps the user's decision (`tools/definitions/canvas/service.ts:247`).

### `canvas`, `diagram`, `pr-canvas`

- **Kind:** skills
- **Signature:** `Skill.Info` with `autoinvoke: false` and a `catalog` entry (`skills/definitions/canvas/index.ts:4`, `skills/definitions/diagram/index.ts:4`, `skills/definitions/pr-canvas/index.ts:4`)
- **Parameters / properties:** `id` and `name` equal the skill id, `description` states when to load it, `catalog.tier` is `pull`, `catalog.category` is `visual`
- **Returns / effects:** the model loads the skill body from its definition folder, and the body names the tool call to make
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
- **Returns / effects:** with the flag off, `diff` still works and `publish`/`update` refuse with the flag name (`tools/definitions/canvas/publish.ts:26`)
- **Errors:** no `spectre.json` key exists for this feature

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Model
  participant Tool as tools.spectre.canvas
  participant Compose as composers
  participant Host as host artifact tools
  Model->>Tool: canvas(diff, pr)
  Tool->>Tool: read gh, parse diff, write evidence
  Tool-->>Model: read (token, totals, rows)
  Model->>Tool: canvas(publish, content)
  Tool->>Host: list artifact tools
  Host-->>Tool: artifact_create
  Tool->>Compose: build(content)
  Compose-->>Tool: files, warnings
  Tool->>Host: call(artifact_create, title, files, entry)
  Host-->>Tool: Artifact.Info
  Tool-->>Model: published (id, url)
  Model->>Tool: canvas(patch, id, ops)
  Tool->>Host: call(artifact_read, id)
  Host-->>Tool: Artifact.Content
  Tool->>Tool: decode .spectre-canvas.json, apply ops
  Tool->>Host: call(artifact_update, id, files)
  Host-->>Tool: Artifact.Info
  Tool-->>Model: published (same id)
```

The tool is durable (`tools/definitions/canvas/index.ts:29`). `start` completes the composer and the host write, then returns `{ kind: "answer", output }` as its job data. `wait` returns that output, and `cancel` is a no-op. The data carries the artifact id and URL, so a wait in a fresh process reports the same publication. It never calls `artifact_create` or `artifact_update` again. The evidence write is content-addressed and idempotent. `deriveToken` hashes the subject, files, cross-check, and problems. A second write for the same token returns the stored manifest without a new file (`tools/definitions/canvas/evidence.ts:123`). Every write prunes token directories older than seven days for the same project (`tools/definitions/canvas/evidence.ts:179`). Nothing durable lands in the project: the only writes are the manifest and per-file JSON under `$HOME/.local/share/spectre/cache/diff` (`tools/definitions/canvas/evidence.ts:13`). A `publish` or `update` of a stored kind adds `.spectre-canvas.json` to the file map, and a `brain` or `session` kind does not (`tools/definitions/canvas/service.ts:347`). An `update` of a session canvas reads the existing artifact first and refuses a non-local provider (`tools/definitions/canvas/service.ts:314`).

## 7. Failure modes

| Failure | Surfaces as | Recovers by |
| --- | --- | --- |
| artifact flag off | `refused` with the flag name and the `diff` exception (`tools/definitions/canvas/publish.ts:26`) | turn on `experimental.artifacts` or set `OPENCODE_FLAGS=artifacts` |
| empty title, or an empty report body | `refused` naming the empty field, before a composer runs (`tools/definitions/canvas/content.ts:441`) | set the title and the body |
| `patch` on a canvas with no state file | `refused` naming `.spectre-canvas.json` and `update` (`tools/definitions/canvas/patch.ts:15`) | run `update` once, then `patch` |
| `patch` on a brain or session canvas | the same refusal, because neither kind writes state | use `update` |
| `pr` token missing or expired | `refused` naming the token and asking for `diff` again (`tools/definitions/canvas/service.ts:119`) | run `diff` again |
| id without the `art_` prefix | `refused` before any host call (`tools/definitions/canvas/service.ts:325`) | pass the id `publish` returned |
| d3 missing or unresolvable | `refused` with an install hint (`tools/definitions/canvas/d3.ts:101`) | run `bun install` or `bun update d3` |
| Mermaid invalid | `refused` with Pele's message and the report line (`tools/definitions/canvas/markdown.ts:208`) | fix the fence |
| page loads an absent artifact file | `refused` naming the path (`tools/definitions/canvas/compose.ts:199`) | add the file to the page or drop the load |
| design system drift in a composed page | `refused` with the rule name and the drift (`tools/definitions/canvas/design.ts:691`) | use a design token for the value, or fix the font, id, or contrast |
| unlinked RFC reference in a composed page | `refused` naming the RFC and its RFC Editor URL (`tools/definitions/canvas/design.ts:652`) | write the RFC in prose or a text field so the composer links it, or add the link yourself |
| risk verdict in review text | `refused` naming the verdict (`tools/definitions/canvas/pr.ts:78`) | replace the verdict with evidence, a change, or a question |
| Nocturna read denied | the permission decision fails the call, without a refusal value (`tools/definitions/canvas/service.ts:247`) | grant read, or publish another kind |
| Nocturna collection fails | `refused` with a stable problem and a logged cause (`tools/definitions/canvas/service.ts:282-293`) | retry, or inspect the log |

## 8. Evidence

```sh
bun test test/canvas/
# 289 pass, 0 fail, 968 expect() calls
# Ran 289 tests across 19 files.
```

```sh
bun run d3.check
# d3 7.9.2 is current
```

```sh
bun -e 'import { Schema } from "effect"; import { Input } from "./tools/definitions/canvas/content.ts"; console.log(Schema.decodeUnknownOption(Input)({ action: "publish", content: { kind: "nocturna", days: -3, limit: -1 } })._tag)'
# Some
```

```sh
bun -e 'import { emptyContentProblem } from "./tools/definitions/canvas/content.ts"; console.log(emptyContentProblem({ kind: "report", title: "", markdown: "" }))'
# the report title must not be empty
```

```sh
rg -n "tool\.execute" tools/definitions/canvas/publish.ts
# no matches
```

```sh
rg -n "Bun.write" tools/definitions/canvas/
# tools/definitions/canvas/evidence.ts:130:      try: () => Bun.write(filePath, ...
# tools/definitions/canvas/evidence.ts:162:      Bun.write(join(directory, "manifest.json"), ...
```

```sh
rg -n "spectre\.canvas" tui/
# no matches
```

```sh
rg -n "spectre-canvas" tui/artifacts/server.ts
# 341:    fetch(baseHref + ".spectre-canvas.json" + ...
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.5.1:packages/plugin/src/effect/tool.ts | sed -n '67p'
#   readonly list: () => Effect.Effect<readonly (Tool.Info & { readonly id: string })[]>
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.5.1:packages/core/test/tool-registry.test.ts | sed -n '1265p'
#   it.effect("lets a tool call another through context.tool.call, with that tool's checks and hooks", () =>
```

The page's two diagrams render through the same pele call that `docs.check` runs. The test that proves host storage of the state file is `test/canvas/tool.test.ts` `patch reads .spectre-canvas.json from artifact_read and updates one section in place`.

## 9. Gaps and friction

None measured.

## 10. References

- **Entry points:** `tools/definitions/canvas/index.ts:20`, `tools/definitions/canvas/service.ts:158`, `tools/definitions/canvas/service.ts:262`, `tools/definitions/canvas/service.ts:322`, `skills/definitions/canvas/index.ts:4`, `skills/definitions/diagram/index.ts:4`, `skills/definitions/pr-canvas/index.ts:4`, `commands/definitions/brain/index.ts:26`, `commands/definitions/session-dag/index.ts:4`
- **Internals:** `tools/definitions/canvas/content.ts:308`, `tools/definitions/canvas/publish.ts:33`, `tools/definitions/canvas/patch.ts:4`, `tools/definitions/canvas/compose.ts:129`, `tools/definitions/canvas/design.ts:662`, `tools/definitions/canvas/markdown.ts:103`, `tools/definitions/canvas/d3.ts:118`, `tools/definitions/canvas/evidence.ts:13`, `tools/definitions/canvas/read.ts:357`
- **Tests:** `test/canvas/`
- **Upstream:** `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/tool.ts:67`, `packages/plugin/src/effect/permission.ts:32`, `packages/schema/src/artifact.ts:89`, `packages/schema/src/config/flag.ts:13`, `packages/core/src/tool/plugin/artifact.ts:205`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md)
