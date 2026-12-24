---
feature: papercuts
title: Papercuts
description: Log, deduplicate, query, and resolve cross-project Spectre friction groups in host storage
status: built
owner: tools/definitions/papercuts/index.ts, tools/definitions/papercuts/store.ts, tools/definitions/papercuts/fold.ts, tools/definitions/papercuts/normalize.ts, tools/definitions/papercuts/redact.ts, test/tools/papercuts.test.ts
opencode: 2.6.7
verified: 2026-12-08
issues: 196
---

# Papercuts

> Record, group, and resolve Spectre friction in one store that every repository on the install can read.

**What you get**

- One shared record of Spectre friction across every repository on one OpenCode install.
- A deterministic group per distinct failure, with a workaround attached to the group.
- A resolution that reopens by itself when the failure returns.

## At a glance

| | |
| --- | --- |
| Status | built. The three actions, the event store, retention, and the nocturna rollup ship. |
| OpenCode surface | `ctx.storage`, `ctx.location.project.id`, `ctx.location.project.canonical`, `ctx.app.version`, `Tool.Context.sessionID`, `Tool.Context.agent`, `ctx.tool.transform` |
| Entry points | `tools.spectre.papercuts` in Code Mode, and `PapercutsService.summarize` for `tools.spectre.nocturna` |
| Configuration | none. Field caps live in `redact.ts`, scan caps in `store.ts`. |
| Tests | `test/tools/papercuts.test.ts` |

## 1. Problem

A Spectre user hits a defect in a skill, a tool, a flag, or a document while the session is mid-task. The workaround costs ten minutes to find. The next user pays the same cost in another repository. A report kept inside one session dies with that session. Spectre fixes its own surfaces across many repositories, so the same defect arrives from several projects at once. Without a shared record, each report is an anecdote and each fix waits for a second complaint.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Occurrence | one logged report: tried, expected, actual, plus project, repo, session, agent, and OpenCode version |
| State event | one status change: `resolved` with a resolution, or `open` to reopen |
| Group | every event that shares a `groupId`, folded into one papercut |
| Group ID | `pc_` plus 12 hex digits of SHA-256 over the canonical target and the signature |
| Canonical target | kind plus a normalized surface name, for example `tool:worktrees` |
| Signature | at most 16 sorted tokens from the redacted `actual`, after volatile values are scrubbed |
| Fold | replay of one group's events in `(at, id)` order, with occurrence before state on a tie |
| Rollup | the open-group summary that nocturna reads |

```mermaid Store shape
erDiagram
  GROUP ||--o{ OCCURRENCE : "groupId"
  GROUP ||--o{ STATE_EVENT : "groupId"
  OCCURRENCE {
    string id PK
    string groupId FK
    number at
  }
  STATE_EVENT {
    string id PK
    string groupId FK
    string status
    number at
  }
```

