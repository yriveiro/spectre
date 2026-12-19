---
feature: ripwire-search
title: Code search, the ripwire tool, and the landing gates
description: Answer a code question through ripwire, reroute a code-shaped ripgrep call, and gate a landing on a measured delta.
status: built
owner: tools/definitions/search/index.ts, tools/definitions/search/ripwire.ts, tools/definitions/search/views.ts, tools/definitions/search/wire.ts, tools/definitions/search/apply.ts, tools/definitions/search/policy.ts, tools/definitions/search/contract.ts, tools/definitions/search/measure.ts, tools/definitions/search/cohort.ts, tools/definitions/search/receipt.ts, tools/definitions/search/shunt.ts, tools/definitions/search/signals.ts, tools/definitions/search/state.ts, tools/definitions/search/legend.ts, tools/definitions/search/probe.ts, tools/definitions/search/run.ts, tools/definitions/search/root.ts, tools/definitions/search/binary.ts, skills/definitions/ripwire/SKILL.md
opencode: 2.6.3
verified: 2026-12-18
issues: none
---
# Code search, the ripwire tool, and the landing gates
> Answer code questions through the ripwire code index, steer a code-shaped `ripgrep` call to the index, and hold a commit until the change is measured. It is for a Spectre-mode session that edits code.

**What you get**

- One call that answers a code question with the enclosing symbol and its call graph, instead of a list of matching lines.
- A guard that reroutes a code-shaped `ripgrep` or shell search once and leaves a plain-text search alone.
- A landing gate that refuses the first commit, push, or pull request until a fresh reach-grade check covers every edited code path.

## At a glance
| | |
| --- | --- |
| Status | built, and it depends on an external `ripwire` binary at version 0.7.2 or later |
| OpenCode surface | `ctx.tool.hook("execute.before")`, `ctx.tool.hook("execute.after")`, `ctx.session.hook("context")`, `ctx.session.hook("compaction")`, `ctx.permission.assert`, `ctx.storage`, `ctx.session.get`, `ctx.session.instructions.entry`, `ctx.location` |
| Entry points | the `spectre_search` tool, the `spectre.ripwire` tool, the `ripwire` skill |
| Configuration | `SPECTRE_RIPWIRE` (binary override), `SPECTRE_SHUNT_MIN_LINES` (default 350), `TMPDIR` (legend-seen and batch temp files). No `spectre.json` keys |
| Tests | `test/search` (27 files, 550 tests), `test/ripwire-first.test.ts` (11 tests) |

## 1. Problem
A session asks where a symbol lives and the only instrument it holds is `ripgrep`. The answer arrives as hundreds of matching lines with no enclosing symbol, so the model reads five files to answer one question. Every one of those reads costs context, and the fifth read usually answers a question the first line already implied. The same session then edits a function and commits, with nothing measured between the edit and the commit. A quality regression reaches the branch because no step asked for a number. The user is the person reading that pull request a week later.

## 2. Mental model
| Term | Meaning | Source |
| --- | --- | --- |
| Instrument | the `ripwire` binary, version 0.7.2 or later, on `PATH` or named by `SPECTRE_RIPWIRE` | `tools/definitions/search/probe.ts:6` |
| Verb | the ripwire subcommand a call runs: `--for`, `--grep`, `--regex`, `--expand`, `--impact`, `--uses`, `--around`, `--at`, or `--batch` | `tools/definitions/search/policy.ts:1427` |
| Route | the ask kind the tool maps to a verb: `task`, `literal`, `regex`, `expand`, `impact`, `uses`, `around`, `at`, `batch` | `tools/definitions/search/policy.ts:36` |
| Answer status | `answered`, `empty` (no hits, not proof of absence), `partial` (the graph left edges unresolved), `absent` (no instrument), `refused` (the binary failed or the ask was invalid) | `tools/definitions/search/run.ts:6` |
| Reroute | a `ripgrep` or shell search renamed in place to `spectre_search`, once per pattern | `tools/definitions/search/apply.ts:133` |
| Gate | a refusal that spends once and then passes every later call | `tools/definitions/search/policy.ts:1226` |
| Memory | one per-session record of asks, reads, edits, and measurements, held in process | `tools/definitions/search/state.ts:7` |
| Shunt | a large file `read` whose result the host replaces for the next turn with a signature map, or with an outline of the top three ranked symbols when the file is huge and code; a markdown read keeps the signature map | `tools/definitions/search/apply.ts:678` |

```mermaid Architecture
flowchart TD
  call["model call: ripgrep, shell, read, edit, git commit"] -->|"decide ask, memory, health"| gate["the policy rule"]
  gate -->|"absent or stale"| native["pass: no-instrument, native tools run"]
  gate -->|"code-shaped text"| reroute["reroute: event.tool = spectre_search"]
  gate -->|"plain text, log, doc, short pattern"| plain["pass: plain-text"]
  gate -->|"first code read"| refuseRead["refuse: read gate, once per session"]
  gate -->|"landing with an unmeasured edit"| refuseLand["refuse: land gate, once per session"]
  gate -->|"recursive rm of .spectre"| refuseDelete["refuse: .spectre delete, every call"]
  gate -->|"cat or head of a large file"| refuseShell["refuse: shell read, once per file"]
  reroute -->|"assert grep then read, mark rerouted"| tool["spectre_search"]
  tool -->|"probe not ready"| absent["answer: absent, with the install line"]
  tool -->|"run verb, widen thin coverage"| answer["answer: answered, empty, partial, refused"]
  answer -->|"record usage, legend-seen"| record["ctx.storage and TMPDIR"]
  answer -->|"prefix sentinel"| settle["the ripgrep call reads as answered"]
```

