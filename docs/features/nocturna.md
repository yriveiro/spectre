---
feature: nocturna
title: Nocturna — rolling session audit
description: Collect, inspect, and watermark rolling OpenCode session audits with skill telemetry and papercut rollups
status: built
owner: tools/definitions/nocturna/index.ts, tools/definitions/nocturna/digest.ts, tools/definitions/nocturna/ledger.ts, tools/definitions/nocturna/telemetry.ts, tools/definitions/nocturna/telemetry-store.ts, agents/definitions/nocturna.ts, test/tools/nocturna.test.ts, test/tools/nocturna-telemetry.test.ts
opencode: 2.5.1
verified: 2026-12-08
issues: 196
---

# Nocturna — rolling session audit

> Nocturna reads a rolling window of past OpenCode sessions, ranks the waste inside them, and records which sessions it audited.

**What you get**

- A ranked digest of root and subagent sessions over the last 7 days, with cost, tokens, tool errors, retries, and compactions.
- Skill telemetry that survives compaction: invocations, trigger split, attributed cost and tokens, co-use pairs, and coverage.
- A durable watermark per audited session, so the next run reads only changed sessions, plus a cross-project papercut rollup.

## At a glance

| | |
| --- | --- |
| Status | built. Three actions, both test files pass. |
| OpenCode surface | `ctx.session.list`, `ctx.session.get`, `ctx.session.context`, `ctx.session.hook`, `ctx.tool.hook`, `ctx.event.subscribe`, `ctx.storage`, `ctx.permission.assert`, `ctx.agent.get`, `ctx.skill.list`, `ctx.location.project.id` |
| Entry points | `tools.spectre.nocturna`, the `nocturna` subagent |
| Configuration | none. Defaults `days = 7`, `limit = 25`, `maxChars = 300`. |
| Tests | `test/tools/nocturna.test.ts`, `test/tools/nocturna-telemetry.test.ts` |

## 1. Problem

A session ends and its evidence leaves with it. Token spend, retries, failed shells, and the skill that shaped a turn sit in a transcript that the next session cannot read. A maintainer who wants to know where the agent wastes work must page through dozens of sessions by hand. Compaction makes this worse, because it replaces the messages that show which skill shaped a step. The same maintainer also needs one view across root sessions and subagents, and a way to resume an audit without rereading the same session.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Window | The lookback interval in days. `collect` defaults to 7 and refuses values outside 1..90. |
| Cutoff | `now - windowDays * 86_400_000`. The scan stops at the first session older than it. |
| Watermark | The `updatedAt` recorded for an audited session. A session at or below it is skipped until it resumes. |
| Ledger | The `ctx.storage` record of watermarks, keyed by project. |
| Digest | One session's cost, tokens, counts, tool stats, anomaly score, and telemetry coverage. |
| Telemetry coverage | Whether skill data came from live hooks, transcript replay, both, or neither. |
| Papercut rollup | Every open friction group across projects, plus the occurrences inside the window. |

```mermaid Collect pipeline
flowchart TD
  A["tools.spectre.nocturna"] --> B{"action"}
  B -->|"collect"| C["ctx.session.list, 100 per page, newest first"]
  B -->|"inspect"| I["ctx.session.get then ctx.session.context"]
  B -->|"mark"| M["ctx.session.get then ctx.storage.set"]
  C --> D{"updatedAt before cutoff"}
  D -->|"yes"| E["stop paging"]
  D -->|"no"| F{"ledger watermark covers updatedAt"}
  F -->|"yes"| G["skip analyzed"]
  F -->|"no"| H["pending"]
  H --> J["ctx.session.context"]
  J --> K{"history read"}
  K -->|"fail"| L["unreadable"]
  K -->|"ok"| N["digestSession and reconcile telemetry"]
  N --> O["totals, topTools, topSkills, skillCoUse, coverage"]
  O --> P{"papercuts allowed"}
  P -->|"deny or ask"| Q["status unavailable"]
  P -->|"allow"| R["summarizeOpenPapercuts"]
```

