---
feature: tui
title: Spectre TUI plugin
description: Register Spectre's session panels, routing editor, and artifact gallery inside the OpenCode terminal UI.
status: built
owner: tui/index.tsx, tui/blade.tsx, tui/blade-layout.ts, tui/render.ts, tui/sidebar.tsx, tui/routing/, tui/savings/, tui/subagents/, tui/tools/, tui/skills/, tui/artifacts/, rpc.ts, skills/statistics.ts
opencode: 2.6.7
verified: 2026-12-18
issues: 185, 219, 224
---

# Spectre TUI plugin

> Five session panels, a routing editor, and an artifact gallery that render inside the OpenCode terminal UI and read the host's own data stores.

**What you get**

- Five session panels beside the prompt, each one opened from a sidebar block or the panel list.
- A routing editor that reads and writes the project's `spectre.json` without leaving the terminal.
- An artifact picker and a loopback gallery that serve published artifact bytes in Browse or a browser without a host password prompt.

## At a glance

| | |
| --- | --- |
| Status | built. All five panels, the routing editor, and the artifact surface ship |
| OpenCode surface | `context.keymap.layer`, `context.ui.slot`, `context.ui.panel.open`, `context.ui.router`, `context.ui.dialog`, `context.ui.toast`, `context.ui.format`, `context.ui.model`, `context.storage.store`, `context.data.session`, `context.data.location`, `context.data.project`, `context.client`, `context.theme`, `context.renderer` |
| Entry points | `Routing` in the palette and as `/routing`, `Artifact Search` and `Artifact Gallery` in the palette, five sidebar blocks, five `session.panel` surfaces |
| Configuration | none for the plugin. The routing editor reads and writes `spectre.json` for the session's directory, and a write follows the linked worktree's main checkout |
| Tests | `test/tui/` holds 21 files, and `test/skills/statistics.test.ts` covers the ledger |

## 1. Problem

A session spends tokens across tools, models, and subagent profiles. The OpenCode terminal UI shows the transcript, the prompt, and a sidebar, and it attributes none of that spend. A user who asks which tool cost the most leaves the terminal and reads JSON. The same user who wants to change a routing profile edits a file in an editor and loses the resolved cost while typing. Published artifacts have the same problem in another direction: they exist on the server, and the terminal offers no way to find one. The plugin puts those answers beside the prompt, where the session already is.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Panel | A named surface in the host's `session.panel` slot, opened from `context.ui.panel.open(name)` |
| Sidebar block | A collapsible summary appended to `sidebar.content`, with one `⏱` row that opens the panel. The four usage blocks cap the list at five rows |
| Blade | The shared table component. It owns the title band, sections, selection, folds, and keys, and its author supplies rows and cells |
| Render helper | `h(tag, props, ...children)`, `show(when, render)`, and `bindKeyboard(renderer, handler)`, the three primitives the panels share |
| View key | A durable `context.storage.store` key holding `{ open: boolean }`, one per block |
| Opener | The one keymap layer that registers palette commands, declared `mode: "global"` |
| Modal page | The routing editor, registered with `context.ui.router` and drawn into `context.ui.dialog` at `size: "xlarge"` |

```mermaid Architecture
flowchart LR
  subgraph OpenCode
    resolve["host.ts resolve('./tui')"]
    keymap["context.keymap.layer"]
    slots["context.ui.slot"]
    panelOpen["context.ui.panel.open"]
    data["context.data.session"]
    storage["context.storage.store"]
  end
  subgraph Spectre
    entry["spectre.ui setup"]
    opener["opener layer"]
    router["routing modal page"]
    blocks["sidebar blocks"]
    blades["blade engine"]
    gallery["artifact gallery"]
  end
  resolve -->|load| entry
  entry -->|register opener layer| keymap
  entry -->|claim 9 slots| slots
  entry -->|register page| router
  entry -->|create| gallery
  opener -->|run| router
  opener -->|run| gallery
  blocks -->|open| panelOpen
  panelOpen -->|render| blades
  blades -->|register a layer| keymap
  blocks -->|read| data
  blades -->|read| data
  blocks -->|persist| storage
```

