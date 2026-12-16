---
feature: configuration
title: Configuration
description: Load spectre.json and spectre.jsonc from a global and a project directory, merge both, and validate on the call that needs a value.
status: built
owner: tools/definitions/routing/load.ts, tools/definitions/routing/locate.ts, tools/definitions/routing/types.ts, tools/definitions/routing/write.ts, tools/definitions/routing/order.ts, tools/definitions/routing/check.ts, spectre.json, spectre.default.json
opencode: 2.5.1
verified: 2026-12-08
issues: 227
---

# Configuration

> Resolve a model profile from a repository file, so a session spends the model the repository chose instead of the one it inherited.

**What you get**

- A repository states its model allowlist, the order those models are spent in, and one requirement per kind of task.
- A global file supplies machine-wide defaults, and the project file overrides it key by key.
- A malformed key stops the routing call with a message that names the key, and leaves every other session alone.

## At a glance

| | |
| --- | --- |
| Status | built |
| OpenCode surface | `ctx.location.directory`, `ctx.location.project.canonical`, `ctx.vcs.status`, `ctx.session.get`, `ctx.session.generate`, `ctx.model.list`, `ctx.model.default`, `ctx.session.hook`, `ctx.tool.hook`, `ctx.tool.transform` |
| Entry points | `tools.spectre.routing`, and the `spectre.json` file a user writes |
| Configuration | `spectre.json` or `spectre.jsonc` with `$schema`, `setup`, `provider`, `models`, `priority`, `crosscheck`, `profiles`, `judge`, `dictionary` |
| Tests | `test/routing/locate.test.ts`, `test/routing/load.test.ts`, `test/routing/write.test.ts`, `test/routing/order.test.ts`, `test/routing/check.test.ts`, `test/routing/tool.test.ts`, `test/routing/attachment.test.ts` |

## 1. Problem

A session starts on one model and keeps it for every task in the turn. An operator wants the cheap model for a log read and the expensive one for a design call. Without a shared file, that choice lives in each operator's head, and a subagent inherits the parent model by accident. The file has to survive three pressures. It must not stop a session that never routes a model. A wrong key must report itself in words the caller can act on. And a machine-wide preference must not overwrite the repository's own file.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Alias | A short name for one model ref, such as `muse13`. Profiles name aliases, never raw refs. |
| Allowlist | The `models` map from alias to ref, plus the `priority` list that orders it. |
| Profile | A named requirement for one kind of task, with an optional pin that overrides it. |
| Effort | The thinking rung a profile asks for, such as `low`, `high`, or `max`. |
| Table | The merged result of every config file, after decode. The tool reads tables, never files. |
| Source | A file path that contributed a table. A file that fails to decode is not a source. |
| Problem | One string naming a file and the key inside it that is wrong. |
| Starter set | `spectre.default.json` at the package root, written when a user accepts the setup question. |

```mermaid Decision path
flowchart TD
  call["tools.spectre.routing"] -->|"sessionState(ctx, sessionID)"| dir["session location.directory"]
  dir -->|"writePath(directory)"| path["the file a write targets"]
  dir -->|"configPaths(directory)"| files["global file, then project file"]
  files -->|"read, then decode"| merge["load: merge lowest precedence first"]
  merge -->|"settle: null removes a key"| loaded["Loaded: tables, sources, problems"]
  loaded -->|"no project file, no setup marker, no models"| fallback["resolveSessionDefaults"]
  fallback -->|"session names no model"| setup["status: setup"]
  fallback -->|"session names a model"| resolved["status: resolved"]
  loaded -->|"setup is declined"| declined["status: declined"]
  loaded -->|"configured"| check["priorityOf, crosscheckOf, check"]
  check -->|"no problem"| resolved
  check -->|"any problem"| problems["status: problems"]
```