Dispatch reads `input.action` and falls through to `collect` when the field is absent (`tools/definitions/nocturna/service.ts:1037-1045`). Collect lists sessions newest first, one hundred per page, and stops at the cutoff or the scan cap (`tools/definitions/nocturna/service.ts:426-464`). Each row passes the exclusion filter, then the ledger watermark test (`tools/definitions/nocturna/service.ts:385-410`). Sessions with a watermark at or above `updatedAt` become `skippedAnalyzed`. The rest become pending and reach `ctx.session.context` through `digestBatch` (`tools/definitions/nocturna/service.ts:798-823`). A failed context read lands the ID in `unreadable` and the batch continues. A successful read yields a digest plus reconciled skill telemetry. Aggregates reduce the batch into totals, twenty tools, twenty skills, twenty co-use pairs, and coverage counts. The papercut gate then decides between the cross-project rollup and `status: "unavailable"`. Inspect and mark take a short path through `ctx.session.get`, which also proves the session belongs to the current project.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | registers the `nocturna` tool into the `spectre` namespace | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/tool.ts` lines 63-68 |
| `ctx.tool.hook("execute.after")` | skill-tool loads and non-skill tool errors for live telemetry | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/tool.ts` lines 36-54 |
| `ctx.session.hook("prompt")` | skill IDs attached to a prompt | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/session.ts` lines 208-211 |
| `ctx.session.hook("context")` | skill exposure snapshots and nocturna self-exclusion | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/session.ts` lines 208-211 |
| `ctx.session.list` | cursor-paged window scan with `project`, `order`, `limit` | `@opencode/plugin` `v2.5.1`, `packages/client/src/effect/api/api.ts` lines 135-153 |
| `ctx.session.get` | project ownership check for inspect and mark | `@opencode/plugin` `v2.5.1`, `packages/client/src/effect/api/api.ts` lines 171-173 |
| `ctx.session.context` | turn-by-turn message replay | `@opencode/plugin` `v2.5.1`, `packages/client/src/effect/api/api.ts` lines 291-293 |
| `ctx.storage` | ledger and telemetry records in the host KV | `@opencode/plugin` `v2.5.1`, `packages/core/src/plugin/host.ts` lines 771-780 |
| `ctx.event.subscribe` | inbox, skill, step, retry, compaction, execution, move, and delete events | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/event.ts` lines 6-9 |
| `ctx.permission.assert` | papercuts read decision | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/permission.ts` lines 25-33 |
| `ctx.agent.get` | caller agent permission rules | `@opencode/plugin` `v2.5.1`, `packages/client/src/effect/api/api.ts` lines 91-96 |
| `ctx.skill.list` | known skill IDs for failed-load canonicalization | `@opencode/plugin` `v2.5.1`, `packages/plugin/src/effect/skill.ts` lines 14-17 |

Registration happens in `tools/index.ts`. The tool value is built at `tools/index.ts:48`, added through the transform at `tools/index.ts:67`, and the telemetry hooks attach last at `tools/index.ts:85`. Every hook returns a `Registration` scoped to the plugin instance, so teardown disposes the hooks (`packages/plugin/src/effect/registration.ts` lines 12-25). The prune throttle is a `WeakMap` keyed by the storage object, not a module-global map of projects. It cannot outlive or cross a distinct storage instance. The ledger write lock stays process-wide because the same `ctx.storage` has no compare-and-set. `#226` allows that exception. Spectre adds no second registry. `ctx.storage` is the host KV namespace `plugin:<hex plugin id>:` over the host sqlite store. The ledger and telemetry keys therefore never touch the filesystem (`packages/core/src/plugin/host.ts` lines 771-780). The tool declares `permission: "read"` (`tools/definitions/nocturna/index.ts:36-40`), and the only writes it makes are audit bookkeeping in the plugin namespace. The papercuts gate reads the caller rule set locally before `ctx.permission.assert`, because assert prompts when approval is required. A deny or ask rule therefore returns `unavailable` without a prompt (`tools/definitions/nocturna/service.ts:329-337`).

## 4. Using it

### Collect the default window

Call the tool from `execute`:

```ts
tools.spectre.nocturna({})
```

The result carries `sessions`, `totals`, `topTools`, `topSkills`, `skillCoUse`, `skillCoverage`, and `papercuts`. Read `remainingUnanalyzed` to see how much of the window the batch left behind.

### Page through older pending sessions

Pending sessions order by failed outcome, then active tokens, then cost, then `updatedAt` (`tools/definitions/nocturna/service.ts:780-784`). Pass `offset` to continue past the first page:

```ts
tools.spectre.nocturna({ action: "collect", limit: 10, offset: 10 })
```

### Inspect the top outliers

Take the highest `anomalyScore` values and request their traces:

```ts
tools.spectre.nocturna({ action: "inspect", sessions: ["ses_abc", "ses_def"], maxChars: 300 })
```

Inspect collapses whitespace, clips each snippet, and returns `missing` for IDs outside the project.

### Watermark audited sessions

After the audit, record the sessions the run read:

```ts
tools.spectre.nocturna({ action: "mark", sessions: ["ses_abc", "ses_def"] })
```

Mark returns `marked` for new IDs and `updated` for IDs whose `updatedAt` advanced.

### Re-read a session after it resumes

A watermark only skips a session while `updatedAt` stays at or below the recorded value. A resumed session has a newer `updatedAt` and returns to the pending set automatically. Force a full reread with `includeAnalyzed: true`:

```ts
tools.spectre.nocturna({ action: "collect", includeAnalyzed: true })
```

## 5. Contract

### `tools.spectre.nocturna`

- **Kind:** tool, Code Mode, namespace `spectre`.
- **Signature:**

```ts
export const NocturnaInput = Schema.Union([CollectInput, InspectInput, MarkInput])

export const NocturnaOutput = Schema.Union([CollectedOutput, InspectedOutput, MarkedOutput])

export const nocturnaTool = (
  ctx: Plugin.Context,
  clock: () => number = Date.now,
): Tool.Info<typeof NocturnaInput, typeof NocturnaOutput>
```

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"collect" \| "inspect" \| "mark"` | no | collect | select the action |
| `days` | integer | no | 7 | lookback window, refused outside 1..90 |
| `limit` | integer | no | 25 | unanalyzed sessions per call, refused outside 1..100 |
| `offset` | integer | no | 0 | ranked pending sessions to skip, refused below 0 |
| `includeAnalyzed` | boolean | no | false | rescan sessions whose watermark matches `updatedAt` |
| `sessions` | string[] | yes for inspect and mark | none | session IDs, inspect keeps the first 10 after dedupe |
| `maxChars` | integer | no | 300 | snippet length for inspect, refused outside 80..2000 |

- **Returns / effects:** the tool dispatches on `action` (`tools/definitions/nocturna/service.ts:1037-1045`). `collect` reads storage and sessions and returns:

```ts
export const CollectedOutput = Schema.Struct({
  status: Schema.Literals(["collected"]),
  project: Schema.String,
  windowDays: Schema.Number,
  cutoffAt: Schema.Number,
  scannedInWindow: Schema.Int,
  skippedAnalyzed: Schema.Int,
  remainingUnanalyzed: Schema.Int,
  trackedInStorage: Schema.Int,
  truncated: Schema.Boolean,
  unreadable: Schema.Array(Schema.String),
  totals: Schema.Struct({
    cost: Schema.Number,
    tokens: TokensSchema,
    toolCalls: Schema.Int,
    toolErrors: Schema.Int,
    retries: Schema.Int,
    compactions: Schema.Int,
  }),
  topTools: Schema.Array(ToolStatSchema),
  topSkills: Schema.Array(SkillStatSchema),
  skillCoUse: Schema.Array(SkillCoUseSchema),
  skillCoverage: SkillCoverageSchema,
  sessions: Schema.Array(SessionDigestSchema),
  papercuts: PapercutRollupSchema,
})
```

  Inspect returns `{ status: "inspected", sessions, missing, unreadable }`. Mark returns `{ status: "marked", project, marked, updated, missing, trackedInStorage }` and writes the ledger through `storage.set` (`tools/definitions/nocturna/ledger.ts:80-101`). Collect also prunes expired telemetry before the scan (`tools/definitions/nocturna/service.ts:850`).

- **Durable phases:** `execute` is durable through `durableTool` (`tools/definitions/nocturna/index.ts:47-59`). `make` reads the clock and returns `{ input, now }` before the audit runs, and `work` runs `runNocturna`. The shared phases supply `start`, `wait`, and `cancel`: `wait` reconnects to the running job or runs `runNocturna` again from `data.input` when the job id is absent, and `cancel` drops the job (`tools/jobs.ts:182-201`). The stored work is safe to repeat: the ledger is keyed by `nocturna:<project>` and upserted by session id, so a replayed mark rewrites one entry instead of appending a second (`tools/definitions/nocturna/ledger.ts:80-101`).

- **Errors:** a failed `ctx.session.list` fails the call with `Tool.Error` and the message `Failed to list OpenCode sessions for Nocturna window.` (`tools/definitions/nocturna/service.ts:435-439`). An unreadable transcript is not an error, it lands in `unreadable`. An unknown or cross-project session ID lands in `missing`. A denied papercut read is not an error, the rollup reports `status: "unavailable"` (`tools/definitions/nocturna/service.ts:825-835`).

### `nocturna` agent

- **Kind:** subagent.
- **Signature:** `{ id: Agent.ID.make("nocturna"), mode: "subagent", description, system }` (`agents/definitions/nocturna.ts:4-8`).
- **Parameters / properties:** none. The agent reads `days`, `limit`, `offset`, and `includeAnalyzed` from its prompt and defaults to read-only.
- **Returns / effects:** a written audit grouped by five waste categories. It calls `collect` and `inspect`, cross-checks papercuts and source, then marks the sessions it audited. It leaves repository files unchanged unless the prompt asks for a fix (`agents/definitions/nocturna.ts:13-23`).
- **Errors:** none at the contract level. A read-only run that finds `papercuts.status` of `"unavailable"` must report the gap and not a clean audit (`agents/definitions/nocturna.ts:19`).

## 6. Lifecycle

```mermaid Collect, inspect, mark
sequenceDiagram
  participant Agent as nocturna agent
  participant Tool as tools.spectre.nocturna
  participant Session as ctx.session
  participant Store as ctx.storage
  participant Perm as ctx.permission
  Agent->>Tool: nocturna with action collect
  Tool->>Store: pruneSkillTelemetry
  Tool->>Session: list with project, desc, limit 100
  Session-->>Tool: Session.Info page and cursor
  Tool->>Store: get ledger for project
  Store-->>Tool: watermark entries
  Tool->>Tool: partition window and skip watermarked
  Tool->>Session: context for each pending session
  Session-->>Tool: message history
  Tool->>Store: get live telemetry per session
  Store-->>Tool: SessionTelemetryRecord
  Tool->>Perm: assert papercuts read
  Perm-->>Tool: allowed or declined
  Tool-->>Agent: CollectedOutput
  Agent->>Tool: nocturna with action mark
  Tool->>Store: set ledger for project