The guard reads every tool call, and `decide` turns one ask into one verdict. A call with no instrument passes as `no-instrument`, so a machine without ripwire still runs the native tools. A code-shaped text pattern reroutes through `event.tool` and `event.input`, which the host allows a hook to change. A plain-text pattern passes, and so does a pattern under three characters. The read gate refuses a code read while the session holds no index answer, then spends itself. The landing gate refuses the first landing while a code edit is unmeasured, then spends itself. The delete refusal never spends. The shell refusal spends once per file. `spectre_search` runs the verb and reports one of five statuses. A rerouted call gains a sentinel, so the model learns that the index answered its `ripgrep`. The answer also writes a usage record and a legend-seen file.

## 3. How it integrates with OpenCode
| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | two `Tool.Info` values, `search` and `ripwire`, added to the `spectre` namespace | `packages/plugin/src/effect/tool.ts:64` |
| `ctx.tool.hook("execute.before")` | the guard, which reroutes and refuses before a tool runs | `packages/plugin/src/effect/tool.ts:26` |
| `ctx.tool.hook("execute.after")` | the usage record, the legend-seen write, the shunt signature map or outline, and the post-edit contract receipt | `packages/plugin/src/effect/tool.ts:36` |
| `ctx.session.hook("context")` | the search rule as the last system part, and `grep` renamed to `ripgrep` in the request | `packages/plugin/src/effect/session.ts:226` |
| `ctx.session.hook("compaction")` | one orient bit for the next Spectre context, which writes the handoff | `packages/plugin/src/effect/session.ts:227` |
| `ctx.permission.assert` | a `read` assert on the scoped path, and the two asserts a reroute needs | `packages/plugin/src/effect/permission.ts:32` |
| `ctx.storage.get/set` | one usage record per project under `usage:<projectID>` | `packages/plugin/src/effect/storage.ts:5` |
| `ctx.session.get` | the session directory and the parent id, so a moved session searches its own tree | `packages/plugin/src/effect/session.ts:242` |
| `ctx.session.instructions.entry.put/remove` | the end-of-work nudge under `spectre.end-of-work`, and the compaction handoff under `spectre.orient` within the 256 KiB cap | `packages/plugin/src/effect/session.ts:262`, `packages/schema/src/instruction-entry.ts:30`, `packages/protocol/src/groups/session.ts:767` |
| `ctx.location.project.id` | the project key of the usage record | `packages/schema/src/location.ts:22` |
| `Tool.Options.codemode` | `false` for `spectre_search`, `true` for `spectre.ripwire` | `packages/schema/src/tool.ts:80` |

`tools/index.ts` adds both tools in the third load step (`tools/index.ts:74`) and then calls `attachSearch`, which registers the four hooks (`tools/index.ts:93`). `tools.update` registers the tools before the hooks, so the reroute target comes first in the load order. Every hook registration returns a `Registration` inside the plugin scope, so a project instance owns them and the host disposes them when that scope closes (`packages/plugin/src/effect/registration.ts:12`). The guard runs only for the seven Spectre agents, because it reads `isSpectre(event.agent)` first (`tools/definitions/search/apply.ts:350`). A call from any other agent passes through untouched, and the `file`-to-`path` repair runs only after that gate. The catalogue and compaction hooks likewise return early for any other agent (`tools/definitions/search/apply.ts:731`).

The catalogue rewrite works because the host resolves a renamed tool by object identity. A hook that invents a tool object sees it dropped. So `shape` moves the existing `grep` entry to the `ripgrep` key and mutates its description in place (`tools/definitions/search/catalogue.ts:22`, `packages/core/src/session/model-request.ts:485`). Spectre never patches the tool registry after startup and never claims a built-in id. The end-of-work nudge does not touch `event.system`. It lives in a durable instruction entry, so the system part stays byte-identical across edits (`tools/definitions/search/apply.ts:731`).

## 4. Using it
### Ask a question
```ts
spectre_search({ query: "where is the routing guard attached" })
```

The tool runs `ripwire <root> --for=<query>` and returns the ranked symbols. Ripwire caps its first page at 7,000 bytes for a lookup and 10,000 for an exploratory question, and `next=` serves the rest.

### Search a symbol or open a body
```ts
spectre_search({ pattern: "attachSearch", path: "tools/index.ts" })
spectre_search({ expand: "tools/definitions/search/index.ts:search" })
```

A pattern runs as a literal `--grep`. Add `kind: "regex"` for a pattern, and `expand` for one symbol body. A long body arrives as a window, with `next=` and `full_next=` for the rest. `impact`, `uses`, `around`, and `at` run the graph verbs `--impact=`, `--uses=`, `--around=`, and `--at=`. Pass `queries` with up to 8 `{ verb, arg }` lookups to run one `--batch` call, which answers each lookup with its own `ok` or `err`.
### Answer a rerouted call
```ts
ripgrep({ pattern: "attachSearch" })
```

