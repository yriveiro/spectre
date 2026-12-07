# Architecture: routing, mode, tool-system

Audited at OpenCode v2.4.5 and commit `0c5fce43340a91ecd73851c937fe882a2c90e86d`.
OpenCode source is read with `git show v2.4.5:<path>` in
`/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev`.
Costs are the catalog's UTF-8 bytes / 4 estimates unless a command says otherwise.

## routing

Verdict: **redesign**. Loaded model tokens 6,083; source tokens 46,732 (the TUI
folder only); 4 features.

### 1. Usage first

- "Use a cheaper model for the file reading part." The Spectre agent loads
  `model-router`, calls `tools.spectre.routing({ task })`, reads the `search`
  row, and spawns `subagent` with `agent: "operator"` and
  `model: "opencode-go/beam-contributor#medium"`.
- "The refactor is done, tell me what to do next." The tool's judge names a
  profile, the resolver returns the primary and crosscheck rows, and the agent
  reports the choice in one line before delegating.
- The reader opens `/routing`, sees seven profiles with their resolved model and
  cost, edits the allowlist in the page, and saves the file the resolver reads.

### 2. Data

`spectre.json` decodes to `Tables`:

- `models`: alias to `provider/model#variant`.
- `priority`: the allowlist order the resolver reads; the file's map order is
  display only.
- `crosscheck`: fallback order for the second opinion.
- `profiles`: name to `{ effort?, model?, crosscheck?, match?, why?, agent? }`.
- `judge`: `{ kind?, model?, timeout?, threshold? }`, or absent.
- `dictionary`: a path for the prose tool, carried in the same file.

The live catalogue is `Model.Info[]` normalized by `known` to
`{ providerID, id, family, rungs, cost, enabled, status, tools }`. `resolve`
turns one profile plus the kept candidates into a `Resolution`:
`{ agent, primary: Pick, crosscheck?: Pick, crosscheckProblem?, excluded[] }`.
`Pick` carries `{ alias, ref, rung, pinned, steppedUp, below, family, rungs,
cost }`. The tool's output is a union: `resolved` (profiles, models,
crosscheck, sources, asked, judge), `setup`, `declined`, `problems`.

### 3. Seams

- `ctx.model.list/default`: `packages/client/src/effect/api/api.ts:1503-1519`,
  `packages/plugin/src/effect/model.ts:25-28`. `host.ts` reads the catalogue and
  the session default.
- `ctx.session.get`: `packages/plugin/src/effect/session.ts:228-250`. `host.ts`
  walks `parentID` to the root session's model and `location.directory`.
- `ctx.session.hook("context"|"prompt")` and
  `ctx.tool.hook("execute.before"|"execute.after")`:
  `packages/plugin/src/effect/session.ts:209-225`,
  `packages/plugin/src/effect/tool.ts:26-62`, with `ModelHooks` at
  `packages/plugin/src/effect/registration.ts:19-25`. The guard rewrites the
  `subagent.model` description in `context`, resets drift in `prompt`, rejects
  a non-allowlisted spawn in `execute.before`, and advances drift in
  `execute.after`.
- `ctx.experimental.generate.decisions`:
  `packages/plugin/src/effect/plugin.ts:40-46` and
  `packages/client/src/effect/api/api.ts:1573-1580`. The JEV arm asks one
  choice question and reads `answer.choice`, `probabilities` and
  `confidence`.
- `SessionHooks["experimental.model.resolve"]`:
  `packages/plugin/src/effect/session.ts:209-217`; the host applies it per
  request and refuses a different provider at
  `packages/core/src/session/runner/model.ts:124-135`. This is the unused
  enforcement seam.
- `subagent` model input: `packages/core/src/tool/plugin/subagent.ts:33-47`;
  the host resolves `provider/model#variant` for the child at `:126` through
  `resolveModelRef` at `:243`. This is the only cross-provider seam.
- `opencode models` tool: `packages/core/src/tool/plugin/opencode.ts:245-300`.
  The host already turns a model name into a ref with variants and cost.