The tool starts from the invoking session, not from the plugin instance. `sessionState` reads `ctx.session.get` and takes `location.directory` from the row ([host.ts](tools/definitions/routing/host.ts:29)). It walks the parent chain for a model that a child session did not choose. `configPaths` then produces at most two files, global first and project second ([locate.ts](tools/definitions/routing/locate.ts:211)). Each directory contributes one file, and the canonical `spectre.json` wins over `spectre.jsonc` beside it ([locate.ts](tools/definitions/routing/locate.ts:64)). `load` reads them in that order and folds each file into the tables, key by key. A later file's value for a key replaces the earlier one, and `priority` and `crosscheck` replace whole. A `null` value survives the fold and removes the key an earlier file set ([load.ts](tools/definitions/routing/load.ts:161)). A file that fails to decode contributes a problem and no table, and the other file still merges. `writePath` picks where a write lands, and it prefers the main worktree unless the linked worktree changed the config ([locate.ts](tools/definitions/routing/locate.ts:193)). When the worktree file and the session configuration differ, routing warns, whichever one wins. The tool asks the host for the main worktree and the dirty file, so it spawns no git ([host.ts](tools/definitions/routing/host.ts:50)).

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.directory` | the directory the prose dictionary loader reads on the call | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/plugin.ts:30` |
| `ctx.location.project.canonical` | the main worktree a linked worktree inherits from | `@opencode/plugin` `v2.5.1` `packages/schema/src/location.ts:25` |
| `ctx.vcs.status` | whether a linked worktree changed `spectre.json` or `spectre.jsonc` | `@opencode/plugin` `v2.5.1` `packages/client/src/effect/api/api.ts:3147` |
| `ctx.session.get` | the session whose `location.directory` and `model` decide which file is read | `@opencode/plugin` `v2.5.1` `packages/client/src/effect/api/api.ts:174` |
| `ctx.model.list` | the catalogue an alias is resolved against | `@opencode/plugin` `v2.5.1` `packages/client/src/effect/api/api.ts:1534` |
| `ctx.model.default` | the model used when neither the session nor its parents name one | `@opencode/plugin` `v2.5.1` `packages/client/src/effect/api/api.ts:1538` |
| `ctx.session.hook("context")` and `("prompt")` | the subagent model description, escalation shaping, and the session drift reset | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/session.ts:209` |
| `ctx.tool.hook("execute.before")` and `("execute.after")` | a config read, subagent attachment/model gate, and a config read plus child attachment metadata write after the tool call | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/tool.ts:25-36` |
| `ctx.tool.transform` | the `routing` tool registration | `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/tool.ts:64` |

OpenCode supplies the directory, the session, and the model catalogue. Spectre supplies the file format, the merge, the checks, and the write. OpenCode keeps the global config directory to itself. The plugin `Context` carries `location` and `options`, and `options` is an open record (`packages/plugin/src/effect/plugin.ts:28` at `v2.5.1`). The host computes that directory from `OPENCODE_CONFIG_DIR` and falls back to `XDG_CONFIG_HOME`, then `HOME/.config` (`packages/util/src/global.ts:79` at `v2.5.1`). Spectre repeats that precedence in the exported `globalConfigDirFrom`, because no `ctx` domain publishes it ([locate.ts](tools/definitions/routing/locate.ts:29)). #227 tracks the upstream context gap.

Registration does not read the config. `tools.update` passes a loader to the prose tool, and that loader reads the host facts and calls `load` on `prose.execute` ([tools/index.ts](tools/index.ts:25)). A prose call in a linked worktree therefore reads the main worktree's dictionary without spawning git. A malformed file cannot fail registration, because registration reads no file, and `load` returns problems as data on the call that needs a value.

## 4. Using it

### Answer the setup question

Call the tool with a task before you write a file. The first call in a repository with no config returns the starter set and asks for an answer.

```text
tools.spectre.routing({ task: "make the first routed call" })
# status: "setup", source: <the path a write would target>
```

Answer with `setup: "accepted"` to copy the starter set into the repository's `spectre.json`. Answer with `setup: "declined"` to record that this repository routes on no model.

```text
tools.spectre.routing({ setup: "accepted" })
# writes the starter set, then resolves it
tools.spectre.routing({ setup: "declined" })
# writes {"setup":"declined"} and answers status: "declined"
```

### Keep machine defaults out of the repository

Write `~/.config/opencode/spectre.json` with the models every repository may spend. Write `spectre.json` in the repository with only the keys that differ. The merge reads the global file first, so a project `models` entry replaces the global one for that alias. A `null` entry removes it.

```json
{
  "models": { "muse13": null },
  "profiles": { "mechanical": { "model": "beam" } }
}
```

### Inspect what the merge produced