The host resolves the package's `./tui` export to `tui/index.tsx` and calls `setup` once per load. `setup` registers the five panel controllers in a fixed order, then the artifact controller, then the opener layer. A block reads the host data domain and renders a compact summary. A click on the block's `⏱` row calls `context.ui.panel.open`, and the host then renders the matching panel into `session.panel`. The four usage blocks and their panels share one report function, so a total cannot differ between the two views. The blade builds the table from one declaration: columns, sections, a fold, and a detail region. The opener is a keymap layer rather than a component, because the command palette is itself an input mode. The routing editor takes the other path: it is a router page, drawn into a dialog, with its own layout and its own key handling. Every block writes one view key, so a collapse survives a restart. The gallery is the one surface with no slot claim, because a browser cannot render terminal cells. Its loopback origin serves only the picker, the project and filesystem API, and the page shell. An artifact byte request answers `302` and redirects to the host `Artifact.Info.url`. The host serves each file with `content-security-policy: sandbox allow-scripts` (`packages/server/src/handlers/artifact.ts:200-233`).

## 3. How it integrates with OpenCode

The pin is `@opencode/plugin` `2.6.7` (`package.json:51`). Every OpenCode citation below is `packages/...:line` at that tag, and `docs.check` resolves each one through `git show v2.6.7:<path>`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `Plugin.define({ id, setup })` | `id: "spectre.ui"` and one `setup` | `@opencode/plugin` v2.6.7 `packages/plugin/src/tui/plugin.ts:12` |
| the TUI entry specifier `<name>/tui` | `"./tui": "./tui/index.tsx"` | `package.json:10`, resolved at `packages/plugin/src/host.ts:70` |
| `context.keymap.layer` | six layers: one opener, five blade layers | `packages/plugin/src/tui/context.ts:475` |
| `context.ui.slot` | eleven claims across `sidebar.content`, `session.composer.top`, `session.panel` | `packages/plugin/src/tui/context.ts:546`, slot map at `:196` |
| `context.ui.panel.open` | opens `spectre.routing.history` from the sidebar row | `packages/plugin/src/tui/context.ts:508` |
| `context.ui.router.register` | the `Routing` page | `packages/plugin/src/tui/context.ts:502` |
| `context.ui.dialog.show` and `set` | the routing modal at `xlarge`, centered | `packages/plugin/src/tui/context.ts:401` |
| `context.ui.dialog.select` | the artifact picker | `packages/plugin/src/tui/context.ts:409` |
| `context.storage.store` | `view`, `savings.view`, `skills.view`, `subagents.view`, `tools.view` | `packages/plugin/src/tui/context.ts:37` |
| `context.data.session` | `get`, `list`, `root`, `family`, `status`, `message.list` | `packages/plugin/src/tui/context.ts:70` |
| `context.data.location` | `default()`, `model.list`, `skill.list`, and `skill.sync` | `packages/plugin/src/tui/context.ts:125` and `:140` |
| `context.client` | `rpc(SpectreRpc)`, `model.list`, `experimental.artifacts`, `server.info` | `packages/plugin/src/tui/context.ts:557` |
| `context.renderer` | raw `keypress` for the modal and its pickers | `packages/plugin/src/tui/context.ts:556` |

Registration order is load order. `setup` runs `registerRouting`, `registerTools`, `registerSavings`, `registerSubagents`, `registerSkills`, then `createArtifactsController`, then the opener layer (`tui/index.tsx:54-134`). The host sees eleven slot claims in that order, and `test/tui/page.test.ts:2103` pins the sequence. The server part registers the `spectre` RPC from `rpc.ts`, and the TUI reads `skillStatistics` and listens for `skillStatisticsChanged` over `context.client.rpc(SpectreRpc)` (`tui/skills/source.ts:15-92`). The plugin replaces no host surface. Every claim is an `append`, so the host keeps its own sidebar and panel content. The host removes a keymap layer when this plugin deactivates (`packages/plugin/src/tui/context.ts:469-473`). `setup` returns one cleanup that stops the five controllers and disposes the gallery UI server (`tui/index.tsx:126-134`). That order is not the reverse of registration, because routing registers first and stops fifth.

## 4. Using it

### Open the routing editor