- TUI: `ui.router.register`, `ui.slot` (`sidebar.content`,
  `session.composer.top`, `session.panel`), `ui.dialog`, `ui.panel`,
  `ui.model.current`: `packages/plugin/src/tui/context.ts:170-212` and
  `:495-547`. `tui/routing/controller.tsx:796-900` claims those slots.

### 4. Module map

Keep, unchanged in responsibility:

- `catalogue.ts`: one `Model.Info` normalizer.
- `effort.ts`: the known effort order and the rung fit.
- `resolve.ts`: first qualifying candidate wins; cost is reported, not used to
  reorder.
- `order.ts`, `policy.ts`, `check.ts`, `types.ts`, `load.ts`, `locate.ts`,
  `write.ts`, `host.ts`: priority, the confidence escalation rule, validation,
  the file schema, the merge, path resolution, the atomic writer, and the host
  reads.

Change or delete:

- `judge.ts` `rank`/`lexicalJudge`: delete. The measured fallback is 18/42
  (42.9%) with seven of eight negatives fired; the JEV arm is 39/42 (92.9%).
- `index.ts` and `guard.ts` failure policy: a missing alias or a bad profile
  becomes a per-row `excluded`/warning and the rest of the table still routes;
  the guard enforces the aliases that resolve instead of returning early on
  `problems` (`guard.ts:169-175`).
- `types.ts` `Judge`: remove obsolete `endpoint`/`key` or accept them with an
  explicit deprecated-key message. The branch file currently fails decode on
  `judge.endpoint`, and `onExcessProperty: "error"` reports it as a problem.
- `host.ts`: register `experimental.model.resolve` and redirect a request whose
  model is outside the allowlist to the profile's resolved ref when the
  provider matches; keep `execute.before` for cross-provider and agent choice.
- `tui/routing`: keep the page; it is the only editor for the file. Its 46,732
  source tokens are a maintenance cost with no host replacement.

### 5. Rationale

Problem: routing is advisory until a guard inspects the `subagent` call, the
whole table aborts on one bad alias, and the fallback judge is weak. Shape: keep
the resolver and the JEV judge, degrade per profile, delete the lexical judge,
and enforce at the request seam the host added in 2.4.5. Alternative that lost: a
pure `experimental.model.resolve` plugin. It cannot cross providers, cannot pick
an agent, and runs per request rather than per task, so it cannot replace the
subagent seam. Tradeoff accepted: the model.resolve hook is experimental and
same-provider only; cross-provider routing still depends on the model copying
the ref. First build: per-profile degradation plus deletion of the lexical arm,
then the model.resolve registration behind the existing profile table. Measure
the first build with the routing eval on the 50 blind rows and with a probe that
removes one alias and checks the remaining profiles still resolve.

### 6. Fit

The current shape does not match: it is a whole-table validator with an
all-or-nothing `problems` answer and an advisory tool. The redesign keeps the
resolver, the config file, the JEV judge and the TUI page, and changes the
failure policy, the lexical arm and the enforcement seam.

## mode

Verdict: **keep**. Loaded model tokens 4,543; source tokens 0; 2 features.

### 1. Usage first

- "Turn on spectre mode." The reader wants the disposition and the honest-gap
  contract, not a formatting preset.
- "Summarize what you just changed." The reader wants the next action, numbered
  steps, and the outcome, not a transcript.
- "Reply with just the answer, no preamble." The reader is correcting the
  message shape, not the work.

### 2. Data

Two skill definitions: `{ id, name, description, autoinvoke: false, catalog,
path }`. `spectre-mode` is a `hub` with a one-line summary. `communication` is a
push leaf with a 23-token trigger line. The push catalog is rendered from all
definitions into the Spectre agent system prompt; the bodies are read only when
`skill({ id })` is called.

### 3. Seams

- `ctx.skill.transform(editor.add)`:
  `packages/plugin/src/effect/skill.ts:7-17`; `Skill.Info.path`:
  `packages/schema/src/skill.ts:32`.
- `ctx.agent.transform` and `Agent.Info.system`/`instructions`:
  `packages/plugin/src/effect/agent.ts:5-19`,
  `packages/schema/src/agent.ts:29-46`. The push catalog enters the system
  prompt through `agents/definitions/spectre.ts` and `skills/catalog.ts`; the
  host does not render a Spectre catalog itself.
