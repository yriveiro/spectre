# Worker 5 architecture: presentation

Channel decision for the metrics dashboard: **TUI for live metrics, artifact only for the session graph, RPC rejected**. The evidence is in `report.md`; this file carries the sketches.

## canvas-artifacts

### 1. Usage first

- "Make me one page that shows what this branch changed and why; I want to send it to a reviewer." → `canvas` skill, report kind, then `tools.spectre.canvas({ action: "publish", content })`.
- "Draw this pipeline as one figure, not a screenshot." → `diagram` skill, same publish call.
- "Show this PR as a walkthrough with the diff hunks and the evidence." → `pr-canvas` skill, same publish call.
- "Open the artifact I published yesterday and update it in place." → artifact gallery/dialog, `artifact_read`, then `artifact_update` with the same `art_...` id.

### 2. Data

- `CanvasContent`: the kind union the tool accepts (`report`, `page`, `diagram`, `board`, `brain`, `evidence`, `nocturna`, `pr`, `session`), each with `title` and a `files: Record<string, string>` map, `entry: "index.html"`.
- `Publication = { status: "published", id, url, provider, title } | { status: "unavailable", problem } | { status: "failed", problem }`. The unavailable branch is the flag-off path; failed is a host or provider error.
- Host records: `Artifact.Info { id, provider, sessionID?, title, entry, url, time.created, time.updated }` and `Artifact.Content { info, files }`.
- Gallery record: `ArtifactSummary { id, title, entry, provider, sessionID, sessionTitle, createdAt, updatedAt, projectDirectory?, projectName? }`.
- Flow: skill prompt → `tools.spectre.canvas` → `compose` produces the file map → `artifact_create` returns `Artifact.Info` → `toPublished` validates it and returns `Publication` → the user gets `id` and `url`. Update and read follow the same path with `artifact_read` / `artifact_update`.

### 3. Seams

- Tool registration: `ctx.tool.transform` / `ToolEditor.add`, `packages/plugin/src/effect/tool.ts`.
- Artifact tools: `packages/core/src/tool/plugin/artifact.ts`, registered only when `Flag.enabled("artifacts")`. Spectre resolves them at call time from `ctx.tool.list()` (`packages/plugin/src/effect/tool.ts`).
- Artifact provider API (unused): `ctx.experimental.artifact` at `packages/plugin/src/effect/artifact.ts`; would let Spectre register a provider instead of calling the built-in tools.
- Artifact HTTP: `packages/protocol/src/groups/artifact.ts`, surfaced as `client.experimental.artifacts.*` (`packages/client/src/effect/api/api.ts`).
- Skills: `ctx.skill.transform` at `packages/plugin/src/effect/skill.ts`; the definitions use `Skill.Info.path`.
- TUI: `Keymap`, `Dialog`, `Toast`, and `Data` at `packages/plugin/src/tui/context.ts`; the artifact controller opens a select dialog and a gallery URL, and does not claim a slot.

### 4. Module map

- `skills/definitions/{canvas,diagram,pr-canvas}`: skill bodies and catalog metadata only; no runtime.
- `tools/definitions/canvas/*`: composition (`content.ts`, `compose.ts`, `d3.ts`, `markdown.ts`, `highlight.ts`, `board.ts`, `evidence.ts`, `nocturna.ts`, `pr.ts`, `session.ts`, `session-graph.ts`), publication (`publish.ts`), and reads (`read.ts`, `parse.ts`, `patch.ts`).
- `tui/artifacts/*`: dialog (`index.ts`), browser opener (`open.ts`), gallery HTTP server (`server.ts`), host-artifact adapter (`store.ts`).
- `commands/definitions/session-dag/*`: a prompt that calls the canvas session kind.
- Deleted: nothing under `keep`.

### 5. Rationale

- Problem: the model can write HTML, but has nowhere to put it and no way to reopen or update it from the terminal.
- Shape: three skills teach composition; one tool composes and publishes; the host artifact provider stores and serves the files; the TUI lists artifacts and opens a browser; update reuses the artifact id.
- Alternative that lost: register a Spectre artifact provider through `ctx.experimental.artifact.transform` and own the store. It lost because the built-in local provider already stores and serves, the artifact tools are the documented call path, and a custom provider adds a second store to keep consistent.
- Tradeoff accepted: artifacts need `experimental.artifacts` (off in release builds by default) and a model turn; the canvas tool costs 7,916 model tokens when loaded.
- First build: the shipped capability. Measured by `bun test test/canvas test/tui/artifacts.test.ts` (198 pass, 0 fail).

### 6. Fit

The current shape matches the artifact decision. The unused provider API is the seam to use later if a remote provider is wanted; it is not a reason to add a store now.

## dashboard

### 1. Usage first

- "Which tools spent the tokens in this session?" → open the Tools panel from the sidebar; one row per tool, calls, token bar, expand line for the by-type spend.
- "Did the subagents use the profiles I configured, and what did the family cost?" → open the Session panel; main-agent rows, profile rows, unrouted rows, compaction row, run table, prompt band.
- "Did read-shunt and spectre_search actually save anything?" → open the Savings panel; per-tool saved/raw/served and the per-hit detail.
- "Show me the session as a graph I can click." → `/session-dag`; this is the one artifact feature.

### 2. Data