Type `/routing`, or pick `Routing` from the command palette. `spectre.routing.open` carries both a palette entry and the slash name `routing` (`tui/index.tsx:28-35`). The editor opens on the session's directory. When the configured provider is unavailable, a provider picker runs first and the editor follows it (`tui/routing/controller-modal.tsx:189-211`). With no explicit `judge.model`, the profile selection bar shows the session LLM path and checks no default judge model.

### Read a session panel

Each block sits in the sidebar with its own fold. Click the `⏱` row to open the panel, then use `up` and `down` to move and `escape` to close. In the Savings and Subagents panels, where the selected row carries a nested table, `right` and `left` move the nested selection. `enter` folds the selected tool row in the Tools panel only, because that blade declares an expand line.

### Read the routing history

Open the Routing block's `⏱ see routing statistics` row. The panel lists one row per routing call, newest first, and the band under the table reads the selected call (`tui/routing/blade.tsx:74`).

### Find an artifact

Pick `Artifact Search`, or type `/artifact-search`. The picker lists the current project's artifacts. `ctrl+d` opens the selection standalone, `ctrl+o` sends it to the system browser, and `ctrl+g` opens the gallery. `ctrl+a` switches between one project and all projects, and `ctrl+f` changes the project or path (`tui/artifacts/modal.ts:32-82`). `Artifact Gallery` and `/artifact-gallery` open the gallery directly.

## 5. Contract

### `spectre.ui`

- **Kind:** plugin definition
- **Signature:** `Plugin.define({ id: "spectre.ui", setup: async (context) => cleanup })`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | `string` | yes | none | `spectre.ui`, the plugin instance id |
| `setup` | `(context: Plugin.Context) => Promise<Cleanup \| void>` | yes | none | wires the five controllers, the artifact controller, and the opener |
| `context.options` | `Readonly<Record<string, any>>` | n/a | none | present on the host context, never read under `tui/` |

- **Returns / effects:** `setup` returns `() => void`. It stops the skills, subagent, savings, and tools controllers, then `routing.stop()`, then `artifacts.dispose()`.
- **Errors:** the host calls `setup` once per load. A throw here disposes what `setup` already registered and fails this plugin.

### `blade`

- **Kind:** panel component (shared engine)
- **Signature:**

```ts
blade<Row, Picked = undefined>(spec: BladeSpec<Row, Picked>): JSX.Element

type BladeSpec<Row, Picked> = {
  context: Plugin.Context
  panel: BladePanel                  // { name, sessionID, width, focused, close }
  id: string                         // the close command is `${id}.close`
  title: string
  subtitle: () => string | undefined
  empty: () => string | undefined    // a string hides table, summary, detail, hints
  sections: () => ReadonlyArray<Section<Row>>
  columns: ReadonlyArray<Column<Row>> // exactly one column omits `width`
  expand?: (row: Row) => string
  rowKey?: (row: Row) => string
  summary: () => ReadonlyArray<SummaryLine>
  detail?: Detail<Row, Picked>
  filter?: { placeholder: string; matches: (row: Row, query: string) => boolean }
}
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `panel` | `BladePanel` | yes | none | the host's `session.panel` input, which carries `focused` and `close` |
| `context`, `id`, `title`, `subtitle`, `sections`, `summary` | see the signature | yes | none | the host context, the command namespace, the title band, the row list, and the footer lines |
| `empty` | `() => string \| undefined` | yes | none | a string replaces the whole body |
| `columns` | `Column<Row>[]` | yes | none | `header`, `cell`, `width`, `align`, `hideBelow`, `tone`. One column omits `width` |
| `expand` | `(row: Row) => string` | no | unset | the line under a row, and the `enter` binding |
| `rowKey` | `(row: Row) => string` | no | row position | keys the fold set, so a reorder keeps a row open |
| `detail` | `Detail<Row, Picked>` | no | unset | `table`, `bands`, `cap`, `labelColumn`, `indent` |

- **Returns / effects:** a full-panel element. It binds `escape` to `panel.close()`, `up` and `down` to the clamped selection, and `enter` to the fold when `expand` is set (`tui/blade.tsx:377-399`). When the spec declares a detail table, `left` and `right` move the nested selection, clamped to its first and last row (`tui/blade.tsx:204-238`). It creates its own keymap layer, so the keys vanish when the host unmounts the panel. A spec with `filter` binds `/` to a one-line input under the title rule (`tui/blade.tsx:267`). While the input owns the keyboard the layer is off, and `escape` leaves the input instead of closing the panel (`tui/blade.tsx:401`). Column widths, the section fold, and the band cap come from `tui/blade-layout.ts`, which holds no Solid code and is tested as pure data.
- **Errors:** `resolveColumns` throws `a blade declares exactly one flexible column, got ${flexible.length}` when a spec declares zero or two (`tui/blade-layout.ts:84`).

### `registerSidebarPanel` and `registerTranscriptSidebarPanel`

- **Kind:** registration helper
- **Signature:**

```ts
registerSidebarPanel(input: {
  context, panel: string, viewKey: string,
  sidebar: (slot: { sessionID, open, onToggle, onOpenPanel }) => JSX.Element,
  blade: (panel: BladePanel) => JSX.Element,
}): () => void