The guard renames this call to `spectre_search` and asserts the `grep` and `read` permissions first. The answer starts with the sentinel line, and `rerouted: true` in the output says the rename happened.
### Land a measured change
```ts
execute(() => tools.spectre.ripwire({ action: "check" }))
```

The `check` call satisfies the gate when both exits ran after the last edit and the scope covers every edited path. With `range`, no edited path may be dirty in the working tree. A shell `ripwire` run writes no measurement, so the landing gate stays closed until `check` runs.
### Audit the sessions
```ts
execute(() => tools.spectre.ripwire({ action: "report" }))
```

`report` reads the stored usage records and lists each session that skipped a ripwire verb, with the verb it missed. A fanout finding counts worker spawns only (`spectre`, `spectre-lean`, `operator`, `wraith`), and a stored record from before that rule keeps its old count. When at least one record carries a `cue` tag, `report` also returns `comparison` and appends its cohort summary: `cues` and `no-cues` session counts, first-touch lookup-first rates, missed-verb rates, and a verdict of `keep`, `inert`, or `insufficient`. A ready session's cue is marked from the shaped context rule, and each usage row records `cue` plus the first code read's `firstTouch` (`lookup-first` or `read-first`). Untagged records leave the report bytes unchanged.

## 5. Contract
### `spectre_search`
- **Kind:** tool, direct call (`codemode: false`)
- **Signature:** `tools/definitions/search/index.ts:13`, with the input schema at `tools/definitions/search/contract.ts:58`

```ts
export const search = (ctx: Plugin.Context): Tool.Info<typeof SearchInput, typeof SearchOutput> => ({
  name: "search",
  description: CONTRACT.search,
  input: SearchInput,
  output: SearchOutput,
  options: { namespace: "spectre", codemode: false, permission: "read" },
});
```

- **Parameters / properties:** every field is optional, and each one carries a description annotation in source.

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `query` | `string` | no | none | a code question, run as `--for` |
| `pattern` | `string` | no | none | a symbol or literal already in hand, run as `--grep` |
| `expand` | `string` | no | none | a `path:name` selector, run as `--expand` |
| `impact` | `string` | no | none | a symbol selector, run as `--impact` |
| `uses` | `string` | no | none | a symbol selector, run as `--uses` |
| `around` | `string` | no | none | a symbol selector, run as `--around` at the default depth and fanout |
| `at` | `string` | no | none | a `FILE:LINE` selector, run as `--at=`, naming the innermost enclosing symbol with enclosing spans from outermost to innermost |
| `queries` | `{ verb, arg }[]` | no | none | up to 8 read-only lookups in one `--batch` call, lower precedence than the single-selector keys |
| `kind` | `"task" \| "literal" \| "regex"` | no | `"literal"` | how to read `pattern` |
| `path` | `string` | no | the project root | the scope of the search |
| `budget` | `number` | no | ripwire's page cap | a token budget, passed as `--token-budget` |
| `page` | `number` | no | 1 | a page of a task answer, passed as `--page-bytes=12000:<page>` |
| `fresh` | `boolean` | no | false | adds `--no-cache` |
| `include`, `literal`, `caseSensitive`, `limit` | several | no | none | accepted so a rerouted `ripgrep` payload decodes, then ignored |

- **Returns / effects:** a `SearchOutput` with `tool`, `verb`, `status`, `command`, `answer`, an optional `rerouted: true`, a `reason`, and an optional `note`. `verb` names what ran, from `for`, `grep`, `regex`, `expand`, `impact`, `uses`, `around`, `at`, and `batch`. It spawns the binary once, and twice when a task answer covers under 50 percent and is not already settled. A batch writes the payload to a temp file under `TMPDIR` and removes it when the call ends.
- **Errors:** a refusal is data, not a throw. `status: "refused"` carries one `reason` of `outside-root` (`tools/definitions/search/service.ts:351`), `invalid-budget` or `invalid-page` (`tools/definitions/search/service.ts:369`), `empty-query` (`tools/definitions/search/service.ts:415`), `invalid-arg` (`tools/definitions/search/service.ts:376`), `invalid-queries` (`tools/definitions/search/service.ts:382`), or `batch-file` (`tools/definitions/search/service.ts:399`). The `invalid-arg` reason names a blank graph selector, a newline in a graph selector, or an `at` value that is not `FILE:LINE`. The `invalid-queries` reason names the failing lookup index, an unknown verb, an empty arg, a newline, or a list over 8 lookups. `batch-file` means the temp file could not be written, so nothing ran. `status: "absent"` carries `no-instrument` and the install line (`tools/definitions/search/service.ts:153`). A denied `read` permission fails the call with `Tool.Error` before the spawn (`tools/definitions/search/service.ts:358`).

### `spectre.ripwire`
- **Kind:** tool, Code Mode (`codemode: true`)
- **Signature:** `tools/definitions/search/ripwire.ts:1241`, with the input schema at `tools/definitions/search/ripwire.ts:35`

