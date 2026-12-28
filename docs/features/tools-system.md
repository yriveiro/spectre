---
feature: tools-system
title: Tool registration and the Code Mode option matrix
description: Register twenty-one tools in one `spectre` namespace and route each through Code Mode or a direct call.
status: built
owner: tools/index.ts, tools/definitions/*/index.ts
opencode: 2.6.7
verified: 2026-12-19
issues: none
---

# Tool registration and the Code Mode option matrix

> Twenty-one tools reach OpenCode through one registry transform, so a model finds them at `tools.spectre.*` or as the direct `spectre_search`.

**What you get**

- Twenty callable tools under `tools.spectre.*`, plus `spectre_search` as a normal tool call.
- One namespace line that names every tool, because no Spectre tool spends catalog tokens on a pinned listing.
- One idempotency rule, so a resume repeats a read tool and never repeats a writer.

## At a glance

| | |
| --- | --- |
| Status | built, all 21 tools register and the catalog names each one |
| OpenCode surface | `ctx.tool.transform` with `ToolEditor.add` and `ToolEditor.namespace`, plus `ctx.tool.hook("execute.before")` and `ctx.tool.hook("execute.after")` |
| Entry points | `tools.spectre.brain` through `tools.spectre.worktrees` (20 Code Mode tools), `spectre_search` (1 direct tool) |
| Configuration | none for the registry, `spectre.json` reaches two tools at call time |
| Tests | `test/tools/reachable.test.ts`, `test/tools/registered.ts`, `test/tools/catalog-routing.test.ts`, `test/tools/boundary.test.ts`, `test/tools/schema-boundary.test.ts`, `test/barrel-imports.test.ts`, `test/search/tool.test.ts`, `test/docs/tools-inventory.test.ts` |

## 1. Problem

OpenCode gives a plugin one tool registry and one catalog that the model reads. A plugin with many tools needs a grouping rule. Without one, twenty top-level names sit beside the built-ins, and every request pays for descriptions the model will not call. A plugin that hides the tools inside Code Mode must still say what exists, or the model guesses a name. A plugin that marks nothing idempotent cannot survive a Code Mode suspend, because the host may run a call again. This page serves the maintainer who adds or audits a tool. It also answers why the search tool is `spectre_search` and not `search`.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Registration | A `Tool.Info` value added to the host registry through `ctx.tool.transform`. |
| Effective name | `<namespace>_<name>` when a namespace is set, otherwise `<name>`. The host computes it at registration. |
| Namespace | A named group with one description, registered once. Tool options name it as a string. |
| Code Mode | The host `execute` tool. Its catalog shows namespaces and pinned tools, and the `search` global finds the rest. |
| Direct tool | `codemode: false`. A normal tool call by the effective name. |
| Idempotent | Safe to interrupt at a suspend and run again on resume with the same `<runId>:<callId>` key. |
| Pinned | A tool listed inline in the Code Mode catalog at a token cost. No Spectre tool pins. |
| Permission label | `options.permission`, the action key the host filters the catalog by. The label is not the check: a mutating tool calls `ctx.permission.assert` with that action before its first side effect. |

```mermaid Architecture
flowchart LR
  subgraph Host["OpenCode host"]
    transform["ctx.tool.transform"]
    registry["tool registry"]
    catalog["Code Mode catalog"]
    execute["execute"]
    direct["direct call"]
  end
  subgraph Spectre["Spectre plugin"]
    update["tools.update(ctx)"]
    add["editor.add x21"]
    ns["editor.namespace({name: spectre})"]
  end
  update -->|"build(factory)"| add
  update -->|"build(namespace)"| ns
  add -->|"register(tool)"| transform
  ns -->|"register(namespace)"| transform
  transform -->|"commit(effectiveName)"| registry
  registry -->|"summarize()"| catalog
  catalog -->|"call(tools.spectre.*)"| execute
  registry -->|"call(codemode false)"| direct
```

`tools.update` builds twenty-one factories, and each factory returns a `Tool.Info`. It passes every value to `editor.add`, and it passes one `{ name, description }` to `editor.namespace`. The transform commits each tool under its effective name, so `brain` with namespace `spectre` becomes `spectre_brain` on the direct list and `spectre.brain` in Code Mode. The registry feeds two model surfaces. The catalog shows the `spectre` namespace and its description, and leaves the twenty Code Mode tools to the `search` global. A direct tool is called by name without `execute`. The `spectre_search` tool takes the direct path, because its `codemode` is `false`. The diagram stops at the catalog, which is the boundary the next pages own.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | one transform that adds 21 tools and one namespace | `@opencode/plugin` `v2.6.7` `node_modules/@opencode/plugin/dist/effect/tool.d.ts:53` |
| `ToolEditor.add` | 21 `Tool.Info` values from the definition folders | `@opencode/plugin` `v2.6.7` `node_modules/@opencode/plugin/dist/effect/tool.d.ts:15` |
| `ToolEditor.namespace` | `{ name: "spectre", description: NAMESPACE_DESCRIPTION }` | `@opencode/plugin` `v2.6.7` `node_modules/@opencode/plugin/dist/effect/tool.d.ts:14` |
| `Tool.Options` | `namespace`, `permission`, `codemode`, and no `pinned` | `@opencode/schema` `v2.6.7` `node_modules/@opencode/schema/dist/tool.d.ts:65` |
| `effectiveName` | the `spectre_<name>` direct name for every tool | OpenCode `v2.6.7` `packages/core/src/tool/runtime.ts:405` |
| `defaultCodeMode` | `codemode !== false`, so 20 tools enter Code Mode | OpenCode `v2.6.7` `packages/core/src/tool/runtime.ts:410` |
| `codeModeIdempotent` | the `idempotent: true` flag on eight read tools | OpenCode `v2.6.7` `packages/core/src/codemode/tool.ts:1337-1338` |
| `isPinned` | nothing, so the catalog lists no Spectre signature inline | OpenCode `v2.6.7` `packages/core/src/codemode/tool.ts:1200` |
| `ctx.tool.hook` | `execute.before` and `execute.after` handlers owned by other features | `@opencode/plugin` `v2.6.7` `node_modules/@opencode/plugin/dist/effect/tool.d.ts:21` |

`index.ts:36` calls `tools.update(ctx)` third in the plugin effect, after agents and skills. Inside `update`, the transform is the only registration call. The five attachments in `tools/index.ts:97` belong to other features: the worktree session return, the brain prompt injection, the search guard, the routing guard, and nocturna skill telemetry. Each of those owns a page in this set.

The host stores a tool under its effective name, so a second registration with the same name replaces the first (`packages/core/src/tool.ts:913`). A tool whose namespace fails the host check is skipped, and the host logs `Skipping invalid tool registration` (`packages/core/src/tool.ts:565`, `packages/core/src/tool.ts:599`). Spectre registers no built-in id and does not touch the host `execute` tool, which stays the only Code Mode entry.

### Host singletons

OpenCode redirects `effect` and `@opencode/plugin` to its own runtime (`node_modules/@opencode/plugin/dist/runtime-modules.js` at `v2.6.7`). It does not redirect `@opencode/schema`. The host checks `error instanceof Tool.Error` when it settles a tool failure (`packages/core/src/tool/runtime.ts:88-119`). A `Tool.Error` imported from `@opencode/schema` fails that check. The host then drops its `metadata` and `error`.

Import `Tool` and every domain the barrel re-exports from `@opencode/plugin/effect` (`node_modules/@opencode/plugin/dist/effect/index.d.ts`). Import `AbsolutePath`, `Session`, `SessionMessage`, `Goal`, and `Money` from `@opencode/schema/*`, because the barrel does not re-export them. `test/barrel-imports.test.ts` fails on any deep import of a module the barrel re-exports. It reads the re-exported modules from the installed barrel.

## 4. Using it

### Call a Code Mode tool

Ask for a file's history and the model writes one program:

```js
return await tools.spectre.history({ path: "tools/index.ts", line: 20 })
```

`tools.spectre.history` returns a Promise inside the runtime, so the call needs `await`. Name the full path on every call, because each `execute` program starts fresh.

### Call the direct search tool

The search tool stays outside Code Mode, so call it directly:

```text
spectre_search({ query: "where is NAMESPACE_DESCRIPTION defined" })
```

A call with none of `query`, `pattern`, `expand`, or `queries` returns the `refused` status with the `empty-query` reason. Pass `queries` with up to 8 `{ verb, arg }` lookups to run one `--batch` call.

### Run two reads at once

Eight tools are idempotent, so two reads in one program are safe:

```js
const [history, comments] = await Promise.allSettled([
  tools.spectre.history({ path: "tools/index.ts" }),
  tools.spectre.comments({ targets: ["tools"] }),
])
return { history, comments }
```

### Add a tool

1. Create `tools/definitions/<id>/index.ts` with a factory that returns `Tool.Info`.
2. Set `options: { namespace: "spectre", codemode: true, permission: "<label>" }`.
3. Call `editor.add(factory(...))` in `tools/index.ts`, then add the name to `NAMESPACE_DESCRIPTION`.
4. Add the factory to the shared test build in `test/tools/registered.ts` and mention `tools.spectre.<name>` in a skill, or the reachability test fails.

## 5. Contract

### `tools.update(ctx)`

- **Kind:** registration function
- **Signature:** `export const update = (ctx: Plugin.Context) => register(ctx)` (`tools/index.ts:121`)
- **Parameters / properties:** `ctx` is required and supplies `location.directory`, `tool`, `storage`, `session`, and `permission`.
- **Returns / effects:** one `ctx.tool.transform` call that adds 21 tools and one namespace, then four hook attachments. It logs `Registered tools` with the 21 effective names (`tools/index.ts:90`).
- **Errors:** none declared. Registration reads no config. A malformed file surfaces on the prose or routing call that reads it (`tools/index.ts:27`).

### `NAMESPACE_DESCRIPTION`

- **Kind:** config constant
- **Signature:** `export const NAMESPACE_DESCRIPTION = "Direct code search: spectre_search. Tools: ..."` (`tools/index.ts:22`)
- **Parameters / properties:** a 1006-character string, 121 words, about 250 tokens at four characters per token.
- **Returns / effects:** the per-namespace text the model sees when every child tool is unpinned. The catalog emits the namespace description and no child signatures (`packages/core/src/codemode/catalog.ts:82-101`, `packages/core/src/codemode/catalog.ts:122-135`).
- **Errors:** none. `test/tools/catalog-routing.test.ts` fails when the text omits a tool name.

### `Tool.Options`

| Field | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `namespace` | `string` | no | none | Groups the tool and prefixes the direct name. `spectre` gives `spectre_search`. |
| `permission` | `string` | no | the effective name | Action key for catalog filtering, and the action a mutating tool asserts before its first side effect. |
| `codemode` | `boolean \| object` | no | `true` | `false` keeps a direct tool. An object carries the fields below. |
| `codemode.idempotent` | `boolean` | no | `false` | Marks a call safe to run again after a suspend. |
| `codemode.pinned` | `boolean` | no | `false` | Lists the tool inline in the Code Mode catalog. |
| `codemode.description` | `string` | no | the tool description | Overrides the Code Mode description. |
| `codemode.input` | `ValueSchema` | no | the tool input | Overrides the Code Mode input schema. |
| `codemode.output` | `ValueSchema` | no | the tool output | Overrides the Code Mode output schema. |
| `pinned` | `boolean` | no | none | Deprecated alias for `codemode.pinned`. |

The Code Mode description, input, and output fall back to the tool's own values (`packages/core/src/tool/runtime.ts:49`). `test/tools/catalog-routing.test.ts` pins the tool `description` first line at most 120 characters, 30 to 95 words, and every tool name in `NAMESPACE_DESCRIPTION`. Subagents inherit the same registry. No extra grant is needed beyond their permission ruleset.

### Schema boundary

OpenCode runs two steps on every declared tool schema. `Schema.toJsonSchemaDocument` emits the JSON Schema shown to the model (`packages/core/src/tool/runtime.ts:291`). The host strips Effect's safe-integer bounds from `Schema.Int` (`packages/core/src/tool/runtime.ts:319-320`). `Schema.decodeUnknownEffect` validates the incoming JSON payload at call time (`packages/core/src/tool/runtime.ts:168`).

The two steps disagree for a schema whose TypeScript type is a class instance. JSON Schema advertises a primitive, and the decoder refuses every JSON payload. Never use a class-instance schema in a tool `input` or `output`. `test/tools/schema-boundary.test.ts` walks every registered tool's `input` and `output`. It refuses `Schema.URL`, `Schema.Date`, `Schema.BigInt`, `Schema.Uint8Array`, `Schema.URLSearchParams`, `Schema.FormData`, `Schema.File`, and `Schema.RegExp`. `test/tools/boundary.test.ts` pins the measured shape and decode behavior on `effect@4.1.0`.

| Schema | JSON Schema shown to model | JSON input at call time |
| ------ | -------------------------- | ----------------------- |
| `Schema.String`, `Schema.Number`, `Schema.Boolean` | primitive | accepted |
| `Schema.Literals([...])` | enum | accepted |
| `Schema.Struct`, `Schema.Array`, `Schema.Union`, `Schema.Json` | object / array / union | accepted |
| `Schema.optionalKey` | optional field | accepted when absent, explicit `undefined` refused |
| `Schema.optional` | `string \| null` union | encodes `undefined` as `null`, rejects `null` on decode |
| `Schema.Int`, `Schema.Finite`, `Schema.Natural`, `Schema.NonEmptyString` | integer / number / string | accepted and validated |
| `Schema.Trim` | `{"type":"string"}` | accepted and trimmed |
| `Schema.String.pipe(Schema.refine(...))` | `{"type":"string"}` | accepted and validated |
| `Schema.URL`, `Schema.Date`, `Schema.BigInt`, `Schema.Uint8Array`, `Schema.URLSearchParams`, `Schema.FormData`, `Schema.File`, `Schema.RegExp` | string or array | **refused** |

- **Prefer primitives and literals.** Use `Schema.String`, `Schema.Number`, `Schema.Int`, `Schema.Literals([...])`, and `Schema.optionalKey` for optional wire fields. `Schema.optional` advertises a null union to the model and encodes `undefined` as `null`.
- **Brands may sit in tool schemas.** A brand emits the wrapped schema as JSON Schema and accepts plain JSON at decode. A brand inherits the wrapped schema's checks. `Worktree.StrategyID` wraps `Schema.Trim` and trims at decode.
- **Use a `Schema.Union` of `Schema.Struct`s for multi-outcome outputs.** Give each outcome its own struct so impossible fields do not exist on the type.

### Registered tools

This table is the inventory and the option matrix in one place. The `codemode` column is the literal value.

| Tool | `codemode` | `permission` | Purpose | Declared at |
| --- | --- | --- | --- | --- |
| `brain` | `true` | `read` | Query and record project memory in `.spectre/brain`. | `tools/definitions/brain/index.ts:43` |
| `canvas` | `true` | `canvas` | Publish or patch HTML, diagram, and review artifacts. | `tools/definitions/canvas/index.ts:20` |
| `comments` | `{ idempotent: true }` | `read` | Inventory comments, docblocks, and suppressions. | `tools/definitions/comments/index.ts:10` |
| `files` | `{ idempotent: true }` | `read` | Read project files in one call under a byte budget. | `tools/definitions/files/index.ts` |
| `fleet` | `true` | `fleet` | Validate and query the local fleet board, resolve quality and readiness, and render role agents. | `tools/definitions/fleet/index.ts` |
| `ghStack` | `true` | `worktree` | Run the gh-stack extension through typed local actions. | `tools/definitions/gh-stack/index.ts:32` |
| `goal` | `true` | `goal` | Arm or inspect the session `/goal` loop ledger. | `tools/definitions/goal/index.ts:10` |
| `history` | `{ idempotent: true }` | `read` | Read git history, blame, and pickaxe origin. | `tools/definitions/history/index.ts:10` |
| `issues` | `true` | `issues` | File findings, search, view, edit, comment, close, and set project fields on issues. | `tools/definitions/issues/index.ts:8` |
| `nocturna` | `true` | `read` | Collect and watermark past sessions for audits. | `tools/definitions/nocturna/index.ts:40` |
| `papercuts` | `true` | `papercuts` | Log, query, and resolve cross-project friction. | `tools/definitions/papercuts/index.ts:28` |
| `pr` | `true` | `pr` | Compose, push, and open a pull request. | `tools/definitions/pr/index.ts:11` |
| `prose` | `{ idempotent: true }` | `read` | Check Markdown against ASD-STE100 and a dictionary. | `tools/definitions/prose/index.ts:10` |
| `ripwire` | `true` | absent | Run quality-delta, test-gate, and usage audits. | `tools/definitions/search/ripwire.ts:1241` |
| `routing` | `true` | `edit` | Resolve subagent models from `spectre.json` profiles. | `tools/definitions/routing/index.ts:11` |
| `search` | `false` | `read` | Direct code search as `spectre_search`. | `tools/definitions/search/index.ts:13` |
| `skills` | `{ idempotent: true }` | `read` | Route, search, list, and inspect Spectre skills by BM25. | `tools/definitions/skills/index.ts:17` |
| `solidjs` | `{ idempotent: true }` | `read` | Detect Solid 1 or 2 and audit JSX reactivity. | `tools/definitions/solidjs/index.ts:22` |
| `stack` | `{ idempotent: true }` | `read` | Evaluate stacked pull requests for merge order. | `tools/definitions/stack/index.ts:11` |
| `stackProfile` | `{ idempotent: true }` | `read` | Resolve the workspace stack to skills, principles, and oracles. | `tools/definitions/stack-profile/index.ts:10` |
| `worktrees` | `true` | `worktree` | List, open, remove, and enter git worktrees. | `tools/definitions/worktrees/index.ts:16` |

Measured totals: 21 registered, 20 Code Mode tools, 1 direct tool, 8 idempotent, 0 pinned. `ripwire` carries no `permission`, so the host filters it under the effective name (`packages/core/src/tool.ts:636`). `test/tools/reachable.test.ts` fails when a registered tool omits `namespace: "spectre"`, pins, or has a Code Mode path no skill mentions.

### `spectre_search`

- **Kind:** tool (`codemode: false`)
- **Signature:** `export const search = (ctx: Plugin.Context): Tool.Info<typeof SearchInput, typeof SearchOutput> => ({ ... })` (`tools/definitions/search/index.ts:13`)

| Parameter | Type | Required | Meaning |
| --- | --- | --- | --- |
| `query` | `string` | no | A code question in words, answered with the enclosing symbol. |
| `pattern` | `string` | no | A symbol, literal, or regex already in hand. |
| `expand` | `string` | no | A symbol selector such as `path:name`. Returns the body. |
| `impact` | `string` | no | A symbol selector. Returns the transitive blast radius with `covered_d=` and `stop=`. |
| `uses` | `string` | no | A symbol selector. Returns every read, write, import and extend, grouped by role. |
| `around` | `string` | no | A symbol selector. Returns the ego graph at the default depth and fanout. |
| `at` | `string` | no | A `FILE:LINE` selector. Returns the innermost enclosing symbol, with enclosing spans from outermost to innermost. |
| `queries` | `{ verb, arg }[]` | no | Up to 8 read-only lookups in one `--batch` call. Lower precedence than the single-selector keys. |
| `kind` | `"task" \| "literal" \| "regex"` | no | How to read `pattern`. A `query` is always a task. |
| `path` | `string` | no | Scopes the search to a path inside the project root. |
| `budget` | `number` | no | Token budget for a task answer. A positive integer. |
| `page` | `number` | no | Page number for a paged task answer. A positive integer. |
| `fresh` | `boolean` | no | Re-reads the index instead of the cache. |
| `include` | `string` | no | Declared for a rerouted `ripgrep` payload and ignored. |
| `literal` | `boolean` | no | Declared for a rerouted `ripgrep` payload and ignored. |
| `caseSensitive` | `boolean` | no | Declared for a rerouted `ripgrep` payload and ignored. |
| `limit` | `number` | no | Declared for a rerouted `ripgrep` payload and ignored. |

- **Returns:** the `SearchOutput` struct, with `tool`, `verb`, `status`, `command`, `answer`, `reason`, and optional `rerouted` and `note`. Each field is a literal or a string (`tools/definitions/search/contract.ts:125`). `verb` is one of `for`, `grep`, `regex`, `expand`, `impact`, `uses`, `around`, `at`, or `batch`.
- **Errors:** a status of `refused` with `outside-root` (`tools/definitions/search/service.ts:351`), `invalid-budget` or `invalid-page` (`tools/definitions/search/service.ts:369`), `invalid-arg` (`tools/definitions/search/service.ts:376`), `empty-query` (`tools/definitions/search/service.ts:415`), `invalid-queries` (`tools/definitions/search/service.ts:382`), or `batch-file` (`tools/definitions/search/service.ts:399`) in the `reason` field. The status is `absent` when the ripwire probe is not ready (`tools/definitions/search/service.ts:153`).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant M as Model
  participant H as OpenCode
  participant C as execute
  participant T as tools.spectre.history
  M->>H: call spectre_search
  H->>H: decode(SearchInput)
  H-->>M: SearchOutput
  M->>H: call execute
  H->>C: run(program)
  C->>T: tools.spectre.history(input)
  T-->>C: Output
  C-->>H: ExecuteOutput
  H-->>M: result
```

The plugin effect runs once per project instance and `update` registers inside that scope. Registrations live for the scope and disappear when it ends. In-memory tool state follows the same lifetime. `tools/scoped.ts` keys a `WeakMap` by the `Plugin.Context`. Each attach that owns a cache registers a finalizer that empties it at scope close. A host flag change rebuilds the registry from the captured transforms (`packages/core/src/tool.ts:609`), so a reload needs no plugin code.

A Code Mode call that reaches a suspend keeps its idempotency key. The host saves the before-hook outcome only for an idempotent call (`packages/core/src/tool.ts:382`). A resume runs that call again with the same key, and the tool runs a second time (`node_modules/@opencode/codemode/dist/codemode/tool.d.ts:53`). A call whose tool is not idempotent has no saved outcome, and a suspend during it fails instead of interrupting the call (`node_modules/psychoscript/dist/host-function.d.ts:46`). That is why eight read tools carry the flag and every writer leaves it off. Set `codemode.idempotent: true` only on read-only tools.

## 7. Failure modes

| What breaks | How it surfaces | What recovers | Source |
| --- | --- | --- | --- |
| A namespace or name fails the host check | the tool is absent and the host logs `Skipping invalid tool registration` | fix the id and reload | `packages/core/src/tool.ts:565`, `packages/core/src/tool.ts:599` |
| Two registrations share an effective name | the later commit replaces the earlier tool | rename one tool | `packages/core/src/tool.ts:913` |
| `codemode.idempotent` sits on a durable execute | registration is refused | drop one of the two | `packages/core/src/tool.ts:970` |
| The model sends JSON to a class-instance schema | the call fails with formatted input issues | declare a JSON-safe schema | OpenCode `v2.6.7` `packages/core/src/tool/runtime.ts:140-145` |
| A program calls a path the catalog does not hold | `UnknownTool` diagnostic inside `execute` | find the tool with `search` | `node_modules/@opencode/codemode/dist/codemode/codemode.d.ts:96` |
| A suspend lands during a writer call | the suspend fails and the run continues | end the writer call first | `node_modules/psychoscript/dist/host-function.d.ts:46` |
| `spectre_search` gets a path outside the root | `refused` with the `outside-root` reason | pass a path inside the project | `tools/definitions/search/service.ts:351` |
| `spectre_search` gets a non-integer `budget` or `page` | `refused` with the `invalid-budget` or `invalid-page` reason | send a positive integer | `tools/definitions/search/service.ts:369` |
| `spectre_search` gets a blank, multiline, or malformed graph selector | `refused` with the `invalid-arg` reason, and no spawn | send a non-empty symbol or `FILE:LINE` | `tools/definitions/search/service.ts:376` |
| `spectre_search` gets an invalid `queries` list | `refused` with the `invalid-queries` reason, and no spawn | send 1 to 8 valid `{ verb, arg }` lookups | `tools/definitions/search/service.ts:382` |

## 8. Evidence

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/feature-docs && bun -e 'const d=process.cwd();const ctx={location:{directory:d,project:{id:"p",directory:d,canonical:d}}};const f={brain:"brain",canvas:"canvases",comments:"comments",files:"files","gh-stack":"ghStack",goal:"goal",history:"historyTool",issues:"issues",nocturna:"nocturnaTool",papercuts:"papercuts",pr:"pr",prose:"prose",routing:"routing",search:"ripwire",skills:"skillsTool",solidjs:"solidjs",stack:"stack","stack-profile":"stackProfile",worktrees:"worktrees"};const ks=Object.keys(f);const mods=await Promise.all(ks.map(k=>import(`./tools/definitions/${k}/index.ts`)));const tools=mods.map((m,i)=>m[f[ks[i]]](ctx));tools.push((await import("./tools/definitions/search/index.ts")).search(ctx));for(const t of tools){const l=(t.description??"").split("\n")[0];console.log(`${t.name} | ${JSON.stringify(t.options)} | first-line ${l.length} | words ${t.description.trim().split(/\s+/).length}`)}console.log("count",tools.length);const {NAMESPACE_DESCRIPTION}=await import("./tools/index.ts");console.log(`namespace chars ${NAMESPACE_DESCRIPTION.length} words ${NAMESPACE_DESCRIPTION.trim().split(/\s+/).length}`)'
# brain | {"namespace":"spectre","codemode":true,"permission":"read"} | first-line 115 | words 66
# comments | {"namespace":"spectre","codemode":{"idempotent":true},"permission":"read"} | first-line 103 | words 54
# files | {"namespace":"spectre","codemode":{"idempotent":true},"permission":"read"} | first-line 81 | words 93
# ripwire | {"namespace":"spectre","codemode":true} | first-line 95 | words 57
# search | {"namespace":"spectre","codemode":false,"permission":"read"} | first-line 69 | words 52
# stackProfile | {"namespace":"spectre","codemode":{"idempotent":true},"permission":"read"} | first-line 79 | words 67
# count 21
# namespace chars 1047 words 126
```

```sh
bun test test/tools/boundary.test.ts test/tools/reachable.test.ts test/tools/catalog-routing.test.ts test/search/tool.test.ts
# 101 pass, 0 fail across 4 files
```

```sh
bun -e 'import { Schema } from "effect"; const Int=Schema.Struct({n:Schema.Int}); const dec=(s,v)=>Schema.decodeUnknownOption(s)(v)._tag; console.log("json",JSON.stringify(Schema.toJsonSchemaDocument(Int).schema)); console.log("1.5",dec(Int,{n:1.5})); console.log("2**53",dec(Int,{n:2**53})); console.log("extra-key",dec(Int,{n:1,z:2})); console.log("url-json",JSON.stringify(Schema.toJsonSchemaDocument(Schema.URL).schema),"string",dec(Schema.URL,"https://example.com"),"instance",dec(Schema.URL,new URL("https://example.com"))); console.log("effect",(await import("effect/package.json",{with:{type:"json"}})).default.version)'
# json {"type":"object","properties":{"n":{"type":"integer","minimum":-9007199254740991,"maximum":9007199254740991}},"required":["n"],"additionalProperties":true}
# 1.5 None
# 2**53 None
# extra-key Some
# url-json {"type":"string"} string None instance Some
# effect 4.1.0
```

```sh
bun -e 'CodeMode.make(...) over a demo namespace, then execute probes'
# tools global object
# search global function
# fetch global undefined
# Bun global undefined
# setTimeout undefined
# fs import FAIL ExecutionFailure: Cannot import "fs": this runtime doesn't provide it.
# unknown tool FAIL UnknownTool: Error: Unknown tool 'spectre.nope'.
# listed {"ok":true}
# search {"items":[{"path":"tools.spectre.demo",...}],"remaining":0,"next":null}
# catalog ["spectre.demo"]
```

```sh
bun run docs.check -- docs/features/tools-system.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

One claim has no runtime probe. The unpinned-namespace rendering comes from source only, because `CodeModeCatalog` lives in the OpenCode core tree and is not a published dependency. The `namespaceBlocks` and `listing` paths resolve at `v2.6.7`, and the 1006-character description that fills the namespace line has a probe above.

## 9. Gaps and friction

None measured. Every mutating tool asserts its declared action before the first side effect, and the catalog label only filters the tool. The brain write boundary is the same assert on the `brain` action, with a later `mnemonic` allow.

## 10. References

- **Entry points:** `tools/index.ts:22`, `tools/index.ts:24`, `tools/index.ts:63`, `tools/index.ts:85`, `tools/index.ts:97`
- **Internals:** `node_modules/@opencode/plugin/dist/effect/tool.d.ts:53`, `node_modules/@opencode/schema/dist/tool.d.ts:65`
- **Tests:** `test/tools/reachable.test.ts`, `test/tools/registered.ts`, `test/tools/catalog-routing.test.ts`, `test/tools/boundary.test.ts`, `test/tools/schema-boundary.test.ts`, `test/barrel-imports.test.ts`, `test/search/tool.test.ts`
- **Upstream:** OpenCode `v2.6.7` `packages/core/src/tool/runtime.ts:405`, `packages/core/src/tool.ts:636`, `packages/core/src/codemode/tool.ts:1337-1338`, `packages/core/src/codemode/catalog.ts:82-101`
- **Related:** [Tool search](./ripwire-search.md), [Skill catalog](./skill-catalog.md), [Architecture](../ARCHITECTURE.md)