- Input: `SessionMessageInfo` from `context.data.session.message.list(sessionID)`. Assistant messages carry `agent`, `model`, `tokens: { input, output, reasoning, cache: { read, write } }`, `cost`, and tool parts with `state.{ status, input, metadata, content }`; the transcript marks execution boundaries with `idle` messages carrying `outcome`.
- `Usage { tools: ToolUsage[], totals, prose }`; `ToolUsage { name, calls, shared, tokens }`. The walk pro-rates one assistant message's tokens equally across its tool parts and reports `prose` for messages that called no tool.
- `SavingsReport { tools: ToolSavings[], activeTools, totals { hits, summarized, escalated, raw, served, saved } }`; `SavingsHit { id, target, raw, served, saved, outcome, detail }`. `outcome` is `saved | escalated | pass-through`.
- `SessionUsage { rows: ProfileUsage[], totals { runs, tokens, cost } }`; `ProfileUsage` has `kind: profile | main | compaction`, `name`, `agent`, `ref`, `unrouted`, `crosscheck`, `tokens`, `cost`, `runs`, `children`, `running`; `SubagentRun` carries prompt, agent, models, tokens, cost, times, outcome.
- `SessionDagPayload` for the command: nodes, edges, lanes, summary.

### 3. Seams

- `context.ui.slot({ append: "sidebar.content" })` for the compact sidebar section and `{ append: "session.panel" }` for the full panel: `SlotMap` at `packages/plugin/src/tui/context.ts`.
- `context.ui.panel.open(name)` opens the panel; `context.storage.store(viewKey, { initial: { open } })` persists the expand state.
- `context.data.session.{ get, root, family, cost, status, message.list }` at `packages/plugin/src/tui/context.ts`.
- `ui.router.register(page)` is the fullscreen page seam (`packages/plugin/src/tui/context.ts`); the routing feature uses it, the dashboard does not. It is the consolidation path if three panels become one page.
- Session-dag: canvas tool → artifact tools, via the canvas-artifacts seams.
- Not used: `ctx.rpc.register` (`packages/plugin/src/effect/rpc.ts`) and `ctx.experimental.artifact` (`packages/plugin/src/effect/artifact.ts`).

### 4. Module map

- `tui/tools/{usage,blade,sidebar,index}.ts(x)`: per-tool token accounting, rows, expanded breakdown.
- `tui/savings/{usage,blade,sidebar,index}.ts(x)`: read-shunt, search, execute, and direct savings accounting.
- `tui/subagents/{usage,routing,blade,sidebar,index}.ts(x)`: family partition, profile resolution, run table, prompt band.
- `tui/sidebar.tsx`, `tui/blade.tsx`, `tui/blade-layout.ts`, `tui/render.ts`: shared panel chrome, slot claims, token bars.
- `commands/definitions/session-dag/*`: prompt only.
- Deleted: nothing under `keep`. RPC and artifact variants are explicitly not built.

### 5. Rationale

- Problem: token spend is invisible in a session. The host shows one context line and one family cost line; `/stats` is a time-range aggregate (optionally one project) with per-tool call counts but no per-tool tokens, and it has no session scope.
- Shape: three TUI panels fold the transcript already in memory. Each is a pure function over messages plus a Solid render; none calls a model, so the dashboard costs 0 model tokens to open.
- Alternative that lost: an artifact dashboard. It is a static snapshot, needs a model turn (canvas tool 7,916 tokens when loaded), and artifacts are off in release builds unless the flag is set. RPC lost: it is a transport with no renderer; Spectre exports no GUI entrypoint and registers no RPC contract, so it would have no consumer.
- Tradeoff accepted: per-tool tokens are pro-rated and the panel says so; the three sidebar sections can occupy up to 24 rows when open. The measured 37 tests cover the folds and renders, but live host data is unmeasured.
- First build: the shipped panels. First measurement is `bun test test/tui/...` (37 pass); the live check is the gap.

### 6. Fit

The current shape matches the TUI decision. `command:session-dag` is the one artifact and should be read as a canvas feature, not a metrics surface: it visualizes session structure, not spend, and the TUI has no graph renderer. If the three panels crowd the sidebar, the existing `ui.router.register` page seam is the cheaper consolidation than a new artifact.

## visual

### 1. Usage first

- "Make me a page that shows this idea." → load `canvas`.
- "Draw this architecture as one figure." → load `diagram`.
- "Walk me through this PR visually." → load `pr-canvas`.

These are the same three call sites as canvas-artifacts; the capability is only the skill bodies.

### 2. Data

- No runtime records. Each skill is `{ id, name, description?, autoinvoke?, path, content }` (`Skill.Info` at `packages/schema/src/skill.ts`) plus a Markdown body. The catalog entry carries `tier: "pull"`, `category: "visual"`, a summary, and a trigger line.

### 3. Seams

- `ctx.skill.transform` at `packages/plugin/src/effect/skill.ts`; the host registers the skill and publishes its `Skill.Info`, and Spectre renders its own push catalog from the definitions.
- `Skill.Info.path` at `packages/schema/src/skill.ts`; Spectre points it at `SKILL.md` via `anchor(import.meta.dir)`.

### 4. Module map

- `skills/definitions/canvas/`, `skills/definitions/diagram/`, `skills/definitions/pr-canvas/`: body and metadata only.
- The capability entry merges into `canvas-artifacts`; no file moves, no code is deleted.

### 5. Rationale

- Problem: a separate capability entry suggests a separate feature, but the three features are already listed under canvas-artifacts.
- Shape: fold the capability entry into canvas-artifacts. The skills stay pull-tier, so the 4,700 tokens are paid only when one is loaded.
- Alternative that lost: keep `visual` as a skill-only capability for accounting. It lost because the feature set is a strict subset and the arithmetic double-counts 4,700 tokens (4,700 + 7,916 = 12,616).
- Tradeoff accepted: the capability map loses a "visual" bucket, but the catalog still groups the three skills under `category: "visual"`.
- First build: no build; the merge is a catalog change. Measured by the catalog arithmetic and `bun test test/skills` (113 pass).

### 6. Fit

Merge; only the capability entry changes. The skill files and their catalog group (`category: "visual"`) stay as they are.