```ts
export const ripwire = (ctx: Plugin.Context): Tool.Info<typeof RipwireInput, typeof RipwireOutput> => ({
  name: "ripwire",
  description: CONTRACT.ripwire,
  input: RipwireInput,
  output: RipwireOutput,
  options: { namespace: "spectre", codemode: true },
  execute: Tool.durable({ start, wait, cancel }),
});
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"check" \| "report" \| "pack" \| "review" \| "map"` | no | `"check"` | run the reach-grade check, pack the task into slices for fan-out, audit the usage records, or run a review or map view |
| `paths` | `string[]` | no | the session's edited code, then the git working tree | project-relative code paths to check, with absolute and dot-dot paths normalised relative to the session directory |
| `range` | `string` | no | none | a revision or two-dot range, expanded by `git diff --name-only --relative` from the session directory and passed as `--quality-delta=<range>` |
| `task`, `partition` | `string`, `number` | for `pack` | none | the task text and an integer slice count from 2 to 16 |
| `verb` | `"pr-context" \| "merge-scout" \| "plan-lanes" \| "report" \| "mermaid" \| "communities" \| "zoom" \| "owners" \| "tree"` | for `review`/`map` | none | the one view verb; it must belong to the action's family |
| `base` | `string` | optional `pr-context` | bare flag | base ref; blank, whitespace, comma, `..`, or leading `-` refuse |
| `refs` | `string[]` | for `merge-scout` | none | one or more refs joined by comma; one bad ref refuses |
| `lanes`, `task` | `number`, `string` | for `plan-lanes` | none | integer lane count 2 to 16 and non-blank task text; `task` also serves `pack` |
| `symbol`, `depth` | `string`, `number` | optional `owners`/`zoom` | bare flag | `owners` symbol without newline, `zoom` integer depth at least 1 |

- **Returns / effects:** `check` returns `status` (`ok`, `gating`, `partial`, `nothing-edited`, `absent`, `refused`), `sha`, `at`, `verdict` (`block`, `warn`, `pass`; omitted when ripwire emits no verdict row), `gating`, `regressions`, `newSymbols`, `newSymbolRows`, `testsToRun` rows with `paths`, `hops`, `n`, and `runUnknown`, `tests`, `untested`, `runFirst`, `testsCapped`, `untestedCapped`, `untestedBlastRadius`, `graph` gauges, `countsFloor`, `declinedCalls`, `obligation`, `stale`, `staleByKind`, `acked`, `scope`, `scopedOut`, `scopedOutGating`, `coversSession`, `paths`, `commands`, and a one-line `summary`. `pack` returns `status` (`packed`, `partial`, `absent`, `refused`), `partitions`, `requested`, `overlapMax`, `overlapMean`, `sharedSymbols`, `unionSymbols`, `coreSymbols`, `modules`, `totalBytes`, `bytes`, `answer`, `commands`, and a one-line `summary`, and an exit 0 matching packet records `packed` and `lookups` once per `checkID` and sets `Memory.packed`. `report` returns `project`, `sessions`, `findings`, an optional `comparison` (`cohorts`, `firstTouchDelta`, `missedDelta`, `verdict`, `summary`) when any record carries a defined `cue`, and a `summary`; with tagged rows the cohort summary is appended to the text, while untagged rows keep the same summary and omit `comparison`. `review` and `map` return `action`, optional `verb` (omitted before a valid verb is known), `status` (`ok`, `partial`, `absent`, `refused`), exact kept-answer `bytes`, optional `truncated: true`, `answer`, `commands`, and a one-line `summary`; content is `summary` alone or `summary` plus two newlines and `answer`. An exit 0 answer over 32,000 bytes is `partial` with `truncated: true` and the full size in `summary`, and a view writes no usage row, memory, or storage key. With `range`, `--scope` covers the range paths only, `--test-gate` keeps the union of range and session paths, and `coversSession` requires the range scope to cover every edited path with no dirty edited path. A completed check advances the session's measurement and writes the usage record (`tools/definitions/search/ripwire.ts:820`).
- **Durable phases:** `execute` is durable through `durableTool` (`tools/definitions/search/ripwire.ts:1245`). `make` mints a `checkID` and returns `{ input, checkID }`, and `work` runs `ripwire`. The shared phases supply `start`, `wait`, and `cancel`: `wait` reconnects to the running job or replays `check`, `pack`, `review`, or `map` from `data.input` in a fresh process, and `cancel` drops the job (`tools/jobs.ts:182-201`). The `checkID` is the idempotency key: `recordCheckOnce` and `recordPackOnce` write the usage row and the key together, and a replay whose key is already stored returns without a second `lookups` increment (`tools/definitions/search/measure.ts:243`). `report`, `review`, and `map` are read-only and share the wrapper: a review or map replay reruns the same read-only spawn, writes no usage row, and never consumes `checkID`; a legend-seen write is an idempotent hash merge.
- **Errors:** `range` fails validation for an empty value, a leading dash, whitespace, or a three-dot range, and returns `refused` with a named message (`tools/definitions/search/ripwire.ts:479`). A failed `git diff --name-only --relative` returns `refused` naming the git failure, and a range over 100 code files returns `partial` before any ripwire spawn. An empty stdout or unparsable `--quality-delta` answer returns `partial` and records no measurement. `pack` refuses a blank task or a partition outside the integers 2 to 16 before spawning and names the shape, returns `refused` on a nonzero exit, `partial` on a timeout, unparsed output, or a `partitions`/`requested` mismatch, and `absent` without ripwire; only a packed answer credits usage. A spawn past the 20 second timeout returns `partial` or `refused` with the timeout message (`tools/definitions/search/ripwire.ts:320`). Gate exit 1, 5, or 6 returns `partial` and records no measurement. Exit code 5 returns `partial`, because no quality kind was measured. `review` and `map` validate `viewPlanOf` before root, permission, probe, or spawn: a missing, unknown, or cross-family `verb` refuses naming `REVIEW_USAGE` or `MAP_USAGE` with `verb` omitted; an irrelevant field (including `paths`, `range`, or `partition`) or a bad value refuses naming the same usage with `verb` kept; `base` and each ref reject blank, whitespace, comma, `..`, and leading `-`, `lanes` is an integer 2 to 16, `depth` an integer of at least 1, `task` and `symbol` non-blank, and `symbol` newline-free. A nonzero exit refuses with stderr in `summary` and empty `answer`, an empty exit 0 answer is `partial` returning no answer, a timeout is `partial` naming 20,000ms, absent or stale health answers `absent` before spawn, and `--json` is never passed. `commands` is empty on validation refusal and holds the exact joined argv after spawn.