The store holds two record types and no group record. Each occurrence carries a `groupId` and the redacted text of one report. Each state event carries the same `groupId`, a target status, and the resolution text. The `groupId` edge is the only join, so a read scans both prefixes, buckets events by that key, and folds each bucket in time order. A group exists only while it has at least one occurrence, so a bucket with state alone becomes a `problems` entry. The fold clears the resolution when a later occurrence arrives, and that is the reopen rule. Retention deletes every key of a resolved group after 90 days, occurrences first. The rollup reads the same fold and reports open groups only.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.storage.get`/`set`/`remove`/`scan` | the whole event log, under the plugin namespace | `packages/plugin/src/effect/storage.ts:4` |
| `ctx.storage.scan({ prefix, after, limit })` | two paginated scans, one per prefix | `packages/plugin/src/storage.ts:8` |
| `ctx.location.project.id` | `projectId` on every record, and the `projects` count | `packages/schema/src/location.ts:23` |
| `ctx.location.project.canonical` | the `repo` basename on every record | `packages/schema/src/location.ts:25` |
| `ctx.app.version` | `opencodeVersion` on every occurrence | `packages/plugin/src/app.ts:3` |
| `Tool.Context.sessionID` | `sessionID`, the `sessions` count, and same-session suppression | `packages/schema/src/tool.ts:40` |
| `Tool.Context.agent` | `agent` on every record | `packages/schema/src/tool.ts:41` |
| `ctx.tool.transform` | one `Tool.Info`, registered as `spectre_papercuts` | `packages/plugin/src/effect/tool.ts:64` |
| `Tool.Info.options.permission` | the `papercuts` permission action | `packages/schema/src/tool.ts:79` |

The host namespaces plugin storage by plugin id, not by project. It prefixes every key with `plugin:<hex id>:` (`packages/core/src/plugin/host.ts:768`). The key-value table itself is install-wide and global (`packages/core/src/kv.ts:118`), so every project reads one store. Every source citation above resolves at tag `v2.6.7` of the host repository.

Spectre supplies the two prefixes, the fold, the group identity, the redaction, and the retention rule. It registers through `ctx.tool.transform` in `tools/index.ts:60` and adds the tool at `tools/index.ts:81`. The tool declares `codemode: true` and `permission: "papercuts"` (`tools/definitions/papercuts/index.ts:28`). Nocturna reads the same store in process through `summarizeOpenPapercuts`, and gates that read with `ctx.permission.assert` on the same action (`tools/definitions/nocturna/service.ts:328`, `tools/definitions/nocturna/service.ts:352`). Nothing writes a file, opens a socket, or polls a session.

## 4. Using it

### Check for a known papercut before you retry

```ts
await tools.spectre.papercuts({ query: "worktrees start rejected" })
```

The reply ranks open groups by BM25 and returns `latestActual` with any `workaround`. Pass `groupId` to read one group with up to five occurrence samples.

### File a report

```ts
await tools.spectre.papercuts({
  action: "log",
  targetKind: "tool",
  target: "tools.spectre.worktrees",
  tried: "tools.spectre.worktrees({ action: 'start', name: 'feat-x' })",
  expected: "Opens the worktree.",
  actual: "Rejected because the session directory was already a worktree.",
})
```

The reply carries `groupId`, `deduplicated`, `occurrences`, `projects`, and any `knownWorkaround`. The same failure from another repository adds to the same group.

### Attach a report to an existing group

Pass `groupId` from `query` with the same `targetKind` and `target`. A canonical target that differs from the group is rejected, so a hand-picked id cannot merge two surfaces.

### Add a workaround after the report exists

Log again in the same session with `workaround`. The tool writes a state event and returns `wrote: true` with `occurrences` unchanged. Without a new workaround, the repeat returns `wrote: false` and `alreadyLoggedInSession: true`.

### Resolve, and reopen on regression

```ts
await tools.spectre.papercuts({
  action: "resolve",
  groupId: "pc_7d0214347b94",
  resolution: "Fixed in PR #178",
  fixedInVersion: "0.1.0",
})
```

A later occurrence that folds after the resolution reopens the group and keeps `previousResolution`. Pass `status: "open"` to reopen a group without a new report.

## 5. Contract

### `tools.spectre.papercuts`

- **Kind:** tool, Code Mode only
- **Signature:** `papercuts(ctx: Plugin.Context, clock: () => number = Date.now, options: PapercutsStoreOptions = {}): Tool.Info<typeof PapercutsInput, typeof PapercutsOutput>`
- **Parameters / properties:** `PapercutsInput` is `Schema.Union([LogInput, ResolveInput, QueryInput])` (`tools/definitions/papercuts/service.ts:149`). The tables below list every field.
- **Returns / effects:** `QueriedOutput`, `LoggedOutput`, `ResolvedOutput`, or `RejectedOutput` (`tools/definitions/papercuts/service.ts:237`).
- **Errors:** `Tool.Error` with message `Failed to access papercut storage.` for any storage defect (`tools/definitions/papercuts/service.ts:288`). Every refusal is a `rejected` output, never a thrown error.

| Field | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"query" \| "log" \| "resolve"` | no | `query` | selects the action |
| `query` | string | no | none | words ranked by BM25 |
| `target` | string | no | none | surface filter, exact or prefix after canonicalization |
| `targetKind` | `"tool" \| "skill" \| "flag" \| "doc" \| "agent" \| "hook"` | no | none | kind filter |
| `groupId` | `pc_[0-9a-f]{12}` | no | none | read one group, or attach a log |
| `status` | `"open" \| "resolved" \| "all"` | no | `open` | status filter, ignored with `groupId` |
| `project` | `"all" \| "current"` | no | `all` | scope the read to the calling project |
| `sinceDays` | integer | no | none | lookback window on `lastSeenAt`, refused outside 1..365 |
| `limit` | integer | no | `10` | groups returned, refused outside 1..50 |
| `includeOccurrences` | boolean | no | `false` | add up to 5 samples, forced true with `groupId` |
| `tried` | string | for `log` | none | the command, tool call, flag, or skill step |
| `expected` | string | for `log` | none | behavior the contract promises |
| `actual` | string | for `log` | none | the observed failure |
| `suggestedFix` | string | no | none | a concrete change in Spectre |
| `workaround` | string | no | none | a verified workaround |
| `context` | string | no | none | repro details |
| `resolution` | string | for `resolve` | none | commit, PR, symbol, or reason |
| `fixedInVersion` | string | no | none | version that contains the fix |