Call the tool with no arguments to get every profile, the spendable allowlist in `priority` order, the crosscheck order, and the list of sources. Pass `profile` to narrow to one row.

```text
tools.spectre.routing({ profile: "worker" })
# status: "resolved", profiles: [one row], sources: [...]
```

## 5. Contract

### `tools.spectre.routing`

- **Kind:** tool
- **Signature:** `Tool.Info<typeof Input, typeof Output>`, with the input below ([index.ts](tools/definitions/routing/index.ts:30))

```ts
Schema.Struct({
  profile: Schema.optional(Schema.String),
  task: Schema.optional(Schema.String),
  setup: Schema.optional(Schema.Literals(["accepted", "declined"])),
})
```

| Parameter | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `profile` | `string` | no | absent | One profile name, to return that row alone. It skips the judge; a missing name fails closed. |
| `task` | `string` | no | absent | The task statement, for the judge to choose the profile. Required unless `profile` or `setup` is given. |
| `setup` | `"accepted" \| "declined"` | no | absent | The answer to the setup question. It writes the file and resolves. |

**Returns.** A union of four shapes ([index.ts](tools/definitions/routing/contract.ts:150)).

| `status` | Shape | When |
| --- | --- | --- |
| `resolved` | `profiles`, `models`, `crosscheck`, `sources`, `asked`, `judge`, optional `warnings` | Every check passes, or the session model supplied the defaults. A `judge: used` or named-profile answer attaches the selected row as the caller's pending choice; other answers clear it. |
| `setup` | `provider?`, `models`, `profiles`, `source` | No project file, no stored answer, and no session model. |
| `declined` | `source` | A file stores `setup: "declined"`. |
| `problems` | `problems`, optional `models` and `crosscheck` | A read or a check found at least one problem. |

**Errors.** A config problem never reaches the error channel. It arrives as `status: "problems"` with one line per problem. A decode refusal is a typed problem string, and a write the filesystem refuses is a `Tool.Error` naming the target path ([write.ts](tools/definitions/routing/write.ts:72)). A call with no task and no profile, a missing named profile, an unroutable task, and a judge failure fail closed with a `Tool.Error`. A config whose enabled profiles carry no `match` text is a `problems` answer. The setup arm asserts `edit` permission for that path before it writes, and a plain read asserts nothing ([index.ts](tools/definitions/routing/service.ts:575)).

### `spectre.json`

- **Kind:** config
- **Signature:** `Config`, decoded with `Schema.decodeUnknownSync(Config, { onExcessProperty: "error" })` ([load.ts](tools/definitions/routing/load.ts:44))

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `$schema` | `string` | absent | Accepted and ignored by every reader, written first by `serialise`. |
| `setup` | `"declined"` | absent | The stored refusal, so the question does not come again. |
| `provider` | `string` | absent | The provider the setup page opens with. |
| `models` | `Record<string, string \| null>` | `{}` | Alias to ref. `null` removes an alias an earlier file set. |
| `priority` | `string[]` | absent | The allowlist in spend order, highest first. |
| `crosscheck` | `string[]` | absent | The models that may serve a second opinion, in fallback order. |
| `profiles` | `Record<string, Profile \| null>` | the 7 defaults, when a file decoded, states no `profiles`, and stores no `setup` | One requirement per kind of task. |
| `judge` | `Judge \| null` | absent | The task classifier. Absent or no explicit `model` uses the session LLM; an explicit `model` pins the JEV decision transport. `null` removes a judge an earlier file set. |
| `dictionary` | `string \| null` | absent | A path to a local ASD-STE100 dictionary, resolved against the file that named it. |

A profile holds six optional keys, and the table of them is in [configuration.references.md](./configuration.references.md). `effort` and `model` are the requirement and its pin. `crosscheck` states the second opinion, `match` and `why` are for the human, and `agent` must name a Spectre agent ([types.ts](tools/definitions/routing/types.ts:24)).

A judge holds four optional keys. `kind` accepts only `"jev"`. `model` pins the judge model. Absent uses the active session LLM without a default model. `timeout` is a non-negative integer in milliseconds. `threshold` is the confidence below which the profile is spent one rung higher, and it is a probability in 0..1 ([types.ts](tools/definitions/routing/types.ts:47)).