```

`execute` is durable through `durableTool` (`tools/definitions/nocturna/index.ts:47-59`). `make` takes the call input and the clock reading and returns `{ input, now }`, and `work` runs the audit. `wait` reconnects to the running job or runs it again from that data in a fresh process, and `cancel` drops the job (`tools/jobs.ts:182-201`). A replayed `mark` reads the same `nocturna:<project>` key and rewrites the same session rows, so the storage key is overwritten, not duplicated. The ledger write takes a semaphore so concurrent marks serialize (`tools/definitions/nocturna/ledger.ts:8`). A mark keeps the higher `updatedAt` and refreshes `analyzedAt` (`tools/definitions/nocturna/ledger.ts:50-78`). Open filters entries older than 90 days in memory (`tools/definitions/nocturna/ledger.ts:30-35`). The write sorts by `analyzedAt` and caps at 1,000 entries (`tools/definitions/nocturna/ledger.ts:90-92`). Live telemetry merges by load ID and assistant message ID, so a reload cannot double count a step (`tools/definitions/nocturna/telemetry-store.ts:110-141`). Per-session caps are 64 loads and 256 steps (`tools/definitions/nocturna/telemetry-store.ts:7-8`). Pruning runs at most once per hour per storage object and project (`tools/definitions/nocturna/telemetry-store.ts:197-214`). The telemetry queue holds 1,024 actions and a consumer fiber drains it. The finalizer ends the queue and waits up to 500 ms for the flush (`tools/definitions/nocturna/telemetry.ts:1357-1393`).

## 7. Failure modes

| Failure | How it surfaces | What recovers |
| --- | --- | --- |
| `ctx.session.list` fails | the call fails with `Tool.Error`, no partial output | rerun after the host recovers (`tools/definitions/nocturna/service.ts:435-439`) |
| One `ctx.session.context` read fails | the ID appears in `unreadable`, other sessions still digest | no retry (`tools/definitions/nocturna/service.ts:808-813`) |
| Papercut store is corrupt or scan fails | `papercuts.status` is `"unavailable"` with zero counts | local results still return (`tools/definitions/papercuts/store.ts:317`) |
| Caller rule denies or asks for papercuts | `"unavailable"` with no prompt | allow rule (`tools/definitions/nocturna/service.ts:329`) |
| Ledger record does not decode | `openLedger` returns an empty map | next mark rewrites the key (`tools/definitions/nocturna/ledger.ts:28-32`) |
| Telemetry record does not decode | `readSessionTelemetry` returns undefined | transcript replay covers the session (`tools/definitions/nocturna/telemetry-store.ts:143-153`) |
| Scan reaches 2,000 rows | `truncated: true` | narrow `days` or continue with `offset` (`tools/definitions/nocturna/service.ts:464`) |
| Telemetry queue is full | the action drops and the session is marked dropped | next flush (`tools/definitions/nocturna/telemetry.ts:1389-1393`) |

## 8. Evidence

```sh
bun test ./test/tools/nocturna.test.ts
# 15 pass, 0 fail, 80 expect() calls, Ran 15 tests across 1 file.
# test "mark serializes concurrent writes, skips unchanged sessions, and re-enters resumed sessions"
```

```sh
bun test ./test/tools/nocturna-telemetry.test.ts
# 12 pass, 0 fail, 73 expect() calls, Ran 12 tests across 1 file.
# test "prunes expired/corrupt rows, enforces per-project cap, and caps per-session loads"
```

```sh
bun -e 'import { Schema } from "effect"; const m = await import("./tools/definitions/nocturna/index.ts"); const d = Schema.decodeUnknownOption(m.NocturnaInput); console.log(d({ action: "collect", days: -5 })._tag, d({ action: "collect", days: 1.5 })._tag, d({ action: "inspect", sessions: [] })._tag);'
# None None Some
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.5.1:packages/core/src/plugin/host.ts | sed -n '771,780p'
# export function storage(kv: KV.Interface, pluginID: string): Plugin.Context["storage"] {
#   const namespace = `plugin:${pluginID
#     .split("")
#     .map((value) => value.charCodeAt(0).toString(16).padStart(4, "0"))
#     .join("")}:`
#   return {
#     get: (key) => kv.get(namespace + key),
#     set: (key, value) => kv.set(namespace + key, value),
```

```sh
bun run docs.check -- docs/features/nocturna.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