Output shapes:

| Status | Fields |
| --- | --- |
| `queried` | `totalMatched`, `openGroups`, `resolvedGroups`, `scanTruncated`, `items`, `problems` |
| `logged` | `id`, `groupId`, `targetKind`, `canonicalTarget`, `wrote`, `deduplicated`, `alreadyLoggedInSession`, `reopened`, `saturated`, `scanTruncated`, `occurrences`, `projects`, `repos`, optional `knownWorkaround`, optional `previousResolution` |
| `resolved` | `groupId`, `stateStatus`, `wrote`, `resolution`, `prunedKeys`, `scanTruncated` |
| `rejected` | `action`, `reason` |

Each `items` entry is a `PapercutGroupSchema` value. The identity fields are `groupId`, `status`, `reopened`, `targetKind`, `target`, and `canonicalTarget`. The counters and times are `occurrences`, `sessions`, `projects`, `repos`, `firstSeenAt`, and `lastSeenAt`, plus `score` on a ranked query. The text fields are `latestTried`, `latestExpected`, `latestActual`, `suggestedFix`, `workaround`, `resolution`, `previousResolution`, and `fixedInVersion`. `samples` holds up to five occurrence samples (`tools/definitions/papercuts/service.ts:168`).

The refusal shapes, copied from source:

| Action | Rejection reasons |
| --- | --- |
| any | `Invalid groupId format: <id>`, `Unknown groupId: <id>`, `Unknown or truncated groupId: <id>` |
| `log` | `target must be non-empty.`, `tried must be non-empty.`, `expected must be non-empty.`, `actual must be non-empty.`, `target must contain a valid surface name.`, `Explicit groupId <id> targets <a>, not <b>.`, the occurrence capacity message |
| `resolve` | `resolution must be non-empty.`, `Unknown groupId: <id>`, `Explicit groupId <id> targets <a>, not <b>.`, the state capacity message |

### `query` (default action)

- **Kind:** tool action
- **Signature:** `QueryInput` (`tools/definitions/papercuts/service.ts:110`)
- **Returns:** `QueriedOutput`. Status defaults to `open`. Text ranks by BM25 over `target`, `canonicalTarget`, and the concatenated body, with an exact-target bonus (`tools/definitions/papercuts/normalize.ts:233`).
- **Errors:** `Invalid groupId format: <id>`.

### `log`

- **Kind:** tool action
- **Signature:** `LogInput` (`tools/definitions/papercuts/service.ts:50`)
- **Returns:** `LoggedOutput`. The write takes the process-wide lock, loads the store, resolves the group, and appends one occurrence at `papercut:v1:o:<uuidv7>` (`tools/definitions/papercuts/service.ts:777`). The lock is one `Semaphore` for the whole process by design: `ctx.storage` has no compare-and-set, so a per-instance lock would let two project instances interleave a read-modify-write (`tools/definitions/papercuts/store.ts:48`); `#226` allows that exception.
- **Errors:** the empty-field refusals, the surface-name refusal, an invalid, unknown, or truncated `groupId`, the canonical mismatch, and the occurrence capacity message.

### `resolve`

- **Kind:** tool action
- **Signature:** `ResolveInput` (`tools/definitions/papercuts/service.ts:87`)
- **Returns:** `ResolvedOutput`. A redundant state writes nothing and returns `wrote: false`. Every call prunes expired resolved groups after the write (`tools/definitions/papercuts/service.ts:1064`).
- **Errors:** `Invalid groupId format: <id>`, `resolution must be non-empty.`, an unknown or truncated `groupId`, and the state capacity message.

### `PapercutsService.summarize`