registerTranscriptSidebarPanel<Report>(input: {
  context, panel: string, viewKey: string,
  compute: (messages: readonly SessionMessageInfo[], boundary: string | undefined) => Report,
  sidebar: (slot: { report: () => Report, open, onToggle, onOpenPanel }) => JSX.Element,
  blade: (panel: BladePanel) => JSX.Element,
}): () => void
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `panel` | `string` | yes | none | the `session.panel` name, matched with `panel.name === input.panel` |
| `viewKey` | `string` | yes | none | the durable key, initialized to `{ open: true }` |
| `compute` | `(messages, boundary) => Report` | transcript only | none | the report both surfaces read |

- **Returns / effects:** two slot claims and a cleanup that stops the panel claim before the sidebar claim (`tui/sidebar.tsx:166-197`). The transcript variant passes `context.data.session.get(id)?.revert?.messageID` as the boundary (`tui/sidebar.tsx:224-225`), so a revert truncates the tallies.
- **Errors:** none raised. A panel name that no block opens yields a claim that never renders.

### `spectre.routing.history`

- **Kind:** panel
- **Signature:** `show(() => panel.name === "spectre.routing.history", () => routingBlade({ context, panel, judgeView }))`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `name` | `"spectre.routing.history"` | yes | none | the panel id, declared at `tui/routing/controller.tsx:14` |
| `rows` | `RoutingCall[]` | yes | none | `routingCalls(message.list(id), boundary)`, newest first |
| `columns` | `Column<RoutingCall>[]` | yes | none | `time`, `task`, `judge`, `spent` |
| `keys` | blade layer | yes | none | `escape`, `up`, `down`. No `enter`, because the spec passes no `expand` |

- **Returns / effects:** a table of routing calls and a band that reads the selected call. The modal it belongs to reads and writes `spectre.json` through `read(directory)` and `save(draft)` (`tui/routing/data.ts:325`, `tui/routing/data.ts:474`).
- **Errors:** a config that will not read shows the toast `The config could not be read: <message>` and leaves an empty draft (`tui/routing/controller-snapshot.ts:99-103`). A failed write shows the toast with the thrown message (`tui/routing/controller-modal.tsx:75-82`).

### `spectre.savings`

- **Kind:** panel
- **Signature:** `registerSavings(context): () => void`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `name` | `"spectre.savings"` | yes | none | the panel id, declared at `tui/savings/index.tsx:7` |
| `viewKey` | `"savings.view"` | yes | `{ open: true }` | the block's fold state |
| `report` | `(messages, boundary) => SavingsReport` | yes | none | `savingsUsage`, seeded with `read-shunt`, `spectre_search`, `biome`, `python` |
| `keys` | blade layer | yes | none | `escape`, `up`, `down`, and `left`/`right` for the nested selection |

- **Returns / effects:** one row per tool bucket, and a nested table of that tool's hits with `target`, `raw`, `served`, `saved`, `%`. The block hides when `totals.hits === 0` (`tui/savings/sidebar.tsx:19`).
- **Errors:** none. A message without readable savings metadata contributes no hit.

### `spectre.subagents`