**Default profiles.** Seven ship in `DEFAULT_PROFILES` ([types.ts](tools/definitions/routing/types.ts:224)). The table of all seven, with each effort and each agent, is in [configuration.references.md](./configuration.references.md). `defaultAgentFor` sends `mechanical`, `search`, and `worker` to `operator`, and every other profile to `spectre` ([types.ts](tools/definitions/routing/types.ts:221)).

**Errors.** An unknown key produces `<path>: <key.path>: Expected no excess property`. A wrong type produces the same shape with the expected type. A broken document produces `<path>: JSONC Parse error: <message>` and no position ([load.ts](tools/definitions/routing/load.ts:32)).

### Module surface

Other tools import these functions, so their shapes belong to the contract.

- `decode(path, text): { file?: File, problem?: string }` ([load.ts](tools/definitions/routing/load.ts:32))
- `loadProject(directory): Effect<Loaded>` reads the project file alone, so a page write cannot copy global settings into the repository ([load.ts](tools/definitions/routing/load.ts:120))
- `load(directory): Effect<Loaded>` returns `{ tables, sources, paths, problems, configuredProfiles }` ([load.ts](tools/definitions/routing/load.ts:161))
- `writeConfig(path, config): Effect<void, string | Tool.Error>` refuses a target that does not decode, then writes through a temporary file and a rename ([write.ts](tools/definitions/routing/write.ts:72))
- `check(tables, catalogue, defaultAgent, spectreAgents): Checked` returns `{ models, profiles, problems }` and collects every problem in one pass ([check.ts](tools/definitions/routing/check.ts:93))
- `priorityOf(models, priority)` and `crosscheckOf(models, crosscheck, fallback)` return their rows plus one problem per disagreement ([order.ts](tools/definitions/routing/order.ts:34), [order.ts](tools/definitions/routing/order.ts:92))

## 6. Lifecycle

```mermaid Registration and one call
sequenceDiagram
  participant OC as OpenCode
  participant Plugin as index.ts
  participant Tool as tools.spectre.routing
  participant Locate as locate.ts
  participant Load as load.ts
  participant Write as write.ts
  OC->>Plugin: effect(ctx)
  Plugin->>Load: load(ctx.location.directory)
  Load-->>Plugin: tables.dictionary.path
  OC->>Tool: execute(input, context)
  Tool->>OC: ctx.session.get({ sessionID })
  OC-->>Tool: location.directory and model
  Tool->>Locate: writePath(directory)
  Locate-->>Tool: target path
  alt setup is given and no source exists
    Tool->>Load: load(directory)
    Load-->>Tool: sources []
    Tool->>Write: writeConfig(path, starter or marker)
    Write-->>Tool: void, or a problem string
  end
  Tool->>Load: load(directory)
  Load->>Locate: configPaths(directory)
  Locate-->>Load: global file, project file
  Load-->>Tool: tables, sources, problems
  Tool->>OC: ctx.model.list()
  OC-->>Tool: catalogue
  Tool-->>OC: resolved, setup, declined, or problems
```

The read is per call, not per plugin instance. Each `routing` call runs `load` twice at most. The first run refuses a setup answer over an existing file, and the second produces the answer ([index.ts](tools/definitions/routing/service.ts:582), [index.ts](tools/definitions/routing/service.ts:594)). Each call replaces or clears the caller session's pending profile choice. A named profile or judge-used answer attaches one. The guard adds two read sites. One gates a new `subagent` call ([guard.ts](tools/definitions/routing/guard.ts:266)), and one runs after a tool call that moved the drift state ([guard.ts](tools/definitions/routing/guard.ts:418)). Every read site calls `load` again, so an edit lands on the next call.