- **Kind:** service method, read-only
- **Signature:** `summarize(cutoffAt: number, options?: PapercutsRollupOptions): Effect.Effect<PapercutRollup>` (`tools/definitions/papercuts/service.ts:1098`)
- **Returns / effects:** `status: "ok" | "unavailable"`, `openGroups`, `newReportsInWindow`, `scanTruncated`, and `topGroups` with `groupId`, `targetKind`, `target`, `projects`, `occurrences`, `reopened`. A storage defect yields `unavailable` instead of a failure.
- **Errors:** none for typed failures and defects, which degrade to `unavailable`. Interrupts propagate.

## 6. Lifecycle

```mermaid Log call
sequenceDiagram
  actor Model
  participant Tool as tools.spectre.papercuts
  participant Store as store.ts
  participant Fold as fold.ts
  participant Host as ctx.storage
  Model->>Tool: "log(tried, expected, actual)"
  Tool->>Store: "writeLock.withPermits(1)"
  Store->>Host: "scan(papercut:v1:o:, after, limit)"
  Host-->>Store: "entries, next"
  Store->>Host: "scan(papercut:v1:s:, after, limit)"
  Host-->>Store: "entries, next"
  Store->>Fold: "foldEvents(occurrences, states)"
  Fold-->>Store: "groups, problems"
  Tool->>Tool: "redactText, canonicalizeTarget, computeGroupId"
  Tool->>Host: "set(papercut:v1:o:<uuidv7>, record)"
  Tool-->>Model: "LoggedOutput"
```

The log is append-only. An occurrence never changes an existing key, and a state event is a new key with a new UUIDv7. Every read rebuilds the groups from the full prefix scan, so a write has no cached state to invalidate. Event order comes from `(at, id)`, with occurrence before state on an exact tie (`tools/definitions/papercuts/fold.ts:254`). Retention runs after a resolve and never during a truncated scan. A partial scan cannot prove that every key of a group is visible (`tools/definitions/papercuts/store.ts:231`). A group holds at most 50 occurrences since its last resolve, and one session counts once (`tools/definitions/papercuts/service.ts:794`). The store keeps durable state only in `ctx.storage`, and a plugin reload loses nothing.

## 7. Failure modes

| Failure | How it surfaces | What recovers it |
| --- | --- | --- |
| a storage read or write dies | `Tool.Error: Failed to access papercut storage.` | fix the host store, then retry |
| a stored row fails its schema | `problems` lists the skipped row count | nothing. The row stays out of the fold. |
| the state scan reaches its cap | `rejected` with the state capacity message | raise `stateScanCap`, or wait for expired groups to age out |
| the occurrence scan reaches its cap | `rejected` with the occurrence capacity message | raise `occurrenceScanCap`, or wait for retention |
| the full scan hits the cap | `scanTruncated: true`, retention skipped | raise `stateScanCap` or `occurrenceScanCap` |
| the `groupId` is unknown and the scan truncated | `Unknown or truncated groupId: <id>` | retry with a larger scan cap |
| the same session repeats a group | `wrote: false`, `alreadyLoggedInSession: true` | log a new workaround, or resolve and let it recur |
| one group passes 50 occurrences since its last resolve | `wrote: false`, `saturated: true` | resolve the group or accept the cap |
| a group has only state events | `problems` names the state-only group | none. A group needs one occurrence. |
| nocturna cannot read the store | rollup `status: "unavailable"` | the audit reports the store as unavailable |

## 8. Evidence

```sh
bun test ./test/tools/papercuts.test.ts
# 18 pass, 0 fail, 227 expect() calls, Ran 18 tests across 1 file. [389.00ms]
```

```sh
bun run ~/.local/share/spectre/feature-docs/swarms/docs/papercuts/probe.ts
# second  {"status":"logged","groupId":"pc_7d0214347b94","deduplicated":true,"occurrences":2,"projects":2,"repos":["app"]}
# query   {"status":"queried","totalMatched":1,"items":[{"occurrences":2,"sessions":2,"projects":2,...}]}
# resolve {"status":"resolved","groupId":"pc_7d0214347b94","wrote":true,"resolution":"Fixed in PR #178"}
# reopen  {"status":"logged","groupId":"pc_7d0214347b94","reopened":true,"occurrences":3,"previousResolution":"Fixed in PR #178"}
# stable-id true
# redact Authorization: Bearer [REDACTED_AUTH]
# path at [REDACTED_PATH]
# keys papercut:v1:o:<uuidv7>, papercut:v1:o:<uuidv7>, papercut:v1:o:<uuidv7>, papercut:v1:s:<uuidv7>
```