- **Kind:** panel
- **Signature:** `registerSubagents(context): () => void`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `name` | `"spectre.subagents"` | yes | none | the panel id, declared at `tui/subagents/index.tsx:7` |
| `viewKey` | `"subagents.view"` | yes | `{ open: true }` | the block's fold state |
| `report` | `{ rootID, family, get, status, messages }` | yes | none | the family walk (`sessionUsage`), grouped by attached profile and agent |
| `keys` | blade layer | yes | none | `escape`, `up`, `down`, and `left`/`right` for the nested selection |

- **Returns / effects:** two sections, the main agent first and then attached profiles, forbidden runs, and compaction. A child run is booked on the attachment in the child session's metadata whose agent and ref the run spent; the current attachment matches before its history. The panel title and the sidebar title are `Spectre Profile`, the panel's label column is `profile · agent`, and the model column is a measured range with `min: 12`. Panel and sidebar rows carry a one-cell glyph for every profile — the built-in glyph, or `◇` for a custom profile — followed by the agent without the separator: `→ ⚙ operator`, `⇄ ∴ spectre`, `→ ◇ operator`; main, compaction, and forbidden rows keep `main · agent`, `compaction`, and `⚠ no profile · agent`. The detail band title keeps the full profile name beside its glyph: `▼ → ⌕ search · operator · 1 run · model`, `▼ → ◇ docs · operator · 1 run · model`. Each sidebar row shows new tokens as `+`, cached tokens as `↺`, and its cost, so a cache-heavy session does not read as raw spend. A run opens on a user prompt, or on the assistant spend after a synthetic, shell, or compaction wake when no run is open; the run cell names that opener (`↯ subagent report · <description>`, `$ <command>`, `↯ compaction`), the prompt band reads the full wake text, and a run with no recorded opener reads `(no opener in transcript)`.
- **Errors:** a child run with no matching attached profile lands in a forbidden row marked `⚠` and keeps its tokens in the totals instead of becoming a normal bucket. The panel reads child metadata, not routing config.

### `spectre.tools`

- **Kind:** panel
- **Signature:** `registerTools(context): () => void`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `name` | `"spectre.tools"` | yes | none | the panel id, declared at `tui/tools/index.tsx:7` |
| `viewKey` | `"tools.view"` | yes | `{ open: true }` | the block's fold state |
| `report` | `(messages, boundary) => Usage` | yes | none | `toolUsage`, which pro-rates each message across its tool parts |
| `keys` | blade layer | yes | none | `escape`, `up`, `down`, and `enter` for the fold |

- **Returns / effects:** columns `tool`, `calls`, `tokens`, and a share bar that hides below 46 columns. `enter` folds the by-type line, keyed by tool name so the fold survives a reorder (`tui/tools/blade.tsx:88-89`). The summary names the tokens spent in prose-only turns.
- **Errors:** none. A message with no `tokens` charges zero to each of its tool parts.

### `spectre.skills`

- **Kind:** panel
- **Signature:** `registerSkills(context): () => void`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `name` | `"spectre.skills"` | yes | none | the panel id, declared at `tui/skills/index.tsx:9` |
| `viewKey` | `"skills.view"` | yes | `{ open: true }` | the block's fold state |
| `report` | `(sessionID) => SkillReport` | yes | none | stored statistics over RPC, or `skillUsageByFamily` over the loaded family; `skillRows` joins catalog entries |
| `keys` | blade layer | yes | none | `escape`, `up`, `down`, and `/` for the filter input |

- **Returns / effects:** rows show the skills the session loaded, joined to catalog entries by id, and split primary from subagent loads with `◆` and `↳`. Columns are `skill`, `loads` (`◆ ×1 ↳ ×3`), and `via`. There is no `status` column. The `via` column lists nonzero trigger counts as `tool ×2 · prompt ×1` in tool, prompt, and direct order. `enter` has no binding. The detail band shows the selected row description under the wrapped `about` label. There is no detail table. `/` focuses the filter input under the title rule. Typing filters loaded rows by id, name, and description (`tui/skills/blade.tsx:44`). `enter` and `escape` leave the input without closing the panel. The summary reports split catalog counts (`◆ 1 / ↳ 0 of 2 loaded`), total loads, orphans, a trigger legend, and an origin legend. The server ledger stores per-root statistics in `ctx.storage` keyed by root session (`skills/statistics.ts:7`), and hooks record tool, prompt, and direct loads from primary and subagent sessions (`skills/statistics.ts:307-398`). The RPC `skillStatistics` returns the stored rows and `skillStatisticsChanged` refreshes the panel (`rpc.ts:28-41`). RPC failure falls back to the session family transcript (`tui/skills/source.ts:35-45`). The catalog sync fires once per location when `skill.list` is unset (`tui/skills/index.tsx:22-27`). It does not fire for an empty list. The sidebar block hides until the session loaded at least one skill (`tui/skills/sidebar.tsx:35`). Orphan rows stay visible and count in the summary.
- **Errors:** none. A failed or streaming `skill` call loads nothing. A failed RPC falls back to the loaded family transcript. A skill the session loaded but the catalog no longer lists keeps its own row.