The only durable state is the file. `writePath` keeps a linked worktree on the main worktree's file, unless the worktree has uncommitted changes to it ([locate.ts](tools/definitions/routing/locate.ts:193)). The tool reads those two facts from `ctx.location.project.canonical` and `ctx.vcs.status`. A test calls `load` with a fake facts object in a directory that is not a git repository ([load.test.ts](test/routing/load.test.ts:456)). The TUI keeps the git fallback, because `tui/routing/data.ts` has no plugin context ([data.ts](tui/routing/data.ts:325)). No config read happens at registration: the prose tool reads the dictionary on its own call ([tools/index.ts](tools/index.ts:25)). A config problem surfaces on the routing call that reads it, and never stops registration.

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| An unknown key in a file | `problems` page with `<path>: <key.path>: Expected no excess property` | Remove or rename the key. |
| A file that is not valid JSONC | `problems` page with the parser message and the file, and no line or column | Repair the file by hand. `Bun.JSONC.parse` gives no usable position, so `decode` reports the message alone. |
| `priority` disagrees with `models` | One line per missing, unknown, or repeated alias ([order.ts](tools/definitions/routing/order.ts:34)) | Rewrite `priority` so it names every alias once. |
| No project file, and the session names no model | `status: "setup"` with the starter set | Call again with `setup`. |
| A call names no task or profile, or a named profile is not defined | `Tool.Error` naming the missing task or `profiles.<name>` | Pass `task`, or fix the profile name. |
| The session row cannot be read | `problems` page naming the session id | Retry from a live session. |
| The target file does not decode | `writeConfig` refuses with the decode problem, and the file stands ([write.ts](tools/definitions/routing/write.ts:72)) | Repair the file, then answer the question again. |
| The target directory is not writable | The call fails with a `Tool.Error` naming the path, and no page | Fix the permission, then call again. |
| `setup` arrives when a source exists | `problems` page asking the user to remove the file first ([index.ts](tools/definitions/routing/service.ts:582)) | Remove the file, then answer. |

## 8. Evidence

All commands ran on 2026-12-08 in the repository root.

```sh
bun run docs.check -- docs/features/configuration.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
bun test test/routing/load.test.ts test/routing/write.test.ts test/routing/order.test.ts test/routing/check.test.ts
# 112 pass, 0 fail, 219 expect() calls, 4 files
```

Discovery, with a global legacy file, a project legacy file, then a canonical file beside it:

```sh
bun -e '
import { Effect } from "effect"
import { configPaths } from "./tools/definitions/routing/locate"
const root = (await Bun.$`mktemp -d -t spectre-doc`.text()).trim()
const global = `${root}/global`
const project = `${root}/project`
await Bun.write(`${global}/spectre.jsonc`, "{}")
await Bun.write(`${project}/spectre.jsonc`, "{}")
Bun.env.OPENCODE_CONFIG_DIR = global
console.log(JSON.stringify(await Effect.runPromise(configPaths(project))))
await Bun.write(`${project}/spectre.json`, "{}")
console.log(JSON.stringify(await Effect.runPromise(configPaths(project))))
'
# ["/private/var/.../global/spectre.jsonc","/private/var/.../project/spectre.jsonc"]
# ["/private/var/.../global/spectre.jsonc","/private/var/.../project/spectre.json"]
```

`oneFile` returns on the first file that exists, so a canonical file hides the legacy file beside it ([locate.ts](tools/definitions/routing/locate.ts:64)). The test `one file per directory: the canonical file wins and the legacy one is ignored` asserts the same result.

```sh
bun -e '
import { decode } from "./tools/definitions/routing/load"
console.log(decode("a/spectre.json", "{\"modelz\":{}}").problem)
console.log(decode("a/spectre.json", "{\"profiles\":{\"x\":{\"effrt\":\"low\"}}}").problem)
console.log(decode("a/spectre.json", "{ nope").problem)
console.log(JSON.stringify(decode("a/spectre.json", "{\"$schema\":\"https://x/y.json\"}")))
'
# a/spectre.json: modelz: Expected no excess property
# a/spectre.json: profiles.x.effrt: Expected no excess property
# a/spectre.json: JSONC Parse error: Expected string but found "nope"
# {"file":{"$schema":"https://x/y.json"}}
```

A broken document carries no line or column. `Bun.JSONC.parse` reports a message for `{ nope` and no position, and `decode` prefixes only the path.

Merge, with a global file and a project file that removes a model and a judge:

```sh
bun -e '
import { Effect } from "effect"
import { load } from "./tools/definitions/routing/load"
const root = (await Bun.$`mktemp -d -t spectre-doc`.text()).trim()
const global = `${root}/global`
const project = `${root}/project`
Bun.env.OPENCODE_CONFIG_DIR = global
await Bun.write(`${global}/spectre.json`, JSON.stringify({ provider: "acme", models: { a: "acme/one", b: "acme/two" }, priority: ["a", "b"], profiles: { p: { model: "a" } }, judge: { model: "acme/judge" } }))
await Bun.write(`${project}/spectre.json`, JSON.stringify({ models: { b: null, c: "acme/three" }, judge: null }))
const found = await Effect.runPromise(load(project))
console.log(JSON.stringify({ models: found.tables.models, priority: found.tables.priority, judge: found.tables.judge, provider: found.tables.provider }))
'
# {"models":{"a":"acme/one","c":"acme/three"},"priority":["a","b"],"provider":"acme"}
```

A `null` removes a model and a judge. A key that a later file omits leaves the earlier value standing ([load.ts](tools/definitions/routing/load.ts:200), [load.ts](tools/definitions/routing/load.ts:210)). The test `null removes an inherited model, and a profile that needs it says so` asserts the same. The inherited `priority` list still names `b`, which the next call reports as a missing model.

```sh
bun -e '
import { DEFAULT_PROFILES, defaultAgentFor } from "./tools/definitions/routing/types"
console.log(Object.keys(DEFAULT_PROFILES).join(","))
console.log(Object.keys(DEFAULT_PROFILES).map((k) => `${DEFAULT_PROFILES[k].effort} ${defaultAgentFor(k)}`).join(","))
'
# mechanical,search,worker,judgment,thinking,deep,refactor
# low operator,medium operator,medium operator,high spectre,xhigh spectre,max spectre,high spectre
```

```sh
bun -e '
import { Effect } from "effect"
import { serialise, writeConfig } from "./tools/definitions/routing/write"
console.log(Object.keys(JSON.parse(serialise({ $schema: "s", provider: "p", models: { b: "x/b", a: "x/a" }, priority: ["b"], setup: "declined" }))).join(","))
console.log(JSON.stringify(serialise({ models: { b: null } })))
const dir = (await Bun.$`mktemp -d -t spectre-ro`.text()).trim()
await Bun.$`chmod 500 ${dir}`
try { await Effect.runPromise(writeConfig(`${dir}/spectre.json`, { setup: "declined" })) } catch (e) { console.log(String(e).split("\n")[0]) }
const bad = (await Bun.$`mktemp -d -t spectre-bad`.text()).trim()
await Bun.write(`${bad}/spectre.json`, "{ nope")
const refused = await Effect.runPromise(Effect.match(writeConfig(`${bad}/spectre.json`, { setup: "declined" }), { onFailure: (problem) => problem, onSuccess: () => "wrote" }))
console.log(refused, "| file:", JSON.stringify(await Bun.file(`${bad}/spectre.json`).text()))
'
# $schema,provider,models,priority,setup
# "{\n  \"models\": {\n    \"b\": null\n  }\n}\n"
# Tool.Error: /private/var/.../spectre.json: EACCES: permission denied, open '/private/var/.../.spectre.json.<uuid>.tmp'
# /private/var/.../spectre.json: JSONC Parse error: Expected string but found "nope" | file: "{ nope"
```

The write refuses a target that does not decode, and the file still reads `{ nope` afterwards. The same refusal is what `answer` turns into a `problems` line. A platform refusal is a `Tool.Error`, so the call fails instead of returning a page.

The precedence and a fake facts object both answer in a directory that is not a git repository:

```sh
bun -e '
import { Effect } from "effect"
import { globalConfigDirFrom } from "./tools/definitions/routing/locate"
import { load } from "./tools/definitions/routing/load"
const root = (await Bun.$`mktemp -d -t spectre-facts`.text()).trim()
Bun.env.OPENCODE_CONFIG_DIR = `${root}/global`
await Bun.write(`${root}/main/spectre.json`, JSON.stringify({ models: { main: "acme/one" } }))
await Bun.write(`${root}/wt/spectre.json`, JSON.stringify({ models: { local: "acme/two" } }))
await Bun.write(`${root}/wt/.git`, "gitdir: nowhere\n")
const found = await Effect.runPromise(load(`${root}/wt`, { canonical: `${root}/main`, dirtyConfig: false }))
console.log(globalConfigDirFrom({ XDG_CONFIG_HOME: "/xdg" }), JSON.stringify(found.sources.map((one) => one.slice(root.length))))
'
# /xdg/opencode ["/main/spectre.json"]
```
The host lines that section 3 cites, read at the pin:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.5.1:packages/plugin/src/effect/plugin.ts | sed -n '28,31p'
# export interface Context { readonly app: App ... readonly location: Location.Info
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.5.1:packages/util/src/global.ts | sed -n '77,79p'
# Service, Effect.suspend(() => acquire({ config: process.env.OPENCODE_CONFIG_DIR ?? Path.config }))
```

Both diagrams render through `pele`, which is the renderer `docs.check` runs:

```sh
bun -e '
import { render } from "pele"
const fence = "`".repeat(3)
const page = await Bun.file("docs/features/configuration.md").text()
for (const part of page.split(fence).filter((one) => one.startsWith("mermaid")))
  console.log(render(part.slice(part.indexOf("\n") + 1)).svg.length)