- TUI has no seam here; mode is prompt text.

### 4. Module map

Keep `skills/definitions/spectre-mode/`, `skills/definitions/communication/`,
`skills/catalog.ts` (cap 1,500 tokens, 120-character lines) and
`agents/definitions/spectre.ts`. Nothing is deleted.

### 5. Rationale

Problem: the disposition and message shape must be available without paying for
them in every session. Shape: two skills, one hub and one push leaf, with a
single 23-token trigger line always present. Alternative that lost: put the text
in `Agent.Info.system` or `Agent.Info.instructions`. That is the host's only
place for it, and it makes all 4,543 tokens always-on with no content change.
Tradeoff accepted: the agent reads a skill body before it works; the spectre
agent prompt already requires that read. First build: already shipped. Measure
it with the recorded lexical skill eval and, later, a blind body-quality eval.

### 6. Fit

Keep: the current shape matches this sketch. The one measured defect is
`spectre-mode` firing on one negative prompt; fix the description or its trigger,
not the architecture.

## tool-system

Verdict: **keep**. Loaded model tokens 30,756; source tokens 0; 16 features.

### 1. Usage first

- "Query the brain for the routing decision." The agent calls
  `tools.spectre.brain` in Code Mode after `search("brain")` finds it.
- "Search the code for `attachRoutingGuard`." Code Mode calls
  `tools.spectre.search`, the one tool kept direct because it is the discovery
  surface.
- "Open a PR for this branch." The agent calls `tools.spectre.pr` with a
  permission of `pr`; the host asserts the permission before the body runs.

### 2. Data

Each tool is `Tool.Info`: `{ name, description, input, output, options }`.
`options` is `{ namespace: "spectre", codemode, permission }`. The registry is
16 tools in 15 folders (`search` and `ripwire` share a folder). Fifteen are in
Code Mode; `search` is direct. Six Code Mode tools carry
`codemode: { idempotent: true }`. The namespace description names every tool
and costs 200 tokens always.

### 3. Seams

- `ctx.tool.transform(editor.add)` and `editor.namespace`:
  `packages/plugin/src/effect/tool.ts:11-24`.
- `Tool.Options` and `Tool.Info`:
  `packages/schema/src/tool.ts:69-90`, `:142-160`. Spectre sets `codemode`
  true/object; it sets no `pinned`, `description`, `input` or `output`
  override.
- Code Mode catalog and runtime:
  `packages/core/src/tool.ts:927-1012`,
  `packages/core/src/tool/runtime.ts:25-44`. The host honors the CM overrides
  and leaves unpinned tools to `search()`.
- `ToolHooks`: `packages/plugin/src/effect/tool.ts:26-62`. The routing guard is
  the only consumer.
- `Tool.Context.tool` / `Calls`: `packages/schema/src/tool.ts:40-62`. No
  Spectre tool chains another.

### 4. Module map

Keep `tools/index.ts` (registration, one namespace, the inventory string) and
`tools/definitions/<id>/` (15 folders, 16 tools). Keep
`test/tools/reachable.test.ts` and `test/tools/catalog-routing.test.ts` as the
contract for no pin and namespace reachability. Nothing is deleted.

### 5. Rationale

Problem: 16 tools must be reachable without paying for every schema in every
session. Shape: one namespace, one 200-token inventory, every definition loaded
on use. Alternative that lost: pin the hot tools into the Code Mode catalog.
That spends tokens always, and the repo's tests assert no pin. Tradeoff
accepted: the 30,756 loaded tokens (21,090 of them schema) are paid whenever a
tool is loaded; the host's `codemode.input/output/description` override could
narrow that and is unused. First build: already shipped. Measure the override
first with an A/B that compares the Code Mode catalog bytes for one tool with
and without a narrow CM input/output; no such measurement exists today.

### 6. Fit

Keep: the registry, namespace and Code Mode exposure match this sketch. The only
open change is the unused CM schema override, which would alter the loaded cost
and is not measured.