The nine view flags are taught only: no hook, rule, or injected cue names them, and a view call writes no usage row.

| Action | Verb | Argv | Injection |
| --- | --- | --- | --- |
| `review` | `pr-context` | `--pr-context` or `--pr-context=<base>` | taught only, never injected |
| `review` | `merge-scout` | `--merge-scout=<refs joined by comma>` | taught only, never injected |
| `review` | `plan-lanes` | `--plan-lanes=<lanes> --task=<task>` | taught only, never injected |
| `map` | `report` | `--report` | taught only, never injected |
| `map` | `mermaid` | `--mermaid` | taught only, never injected |
| `map` | `communities` | `--communities` | taught only, never injected |
| `map` | `zoom` | `--zoom` or `--zoom=<depth>` | taught only, never injected |
| `map` | `owners` | `--owners` or `--owners=<symbol>` | taught only, never injected |
| `map` | `tree` | `--tree` | taught only, never injected |

### `ripwire` skill
- **Kind:** skill, loaded by name
- **Signature:** `skills/definitions/ripwire/SKILL.md:1`
- **Parameters / properties:** none. It maps each principle to the verb that answers it, and it names the moments that belong to a ripwire-shipped skill.
- **Returns / effects:** a prompt the model loads. It changes no state.
- **Errors:** none. A machine without the binary makes the skill inapplicable, and the skill says so (`skills/definitions/ripwire/SKILL.md:301`).

### Hook surface
- **Kind:** plugin hooks, registered by `attachSearch` (`tools/definitions/search/index.ts:33`)
- **Signature:**

```ts
export const attachSearch = (ctx: Plugin.Context): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    yield* scopedFinalizer(ctx);
    yield* attachCatalogue(ctx);
    yield* attachGuard(ctx);
    yield* attachMeasure(ctx);
  });
```

- **Parameters / properties:** `ctx` supplies `tool`, `session`, `permission`, `storage`, and `location`. A test may pass a second `AskReader` to `attachGuard` and replace the shipped reader (`tools/definitions/search/apply.ts:747`).
- **Returns / effects:** `scopedFinalizer(ctx)` disposes the instance's search state at scope close (`tools/scoped.ts:40`). `attachCatalogue` registers `session.context` (`tools/definitions/search/apply.ts:731`), `attachGuard` registers `execute.before` (`tools/definitions/search/apply.ts:719`), and `attachMeasure` registers `execute.after` (`tools/definitions/search/measure.ts:513`). `attachCatalogue` also registers `session.compaction` for the orient bit (`tools/definitions/search/apply.ts:802`) and marks the session cue from the shaped rule. All four run inside the plugin scope.
- **Compaction handoff:** after a compaction, the next Spectre `session.context` runs `ripwire . --handoff --token-budget=400` with a 5,000 ms timeout and puts the trimmed raw answer under `spectre.orient` (`tools/definitions/search/handoff.ts:31`). Absent or stale health, an empty or refused answer, a timeout, or a missing entry API logs a warning and writes nothing.
- **Errors:** a hook returns `never` on its own failure channel. `execute.before` fails the call with `Tool.Error`, which is how a refusal reaches the model (`tools/definitions/search/apply.ts:304`). Any other defect is logged and dropped.
- **Post-edit receipt:** `receiptAfter` (`tools/definitions/search/receipt.ts:134`) runs in the same `execute.after` callback after `observeFiltered`. It skips a failed or non-`edit` call, Code Mode, a stock or nocturna or sicko agent, a non-code or control-plane path, a blank `newString`, a capped session, or a missing line. A new file yields `new-symbol`. It takes the line from the host edit patch when present and otherwise from the first matching `newString` line. Each attempt runs `--at=<relPath>:<line>` and then `--edit-check=<p>:<sym>` with a 2,000 ms timeout, no retry, no `--json`, and no `--edit-target-file`. `Memory.receipts` increments before the first spawn, and the session stops at 16 attempts. Probe failure is silent.
- **Receipt line:** `receiptLine` (`tools/definitions/search/wire.ts:560`) formats `edit-check: <status> sym=<sym> callers=<n> incompatible=<n>[ sites=<p1,p2,...>] g=<a>/<u>/<i> floor=<0|1|?>`. It keeps at most 5 unique sites in row order and whole `file:line` tokens while the line stays at or below 120 characters. Omitted sites stay counted in `incompatible=`. It returns no line for `unchanged` or `new-symbol` with zero incompatible callers. The hook adds `\n` plus that line to `result.content` and a string `result.output`, and it leaves metadata untouched.