'
# 9772
# 12353
```

Three statements have no runtime probe. The claim that the guard reads config after a tool call rests on the `execute.after` registration and `syncDriftAfterTool` ([guard.ts](tools/definitions/routing/guard.ts:418)). The claim that a canonical file hides the legacy file rests on `oneFile` and one test. The claim that `setup` is refused over an existing source rests on [index.ts](tools/definitions/routing/service.ts:582) and the test `the setup answer is refused when routing is already configured`.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| OpenCode holds the global config directory, and no `ctx` domain publishes it, so Spectre still repeats the host precedence in `globalConfigDirFrom`. The resolver is exported and an equivalence test pins the three environment shapes. | [locate.ts](tools/definitions/routing/locate.ts:29) against `v2.5.1` `packages/util/src/global.ts:79` and `packages/util/src/global-roots.ts:7`, [locate.test.ts](test/routing/locate.test.ts:11) | #227 |

## 10. References

- **Entry points:** `tools/definitions/routing/index.ts:30` (the tool), `spectre.json:1` (this repository's file), `spectre.default.json:1` (the starter set)
- **Internals:** `tools/definitions/routing/locate.ts:29` (`globalConfigDirFrom`), `tools/definitions/routing/locate.ts:64` (`oneFile`), `tools/definitions/routing/locate.ts:152` (`resolveProjectFile`), `tools/definitions/routing/locate.ts:193` (`writePath`), `tools/definitions/routing/locate.ts:211` (`configPaths`), `tools/definitions/routing/load.ts:32` (`decode`), `tools/definitions/routing/load.ts:120` (`loadProject`), `tools/definitions/routing/load.ts:161` (`load`), `tools/definitions/routing/types.ts:75` (`Config`), `tools/definitions/routing/types.ts:224` (`DEFAULT_PROFILES`), `tools/definitions/routing/order.ts:34` (`priorityOf`), `tools/definitions/routing/order.ts:92` (`crosscheckOf`), `tools/definitions/routing/check.ts:93` (`check`), `tools/definitions/routing/write.ts:24` (`serialise`), `tools/definitions/routing/write.ts:72` (`writeConfig`), `tools/definitions/routing/host.ts:29` (`sessionState`), `tools/definitions/routing/host.ts:50` (`configFacts`), `tools/definitions/routing/attachment.ts:41` (`rememberChoice`), `tools/definitions/routing/guard.ts:569` (the hooks), `tools/index.ts:25` (the lazy dictionary loader)
- **Tests:** `test/routing/locate.test.ts`, `test/routing/load.test.ts`, `test/routing/write.test.ts`, `test/routing/order.test.ts`, `test/routing/check.test.ts`, `test/routing/tool.test.ts`
- **Upstream:** `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/plugin.ts:30`, `packages/plugin/src/effect/session.ts:209`, `packages/plugin/src/effect/tool.ts:25-36`, `packages/plugin/src/effect/tool.ts:64`, `packages/client/src/effect/api/api.ts:174`, `packages/client/src/effect/api/api.ts:1534`, `packages/client/src/effect/api/api.ts:1538`, `packages/client/src/effect/api/api.ts:3147`, `packages/schema/src/location.ts:25`, `packages/util/src/global.ts:79`, `packages/core/src/tool.ts:636`
- **Tables:** [configuration.references.md](./configuration.references.md) holds the profile keys and the seven default profiles
- **Related:** [Architecture](../ARCHITECTURE.md), [TEMPLATE](../TEMPLATE.md)