The hook disposal and the finalizer flush are read at source, not torn down in a probe. No other claim on this page lacks a probe.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| The `sessions` count is described as 1..10, but the schema does not encode an array length, so an empty or over-long array decodes and the code truncates it silently (gap lens check 5) | the `bun -e` decode probe above accepts `sessions: []`, and the description states the range at `tools/definitions/nocturna/service.ts:56` | #196 |

Checks 1, 2, 4, 6, and 7 return pass. Check 3 passes because `lastPruneByStorage` is a `WeakMap` keyed by the storage object (`tools/definitions/nocturna/telemetry-store.ts:189`). The one-hour throttle is a fact about that store, not a module-global map that two contexts share. Check 5 passes on the integer bounds and leaves the `sessions` count open.

## 10. References

- **Entry points:** `tools/definitions/nocturna/index.ts:42`, `agents/definitions/nocturna.ts:4`, `tools/index.ts:48`
- **Internals:** `tools/definitions/nocturna/service.ts:837`, `tools/definitions/nocturna/digest.ts:527`, `tools/definitions/nocturna/ledger.ts:22`, `tools/definitions/nocturna/telemetry.ts:1352`, `tools/definitions/nocturna/telemetry-store.ts:4`
- **Tests:** `test/tools/nocturna.test.ts:216`, `test/tools/nocturna-telemetry.test.ts:250`
- **Upstream:** `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/plugin.ts` lines 28-61, `packages/plugin/src/effect/storage.ts` lines 4-9, `packages/core/src/plugin/host.ts` lines 771-780, `packages/plugin/src/effect/permission.ts` lines 25-33
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md)