### Configuration
| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `SPECTRE_RIPWIRE` | string | unset | the binary path, which wins over `Bun.which("ripwire")` (`tools/definitions/search/binary.ts:6`) |
| `SPECTRE_SHUNT_MIN_LINES` | integer string | 350 | the line count at or above which a `read` result becomes a summary (`tools/definitions/search/shunt.ts:21`) |
| `TMPDIR` | string | `/tmp` | where the legend-seen file lives, at `spectre-ripwire-seen/<sessionID>.txt`, and the batch file is written (`tools/definitions/search/legend.ts:15`, `tools/definitions/search/service.ts:290`) |

## 6. Lifecycle
```mermaid Lifecycle
sequenceDiagram
  participant Entry as tools.update
  participant Attach as attachSearch
  participant Host as OpenCode
  participant Guard as execute.before
  participant Tool as spectre_search
  participant Bin as ripwire
  Entry->>Attach: yield* attachSearch(ctx)
  Attach->>Host: ctx.session.hook("context", catalogue)
  Attach->>Host: ctx.tool.hook("execute.before", guard)
  Attach->>Host: ctx.tool.hook("execute.after", measure)
  Host->>Guard: every tool call, Spectre agents only
  Guard->>Guard: decide(ask, memory, health)
  Guard-->>Host: Tool.Error on a refusal
  Guard->>Host: rename event.tool to spectre_search on a reroute
  Host->>Tool: run the renamed call
  Tool->>Bin: spawn argv, 20 second timeout
  Bin-->>Tool: stdout, exit code
  Tool-->>Host: SearchOutput with a status
  Host->>Host: execute.after writes usage and legend-seen
  Host->>Host: scope closes, three registrations dispose
```

A `check` call is durable (`tools/definitions/search/ripwire.ts:1245`). `start` mints a `checkID` and returns the job data `{ job, input: { input, checkID } }`. `wait` reconnects to the running check, or replays it from that data in a fresh process. `cancel` drops the job. The completed check records its `checkID` beside the usage row under `usage:check:<projectID>`. A replay finds the key and leaves the row unchanged (`tools/definitions/search/measure.ts:258`). A `review` or `map` replay re-runs the read-only spawn and writes no usage record or in-memory state. A call reaches the guard before its tool runs, and its answer reaches `execute.after` before the model sees the next request. The guard keeps no durable state. Its memory is one capped map entry per session, and a capped cue map holds each session's shaped-rule cue tag. The reroute set holds at most 256 call ids. The legend hashes and probe verdict live in the same instance (`tools/definitions/search/state.ts:16-20`). `scopedState(ctx, key, create)` creates all of it, and the `attachSearch` finalizer disposes it. A reload therefore starts empty. The usage record is durable in `ctx.storage` under `usage:<projectID>`. It is capped at 64 rows and written through a process-wide semaphore (`tools/definitions/search/measure.ts:219`). The host offers no compare-and-set, so the semaphore serialises the write. `#226` records that exception. The legend-seen file and the batch payload file are scratch under `TMPDIR`. Nothing retries a spawn, and the tool reports the first outcome.

## 7. Failure modes
| Failure | Surface | Recovery |
| --- | --- | --- |
| `ripwire` is not on `PATH` | every call answers `absent`, and every gate passes as `no-instrument` (`tools/definitions/search/service.ts:153`, `tools/definitions/search/policy.ts:1277`) | install the binary with the line the answer carries |
| the binary is older than 0.7.2 | `probe` returns `stale`, and the note names the version and `--doctor` (`tools/definitions/search/probe.ts:48`) | upgrade the binary |
| the path escapes the project | `status: "refused"`, `reason: "outside-root"`, no spawn (`tools/definitions/search/service.ts:351`) | pass a path inside the session root |
| a graph selector is blank, has a newline, or `at` is not `FILE:LINE` | `status: "refused"`, `reason: "invalid-arg"`, no spawn (`tools/definitions/search/service.ts:376`) | pass a non-empty symbol or `FILE:LINE` |
| a `queries` entry is empty, over 8, unknown, has an empty arg, or holds a newline | `status: "refused"`, `reason: "invalid-queries"`, no spawn (`tools/definitions/search/service.ts:382`) | pass 1 to 8 valid `{ verb, arg }` lookups |
| a graph selector resolves to no symbol | ripwire exits 1, and `status: "refused"` keeps the found=0 answer and the stderr note (`tools/definitions/search/run.ts:139`) | check the spelling, or use `--defs` |
| the binary prints nothing | `status: "empty"` with a note that a miss is not proof of absence (`tools/definitions/search/run.ts:147`) | re-run with a path or a wider pattern |
| the spawn passes 20 seconds | `status: "refused"` with the timeout note (`tools/definitions/search/run.ts:135`) | retry, or narrow the search |
| a `review` or `map` call has a missing or cross-family verb, a stray field, or a bad value | `status: "refused"` naming `REVIEW_USAGE` or `MAP_USAGE`, `commands: []`, no permission or spawn (`tools/definitions/search/views.ts:95`) | pass a verb from the action's family and only that verb's fields |
| a view exits 0 with empty stdout | `status: "partial"` with `returned no answer` and the command kept | retry or narrow the view |
| a view prints more than 32,000 bytes | `status: "partial"`, `truncated: true`, kept `bytes`, and the full size in `summary` | read `truncated` and the summary before treating the answer as complete |
| a view exits nonzero, times out, or ripwire is absent | `refused` with stderr, `partial` after 20,000ms, or `absent` with the stale or install message | inspect the status and summary |
| the graph left edges unresolved | `status: "partial"` when the header reports `unresolved` above zero (`tools/definitions/search/run.ts:158`) | read the gauges, treat counts as floors |
| the same binary path changes version within one plugin scope | `probe` keeps its `ready` cache and reports the old version until the scope closes (`tools/definitions/search/probe.ts:48-62`) | reload the plugin, or point `SPECTRE_RIPWIRE` at a new path |
| a gate spent itself | the second call passes, by design (`tools/definitions/search/policy.ts:1237`) | none needed, the refusal was advisory |
| a receipt probe fails or passes 2,000 ms, or an edit skips | the hook appends nothing and never throws (`tools/definitions/search/receipt.ts:134`) | none needed, the receipt is advisory and capped at 16 attempts |
| a huge code read has no ranked names, or its outline spawn fails | the shunt serves the signature map from the first answer (`tools/definitions/search/shunt.ts:602`) | none needed, the signature map stays |