### Opener and artifact commands

- **Kind:** command
- **Signature:** `opener(open, openArtifacts?, openGallery?)` returns `{ mode: "global", commands: KeymapCommand[] }`. `artifactCommands(onOpenModal, onOpenGallery)` returns two more.
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `spectre.routing.open` | `KeymapCommand` | yes | none | palette `Routing`, slash `routing` |
| `spectre.artifacts.search` | `KeymapCommand` | yes | none | palette `Artifact Search`, slash `artifact-search` |
| `spectre.artifacts.gallery` | `KeymapCommand` | yes | none | palette `Artifact Gallery`, slash `artifact-gallery` |

- **Returns / effects:** `run` opens the dialog page, the artifact picker, or the gallery. All three set `palette: true` and `group: "Spectre"`. The modal's letter keys come from `bindKeyboard(context.renderer, ...)` (`tui/routing/page.tsx:355`), not from this layer.
- **Errors:** with `experimental.artifacts` off, the picker toasts `Enable experimental.artifacts in opencode.json (or OPENCODE_FLAGS=artifacts) to view artifacts` (`tui/artifacts/filesystem.ts:237-249`).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant H as OpenCode TUI
  participant P as spectre.ui
  participant R as routing controller
  participant B as blade
  H->>P: resolve ./tui then setup(context)
  P->>R: registerRouting(context)
  R->>H: router.register(Routing)
  R->>H: slot(sidebar.content)
  R->>H: slot(session.composer.top)
  R->>H: slot(session.panel)
  P->>H: slot(4 sidebar blocks, 4 panels)
  P->>H: keymap.layer(opener)
  P->>P: createArtifactsController(...)
  H->>B: render(panel)
  B->>H: keymap.layer(escape, up, down, left, right)
  H->>P: cleanup()
  P->>R: stop()
```

The host keeps the cleanup that `setup` returns and disposes with it when the plugin unloads, in reverse order (`packages/tui/src/plugin/context.tsx:199-211`, `packages/tui/src/plugin/context.tsx:653`). A throw inside `setup` disposes what `setup` already registered before the error leaves the loader. A blade creates its keymap layer inside the component, so the host disposes the keys with the panel. `bindKeyboard` registers its handler on `keypress` and removes it in `onCleanup` (`tui/render.ts:291-314`). Durable state is exactly five view keys and, through the routing editor, the project's `spectre.json`. The five keys are JSON objects, so a restart restores the folds. Reads are live rather than polled. `context.data.session.message.list` returns the client store's array (`packages/client/src/solid/data.ts:2318`), and the client appends to it from server events. A memo over that read re-runs as a message lands.

## 7. Failure modes

| Failure | How it surfaces | What recovers it |
| --- | --- | --- |
| A blade declares zero or two flexible columns | a thrown `Error` during render | fix the spec. No runtime fallback |
| `spectre.json` will not read | toast with the reader's message, empty draft | the next successful read, or a save |
| A save fails | toast with the error, the sanitized draft stays on screen | correct the problem and save again |
| The provider in the config is unavailable | provider picker before the editor | pick a provider, or close the picker |
| The model list is empty | the block draws no rows | the host's model sync fills the list, and the next render draws the rows |
| The artifacts flag is off | toast naming `experimental.artifacts` and `OPENCODE_FLAGS` | enable the flag |
| The Browse CLI is absent | the URL opens in the system browser, and the toast names the fallback reason | install `browse` |
| A request reaches the gallery from another host | `403 Forbidden host` | none. The check is deliberate |

## 8. Evidence
```sh
bun test test/tui
# 234 pass, 0 fail, 1264 expect() calls
# Ran 234 tests across 21 files.
bun run docs.check -- docs/features/tui.md
# docs check: 1 page(s) pass frontmatter, headings, gap tables, mermaid, links, references, citations, length, and prose
grep -rn "context.options" tui/
# no match: the plugin reads no option