```sh
bun -e 'import { Schema } from "effect"; import { PapercutsInput } from "./tools/definitions/papercuts/index.ts";
console.log(Schema.decodeUnknownOption(PapercutsInput)({ limit: -5 })._tag,
  Schema.decodeUnknownOption(PapercutsInput)({ limit: 9999 })._tag)'
# None None
```

```sh
cd /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev
git show v2.6.7:packages/core/src/plugin/host.ts | sed -n '768,772p'
# export function storage(kv: KV.Interface, pluginID: string): Plugin.Context["storage"] {
#   const namespace = `plugin:${pluginID
#     .split("")
#     .map((value) => value.charCodeAt(0).toString(16).padStart(4, "0"))
#     .join("")}:`
git show v2.6.7:packages/core/src/kv.ts | sed -n '79,80p;118p'
# scan: Effect.fn("KV.scan")(function* (options) {
#   const limit = Number.isNaN(options.limit) ? 100 : Math.min(Math.max(Math.floor(options.limit ?? 100), 1), 1000)
# export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node] })
git show v2.6.7:packages/core/src/permission/policy.ts | sed -n '133,134p'
# export function evaluate(policy: Policy, action: string, resource: string, options?: EvaluateOptions): Permission.Rule {
#   return evaluateRule(policy, action, resource, options) ?? { action, resource: "*", effect: "ask" }
```

```sh
rg -c papercuts spectre.default.json
# no match, exit 1: no rule in the shipped default config names the action
```

Mermaid rendering for both diagrams comes from the page check: `bun run docs.check -- docs/features/papercuts.md` renders every fence through `pele`. The same check resolves every `packages/...:line` citation through `git show v2.6.7:<path>`. These tests and source lines back the rest of the page. The deterministic fold, the same-millisecond tie-break, and the regression reopen are at `test/tools/papercuts.test.ts:741` and `test/tools/papercuts.test.ts:787`. The BM25 ranking and the concurrency serialization are at `test/tools/papercuts.test.ts:920`. The 1,000-row pagination is at `test/tools/papercuts.test.ts:1030`. The retention order and the truncation guard are at `test/tools/papercuts.test.ts:1149`. The storage-defect isolation is at `test/tools/papercuts.test.ts:1401`. The Code Mode call path at `tools.spectre.papercuts` is at `test/tools/papercuts.test.ts:1537`.

## 9. Gaps and friction

The seven gap-lens checks, measured: primitive pass (`ctx.storage` and `Tool.Error`), registration pass (`ctx.tool.transform`), and docs pass. Schema passes, because the input schemas refuse the ranges their descriptions state. Permission passes, because the host engine holds the `papercuts` action. Suspend does not apply, because each call is one local write.

None measured. The process-wide `Semaphore` is the `#226` exception, not a leak. `ctx.storage` is process-wide and has no compare-and-set, so a per-instance lock would let two project instances interleave a read-modify-write. `test/lifecycle/scope.test.ts` asserts the lock is one object per process. It also asserts the source names that reason (`tools/definitions/papercuts/store.ts:48`).

## 10. References

- **Entry points:** `tools/definitions/papercuts/index.ts:20`, `tools/definitions/papercuts/service.ts:466`, `tools/definitions/papercuts/service.ts:837`, `tools/definitions/papercuts/service.ts:1015`, `tools/definitions/papercuts/service.ts:1018`
- **Registration:** `tools/index.ts:60`, `tools/index.ts:81`
- **Internals:** `tools/definitions/papercuts/store.ts:15`, `tools/definitions/papercuts/store.ts:141`, `tools/definitions/papercuts/fold.ts:267`, `tools/definitions/papercuts/normalize.ts:130`, `tools/definitions/papercuts/redact.ts:93`
- **Read path:** `tools/definitions/nocturna/service.ts:842`, `skills/definitions/spectre-mode/SKILL.md:95`
- **Tests:** `test/tools/papercuts.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/storage.ts`, `packages/core/src/plugin/host.ts`, `packages/core/src/kv.ts`, `packages/core/src/permission/policy.ts`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md), [Nocturna](./nocturna.md)