## 8. Evidence
```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/feature-docs
bun run /tmp/probe-search.ts
# { "verb": "for", "status": "answered", "reason": "query",
#   "command": "/Users/yriveiro/.local/bin/ripwire <root> --for=where is the routing guard attached",
#   "answerHead": "<ctx task=\"where is the routing guard attached\" route=\"subtoken+body\" ... <sigs shown=\"40\" ...
#   tools/definitions/routing/guard.ts:367 attachRoutingGuard cx=4 ccx=4 in=3 churn=2 amp=3 tested=1" }
# { "verb": "grep", "status": "answered", "reason": "pattern",
#   "command": "<root>/tools/index.ts --grep=attachSearch --limit=50 --legend-seen=<tmp>/ses_probe.txt" }
# { "verb": "expand", "status": "answered", "reason": "expand",
#   "answerHead": "<b t=\"fn\" l=\"269\" p=\"tools/definitions/search/index.ts\" n=\"search\" ..." }
```

```sh
bun run /tmp/probe-ripwire.ts
# empty-query: {"verb":"grep","status":"refused","reason":"empty-query",
#   "note":"Neither query, pattern, nor expand was given, so nothing was asked."}
# outside-root: {"verb":"grep","status":"refused","reason":"outside-root",
#   "note":"../elsewhere is outside <root>, so no code index was read."}
# report-empty: {"action":"report","status":"reported","project":"prj_probe","sessions":0,"findings":[],
#   "summary":"No session in prj_probe has been recorded yet."}
# check-no-edits, with the row and path arrays omitted:
#   {"action":"check","status":"ok","sha":"4a42a8134+dirty","gating":0,"regressions":15,"newSymbols":8,
#    "summary":"ripwire check (ok at=4a42a8134+dirty): gating=0 regressions=15 new-symbol=8 (baseline=git-HEAD, stale-acks=6); delta covers_session=false; test gate: graph_unresolved unknown"}
# check-bad-range: {"action":"check","status":"refused",
#   "summary":"Invalid range \"-x\": pass a revision or two-dot range such as main..HEAD."}
```

The gate probes call `decide` and `decideShellRead` with a seeded memory and a ready health. The receipt tests use a stub binary and assert the exact `--at` then `--edit-check=<p>:<sym>` argv, the 16-attempt cap, and silent skips (`test/search/receipt.test.ts`).