git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/plugin/src/host.ts | sed -n '70p'
#   const tui = entry(["tui"])

git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/plugin/src/tui/plugin.ts | sed -n '5,14p'
# export type Cleanup = () => Promise<void> | void
# export interface Definition {
#   readonly id: string
#   readonly setup: (context: Context) => Promise<Cleanup | void> | Cleanup | void
# }
# export function define(plugin: Definition) {
#   return plugin
# }

git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/client/src/solid/data.ts | sed -n '2143,2146p'
#       message: {
#         list(sessionID: string) {
#           return store.session.message[sessionID] ?? []
#         },

grep -rn "const VIEW" tui/
# tui/tools/index.tsx:9:const VIEW = "tools.view";
# tui/subagents/index.tsx:9:const VIEW = "subagents.view";
# tui/savings/index.tsx:9:const VIEW = "savings.view";
# tui/skills/index.tsx:11:const VIEW = "skills.view";
# tui/routing/controller.tsx:16:const VIEW = "view";

grep -n "setPickedAt" tui/blade.tsx
# 360:  const [pickedAtRaw, setPickedAt] = createSignal(0); | 396:              set: setPickedAt, | 542:                          setPickedAt(0); | 675:                                onMouseUp: () => setPickedAt(position),
```

Test names behind the claims: `test/tui/page.test.ts:1622` boots the entrypoint through the host's runtime plugin loader and asserts the eleven slot targets at `:2103`. `test/tui/opener.test.ts:13` asserts `mode` is `global`. `test/tui/blade.test.ts:120` asserts the full skeleton frame, and `test/tui/blade.test.ts:180` asserts the nested arrows move and clamp. `test/tui/blade-layout.test.ts:32` asserts the measured column and the flexible floor. `test/tui/savings-sidebar.test.ts:74` asserts the empty frame. `test/tui/tools-usage.test.ts:35` asserts a solo call is charged the whole message.

## 9. Gaps and friction

None measured.

## 10. References

- **Entry points:** `tui/index.tsx:52`, `tui/index.tsx:21`, `tui/artifacts/index.ts:82`
- **Internals:** `tui/blade.tsx:328`, `tui/blade-layout.ts:77`, `tui/render.ts:134`, `tui/sidebar.tsx:149`, `tui/routing/controller.tsx:23`, `tui/routing/blade.tsx:51`, `tui/savings/blade.tsx:126`, `tui/subagents/blade.tsx:46`, `tui/tools/blade.tsx:26`, `tui/skills/blade.tsx:78`, `tui/skills/usage.ts:10`, `tui/skills/index.tsx:17`, `tui/skills/source.ts:15`, `skills/statistics.ts:7`, `rpc.ts:28`, `tui/artifacts/server.ts:669`
- **Tests:** `test/tui/page.test.ts`, `test/tui/blade.test.ts`, `test/tui/blade-layout.test.ts`, `test/tui/opener.test.ts`, `test/tui/artifacts.test.ts`, `test/tui/savings-sidebar.test.ts`, `test/tui/tools-usage.test.ts`, `test/tui/skills-usage.test.ts`, `test/tui/skills-blade.test.ts`, `test/tui/skills-sidebar.test.ts`, `test/skills/statistics.test.ts`
- **Upstream:** `@opencode/plugin` v2.6.7 `packages/plugin/src/tui/plugin.ts:12`, `packages/plugin/src/tui/context.ts:469-475`, `packages/plugin/src/host.ts:70`, `packages/plugin/src/effect/rpc.ts:13-28`, `packages/plugin/src/effect/storage.ts:4-8`, `packages/tui/src/plugin/context.tsx:199-211`, `packages/client/src/solid/data.ts:2318`
- **Related:** [Architecture](../ARCHITECTURE.md), [documentation contract](../TEMPLATE.md), [feature catalog](./README.md), [plugin entrypoint](./plugin-entrypoint.md), [canvas artifacts](./canvas.md)