```sh
bun run /tmp/probe-decide.ts
# text-reroute: {"kind":"reroute","origin":"grep","input":{"pattern":"attachSearch"}}
# text-code-token: {"kind":"reroute","origin":"grep","input":{"pattern":"const search = ","query":"const search = "}}
# text-plain: {"kind":"pass","why":"plain-text"}
# text-absent: {"kind":"pass","why":"no-instrument"}
# read-first: {"kind":"refuse","gate":"read","message":"`tools/index.ts` is a code file, and this session has not searched the code index yet. ..."}
# read-second: {"kind":"pass","why":"gate-spent"}
# read-after-search: {"kind":"pass","why":"already-used"}
# land-unmeasured: {"kind":"refuse","gate":"land","message":"This change cannot land yet: ... `tools.spectre.ripwire({ action: \"check\" })` in `execute` (pass `range` for a branch), then re-issue. ..."}
# land-second: {"kind":"pass","why":"gate-spent"}
# delete-refusal: {"kind":"refuse","gate":"spectre","message":"Refusing recursive deletion of `.spectre`: ..."}
# shell-read-refusal: {"kind":"refuse","gate":"read","message":"`big.ts` is a large file; avoid dumping it whole through the shell. ..."}
# shunt-summary: {"kind":"summarize"}
```

The scope probe runs `attachSearch` inside `Effect.scoped`, writes a session memory, closes the scope, and reads through the same accessor.

```sh
bun test test/lifecycle/scope.test.ts
# 7 pass, 0 fail, 27 expect() calls
```

The cache probe writes a 0.7.2 stub, rewrites the same path as 0.6.0, and probes twice within one context.

```sh
bun run /tmp/probe-cache.ts
# first: {"kind":"ready","binary":"/tmp/spectre-probe-cache/ripwire","version":"0.7.2"}
# same path, now 0.6.0: {"kind":"ready","binary":"/tmp/spectre-probe-cache/ripwire","version":"0.7.2"}
```

The shell probe shows how the landing line reads as one ask.

```sh
bun run /tmp/probe-shell.ts
# ripwire . --quality-delta && ripwire . --test-gate=tools/index.ts --json => {"kind":"ripwire","lookup":true}
# ripwire . --quality-delta => {"kind":"ripwire","lookup":true}
# git status => {"kind":"other"}
# cat big.ts => {"kind":"read","binary":"cat","path":"big.ts"}
# rm -rf .spectre => {"kind":"destructive"}
```

The schema probe decodes the payload a rerouted `ripgrep` sends, a task payload, and the `ripwire` input.

```sh
bun run /tmp/probe-schema.ts
# rerouted grep payload: {"pattern":"attachSearch","path":"tools","include":"*.ts","literal":true,"caseSensitive":false,"limit":20}
# task payload: {"query":"where is the guard attached","budget":5000}
# ripwire payload: {"action":"check","paths":["tools/index.ts"],"range":"main..HEAD"}
```

```sh
bun test test/search test/ripwire-first.test.ts
# 561 pass
# 0 fail
# expect() calls vary with the suite
# Ran 561 tests across 28 files
```

```sh
bun run docs.check -- docs/features/ripwire-search.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.3:packages/plugin/src/effect/tool.ts | sed -n '25,45p'
# export interface ToolHooks {
#   readonly "execute.before": {
#     tool: string
#     ...
#   readonly "execute.after": {
```

Two claims rest on source lines rather than a runtime probe. The first is the rename rule. The host keeps a renamed tool by object identity (`model-request.ts` at the pin), and no probe sends a rename through a live request. The second is the disposal of the three hook registrations, which follows from the `Scope.Scope` requirement and not from a teardown probe.

## 9. Gaps and friction
None measured. Session memories, reroute ids, legend hashes, end-of-work marks, and probe verdicts all live in `scopedState` under the `Plugin.Context`. `attachSearch` registers the finalizer that empties them (`tools/scoped.ts:27`). `test/lifecycle/scope.test.ts` closes a scope and reads empty. It also proves two contexts do not share state. The usage write semaphore stays process-wide because the host storage surface has no compare-and-set (`tools/definitions/search/measure.ts:187`). `#226` allows that exception.

Checks 1 to 7 from the gap lens: check 1 passes, because each job uses the named host primitive. Check 2 passes, because both tools go through `ctx.tool.transform` and no id is shadowed. Check 3 passes, because the scope owns and disposes the state. Check 4 passes, because the refusals fail `execute.before` with `Tool.Error`. Check 5 passes, and the schema probe decodes the rerouted payload, the task payload, and the `ripwire` input. Check 6 passes, because `spectre_search` spawns a read-only binary and never mutates. Check 7 finds nothing, because every local claim matches source at `HEAD` and every host claim matches the pin.

## 10. References
- **Entry points:** `tools/definitions/search/index.ts:13`, `tools/definitions/search/index.ts:33`, `tools/definitions/search/ripwire.ts:1241`, `tools/index.ts:93`, `skills/definitions/ripwire/SKILL.md:1`
- **Internals:** `tools/scoped.ts:27`, `tools/definitions/search/apply.ts:747`, `tools/definitions/search/apply.ts:731`, `tools/definitions/search/measure.ts:513`, `tools/definitions/search/receipt.ts:134`, `tools/definitions/search/wire.ts:560`, `tools/definitions/search/policy.ts:1075`, `tools/definitions/search/contract.ts:11`, `tools/definitions/search/views.ts:95`, `tools/definitions/search/probe.ts:61`, `tools/definitions/search/state.ts:61`, `tools/definitions/search/legend.ts:62`, `tools/definitions/search/run.ts:97`, `tools/definitions/search/root.ts:10`, `tools/definitions/search/signals.ts:62`, `tools/definitions/search/shunt.ts:732`
- **Tests:** `test/lifecycle/scope.test.ts`, `test/search/guard.test.ts`, `test/search/land-gate.test.ts`, `test/search/read-gate.test.ts`, `test/search/tool.test.ts`, `test/search/views.test.ts`, `test/search/measure.test.ts`, `test/search/report.test.ts`, `test/search/pack.test.ts`, `test/search/fanout-gate.test.ts`, `test/search/receipt.test.ts`, `test/search/shunt.test.ts`, `test/search/legend.test.ts`, `test/ripwire-first.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.3` `packages/plugin/src/effect/tool.ts:26`, `packages/plugin/src/effect/tool.ts:36`, `packages/plugin/src/effect/session.ts:226`, `packages/plugin/src/effect/permission.ts:32`, `packages/plugin/src/effect/storage.ts:5`, `packages/plugin/src/effect/registration.ts:12`, `packages/schema/src/tool.ts:80`, `packages/schema/src/location.ts:22`, `packages/core/src/session/model-request.ts:485`
- **Related:** [Architecture](../ARCHITECTURE.md), [Tool registration](./tools-system.md), [The plugin entrypoint](./plugin-entrypoint.md), [Lifecycle hooks](./lifecycle-hooks.md)
