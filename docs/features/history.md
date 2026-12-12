---
feature: history
title: File commit history, blame, pickaxe, and ownership
description: Read a file's commits, line blame, pickaxe origin, and ownership without writing state
status: built
owner: tools/definitions/history/read.ts, tools/definitions/history/parse.ts, tools/definitions/history/index.ts, test/history/history.test.ts, test/tools/history.test.ts
opencode: 2.5.1
verified: 2026-12-08
issues: 196
---

# File commit history, blame, pickaxe, and ownership

> Read why a file's lines exist, from the commits, the line author, the diff origin, and the ownership share. It is for a maintainer or an agent who must explain code that carries no explanation.

**What you get**

- The commit that last touched a line, with its author, date, and subject.
- The commit that added or removed an exact string, even when no message names it.
- The top author's share of the whole file history, and a count of commits that carry a body.

## At a glance

| | |
| --- | --- |
| Status | built. Read-only, with no config, no cache, and no state |
| OpenCode surface | `ctx.location.directory` supplies the working tree, and `ctx.tool.transform` registers the tool. The host exposes no commit log, blame, or pickaxe query, so the reader spawns `git` itself |
| Entry points | `tools.spectre.history` |
| Configuration | none. Defaults `DEFAULT_LIMIT = 20` and `DEFAULT_MAX_BODY_CHARS = 2000` (tools/definitions/history/read.ts:93) |
| Tests | test/history/history.test.ts, test/tools/history.test.ts |

## 1. Problem

Git records why a line exists, and the record sits in four separate commands. A maintainer who asks who wrote a line runs `git blame` and reads porcelain output. A maintainer who asks why the line exists runs `git log`, then reads a wall of messages. A line that no message names needs `git log -S`, and few people reach for it. The answer sits in the repository and stays out of reach at the moment someone needs it. The cost is a line that nobody defends, copied forward for years.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Window | the commits the caller asked to see, capped by `limit` and narrowed by the filters |
| Whole history | the file's commits read from author and date headers alone, up to a 100000-commit cap |
| Pickaxe | a diff search for text that a commit added or removed |
| Blame | the commit that last touched one line |
| Body | the part of a commit message below the subject |
| Ownership | the top author's share of the whole history, plus a count of authors under 5 percent |

```mermaid Architecture
flowchart LR
  subgraph Spectre["Spectre history reader"]
    Input["input: path, line, contains, matches"]
    Parse["parse and rank"]
    Report["Report"]
  end
  subgraph Git["git subprocess, one per query"]
    Tracked["ls-files --error-unmatch"]
    Log["log --max-count and filters"]
    Created["log --diff-filter=A"]
    Blame["blame --line-porcelain"]
    Headers["log --format author and date"]
  end
  Input -->|"spawn"| Tracked
  Tracked -->|"not tracked"| Refuse["found false, one problem"]
  Tracked -->|"tracked"| Log
  Tracked -->|"tracked"| Created
  Tracked -->|"tracked"| Blame
  Tracked -->|"tracked"| Headers
  Log -->|"stdout"| Parse
  Created -->|"stdout"| Parse
  Blame -->|"stdout"| Parse
  Headers -->|"stdout"| Parse
  Parse -->|"assemble fields"| Report
```

The reader starts with the input and a tracked-path check. `git ls-files --error-unmatch` decides between a refusal and the four reads that follow. The main `git log` read applies `limit`, the `contains` message filter, and the `matches` pickaxe filter. A second `git log --diff-filter=A` read finds the commit that created the file. `git blame --line-porcelain` runs only when the caller names a line. A header-only `git log` read covers the whole history, and feeds ownership, the first date, and the churn warning. Every edge labelled `stdout` crosses back into Spectre for parsing. The parser keeps a record only when its sha and short id are hex and its subject is not empty. A shifted record never reads as evidence. The final assembly omits a null optional field instead of sending `null` to the model.

Two asymmetries follow from the diagram. Ownership comes from the whole history, while `authors` comes from the returned window. `first` comes from the whole history, while `last` comes from the window, so a filter can leave `last` older than the file's newest commit.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.directory` | the project directory every git subprocess runs in | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/plugin.ts:30` and `packages/schema/src/location.ts:20` |
| `ctx.tool.transform` | one `history` tool and the shared `spectre` namespace | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/tool.ts:64` |
| `Tool.Info` | name, description, input schema, output schema, options, and execute | `@opencode/plugin` `v2.5.1`: `packages/schema/src/tool.ts:147` |
| `Tool.Options` | `permission: "read"` and `codemode.idempotent` | `@opencode/plugin` `v2.5.1`: `packages/schema/src/tool.ts:74` |

The tool registers inside `tools.update`, which runs third in the plugin effect, after agents and skills (index.ts:34-37). The transform returns a `Registration` bound to the plugin scope (packages/plugin/src/effect/registration.ts:27), so the tool lives and dies with the project instance. The reader uses `ctx.location.directory` rather than the process working directory, so the subprocess runs in the project directory.

The host owns a VCS domain, and it offers no query this feature needs. At the pin, `VcsDefinition` exposes `info`, `base`, `branches`, `status`, and `diff` only (packages/plugin/src/effect/vcs.ts:27). A commit log, a line blame, and a diff pickaxe are outside that set, so the reader shells to `git` through the Process service. The tool adds a value and never replaces a built-in.

## 4. Using it

### Find who last touched a line

```ts
tools.spectre.history({ path: "tools/definitions/history/read.ts", line: 111 })
```

The `blame` field carries the sha, author, ISO date, and commit summary for that line.

### Find the commit that introduced a string

```ts
tools.spectre.history({ path: "tools/definitions/history/read.ts", matches: "withBoundedBody" })
```

`matches` asks the diff, so it reaches a commit whose message says nothing about the text. Add `contains` to ask both questions at once, and the two filters apply together.

### Decide whether the history can answer why

`bodies` counts the commits in the window that carry a message body. A history of subjects alone cannot explain a decision, and the field says so before you read every row. `problems` carries a plain sentence when the reader has something to warn about, such as heavy recent churn.

## 5. Contract

### `tools.spectre.history`

- **Kind:** tool, in the `spectre` namespace, Code Mode idempotent, permission `read`
- **Signature:** `historyTool(context: Context<History>): Tool.Info<typeof Input, typeof Output>`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `path` | string | yes | none | file to read, relative to the project directory or absolute |
| `line` | number | no | none | also blame this line |
| `contains` | string | no | none | keep commits whose message contains this text |
| `matches` | string | no | none | keep commits whose diff added or removed this text |
| `limit` | integer | no | 20 | commits to return, newest first, refused below 1 |
| `maxBodyChars` | integer | no | 2000 | characters per body before truncation, refused below 0 |

- **Returns / effects:** one object, shaped as `Output` below. `found` is false only when git does not track the path. `introducedBy`, `blame`, `ownership`, `first`, `last`, and `problems` are absent when their value is empty, and the adapter omits them rather than sending `null` (tools/definitions/history/service.ts:82-91). `problems` arrives as one newline-joined string, while the reader returns an array (tools/definitions/history/service.ts:89). The filters narrow `commits` and `authors` only, and leave `introducedBy` and `ownership` unfiltered.
- **Errors:** nothing throws for a normal miss. An untracked path, a missing path, an unreadable blame line, a failed commit log, a `limit` that is not a positive integer, and recent churn each become a `found: false` or a `problems` entry.

```ts
const Input = Schema.Struct({
  path: Schema.String.annotate({
    description: "File to read the history of, relative to the project directory or absolute.",
  }),
  line: Schema.optionalKey(Schema.Number).annotate({
    description: "Also blame this line, which answers who last changed it and when.",
  }),
  contains: Schema.optionalKey(Schema.String).annotate({
    description:
      "Only commits whose MESSAGE contains this. Use it to find the one that explained itself.",
  }),
  matches: Schema.optionalKey(Schema.String).annotate({
    description:
      "Only commits whose DIFF added or removed this exact text. This is the pickaxe, and it is how you find the commit that introduced a line nobody wrote a message about.",
  }),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))).annotate({
    description: `Commits to return, newest first. Default ${DEFAULT_LIMIT}.`,
  }),
  maxBodyChars: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))).annotate({
    description: `Maximum characters per commit body before truncation. Default ${DEFAULT_MAX_BODY_CHARS}.`,
  }),
});

const Commit = Schema.Struct({
  sha: Schema.String,
  short: Schema.String,
  date: Schema.String,
  author: Schema.String,
  subject: Schema.String,
  body: Schema.String,
  reverts: Schema.Boolean,
});

const Output = Schema.Struct({
  path: Schema.String,
  found: Schema.Boolean,
  introducedBy: Schema.optionalKey(Commit),
  commits: Schema.Array(Commit),
  blame: Schema.optionalKey(
    Schema.Struct({
      line: Schema.Number,
      sha: Schema.String,
      author: Schema.String,
      date: Schema.String,
      summary: Schema.String,
    }),
  ),
  ownership: Schema.optionalKey(
    Schema.Struct({
      commits: Schema.Number,
      authors: Schema.Number,
      major: Schema.Struct({
        author: Schema.String,
        commits: Schema.Number,
        share: Schema.Number,
      }),
      minor: Schema.Number,
    }),
  ),
  reverts: Schema.Number,
  authors: Schema.Array(Schema.String),
  first: Schema.optionalKey(Schema.String),
  last: Schema.optionalKey(Schema.String),
  bodies: Schema.Number,
  problems: Schema.optionalKey(Schema.String),
});
```

The reader also exports `history(directory: string, input): Effect<Report, never, Process>` from tools/definitions/history/read.ts:145. `Report` keeps `problems` as a string array and every optional field as `null` (tools/definitions/history/read.ts:33). A direct caller handles nulls that the tool adapter already removed, and reads each git failure from the `problems` array.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Model
  participant Tool as tool execute
  participant Reader as history reader
  participant Git as git subprocess
  Model->>Tool: execute input
  Tool->>Reader: history directory and input
  Reader->>Git: ls-files --error-unmatch
  Git-->>Reader: exit code
  Reader->>Git: log max-count and filters
  Git-->>Reader: stdout
  Reader->>Git: log diff-filter A
  Git-->>Reader: stdout
  Reader->>Git: blame line-porcelain
  Git-->>Reader: stdout
  Reader->>Git: log author and date headers
  Git-->>Reader: stdout
  Reader-->>Tool: Report
  Tool-->>Model: output
```

A call runs five subprocesses at most, and each one finishes inside the call. The feature writes no file, opens no cache, and holds no state between calls, so `codemode.idempotent` is safe at a Code Mode suspend. The same input over the same repository returns the same output. Order matters inside the reader: the tracked check gates the rest, and a failed tracked check returns before any log read. The `limit` check follows the tracked check, and a refused `limit` also returns before any log read. The tool captures the directory once at registration (tools/index.ts:53), so every subprocess runs in the directory that the plugin instance was created for.

## 7. Failure modes

| Condition | Surface | Recovery |
| --- | --- | --- |
| The path is not in the repository | `found: false`, `commits: []`, problem `"<path> is not in the repository"` (tools/definitions/history/read.ts:170) | fix the path |
| The path exists on disk but git does not track it | `found: false`, problem `"<path> exists but git does not track it, so it has no history"` (tools/definitions/history/read.ts:169) | add the file to git |
| `line` is out of range or negative | `blame` absent, problem with git's own message (tools/definitions/history/read.ts:222) | pick a line inside the file |
| The main `git log` exits non-zero | `found: true`, `commits: []`, problem `"the commit log could not be read: <git's message>"` (tools/definitions/history/read.ts:81) | read the problem; the history is unread, not empty |
| A `limit` below 1, or a `maxBodyChars` below 0, or either one fractional | a decode refusal (`None`); the reader also refuses a non-positive integer with a problem (`tools/definitions/history/read.ts:174`) | pass `limit` at least 1 and `maxBodyChars` at least 0 |
| The filters match no commit | `found: true`, `commits: []`, no problem | widen the filter |
| More than 90 days of churn covers part of the history | problem `"N of the last M commits to this file are under 90 days old, so its shape is still moving"` (tools/definitions/history/read.ts:222) | treat the newest commits as unstable |

## 8. Evidence

```sh
bun test test/history/ ./test/tools/history.test.ts
# 36 pass, 0 fail, 109 expect() calls, Ran 36 tests across 2 files
```

```sh
bun -e 'const { history } = await import("./tools/definitions/history/read.ts");
const { Effect } = await import("effect");
const { Process } = await import("./tools/process.ts");
const r = await Effect.runPromise(history(process.cwd(), { path: "tools/definitions/history/read.ts", line: 111 }).pipe(Effect.provide(Process.layer)));
console.log(JSON.stringify({ found: r.found, commits: r.commits.length, blame: r.blame,
  ownership: r.ownership, bodies: r.bodies, problems: r.problems }))'
# {"found":true,"commits":6,"blame":{"line":111,"sha":"206c189ffd31e564a425ff37cc459da21b8930e3",
# "author":"Yago Riveiro","date":"2026-11-19","summary":"feat(search,history): fix non-empty search
# content, budgeted widening, and lightweight history scan (#143)"},"ownership":{"commits":6,
# "authors":1,"major":{"author":"Yago Riveiro","commits":6,"share":1},"minor":0},"bodies":6,
# "problems":[]}
```

```sh
git log --format=%H --max-count=2.7 -- tools/definitions/history/read.ts; echo $?
# fatal: '2.7': not an integer
# 128
```

```sh
bun -e 'const { history } = await import("./tools/definitions/history/read.ts");
const { Effect } = await import("effect");
const { Process } = await import("./tools/process.ts");
const r = await Effect.runPromise(history(process.cwd(), { path: "tools/definitions/history/read.ts", limit: 2.7 }).pipe(Effect.provide(Process.layer)));
console.log(r.found, r.commits.length, r.problems)'
# true 0 [ "limit must be a positive integer: 2.7" ]
```

```sh
bun -e 'import { Schema, Effect, Layer } from "effect"; const { historyTool, historyAppLayer } = await import("./tools/definitions/history/index.ts");
const built = Effect.runSync(Effect.scoped(Effect.gen(function* () { return yield* Layer.build(historyAppLayer(process.cwd())); })));
const d = Schema.decodeUnknownOption(historyTool(built).input);
console.log(d({ path: "x", limit: 0 })._tag, d({ path: "x", limit: 2.7 })._tag, d({ path: "x", limit: -1 })._tag)'
# None None None
```

```sh
bun -e 'const { history } = await import("./tools/definitions/history/read.ts");
const { Effect } = await import("effect");
const { Process } = await import("./tools/process.ts");
const r = await Effect.runPromise(history(process.cwd(), { path: "tools/definitions/history/read.ts",
  matches: "zzz-no-such-text-anywhere" }).pipe(Effect.provide(Process.layer)));
console.log(r.found, r.commits.length, r.introducedBy?.subject, r.ownership?.commits, r.problems)'
# true 0 feat(tools): history, the git archaeology pstack's why had and we lacked 6 []
```

The last probe shows the filter boundary. A pickaxe with no hit empties `commits` and leaves `introducedBy` and `ownership` at their unfiltered values.

The tests in `test/history/history.test.ts` cover field separation, blame porcelain, reverts, both filters, body truncation, and the 90-day warning. The tests in `test/tools/history.test.ts` pin ownership over the whole history at test/tools/history.test.ts:61 and the window difference at test/tools/history.test.ts:78. Two cases run the reader in a child Bun process, with a path `git` shim that exits 1 for `log`. The first case asserts `found: true` and a `problems` entry. The second passes `limit: 2.7`, and asserts the refusal plus an empty log-call record.

## 9. Gaps and friction

None measured.

The seven gap-lens checks return pass for registration, scope, permission, suspend, schema, and docs. Check 1 names raw git and finds no host query for log, blame, or pickaxe at the pin. Check 5 passes on the `limit` and `maxBodyChars` types.

## 10. References

- **Entry points:** tools/definitions/history/index.ts:10, tools/definitions/history/read.ts:145
- **Internals:** tools/definitions/history/parse.ts:26, tools/definitions/history/parse.ts:81, tools/definitions/history/read.ts:16, tools/definitions/history/read.ts:52
- **Registration:** tools/index.ts:64, tools/index.ts:69
- **Tests:** test/history/history.test.ts, test/tools/history.test.ts
- **Upstream:** `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/plugin.ts:30`, `packages/schema/src/location.ts:20`, `packages/plugin/src/effect/registration.ts:27`, `packages/plugin/src/effect/tool.ts:64`, `packages/schema/src/tool.ts:147`, `packages/plugin/src/effect/vcs.ts:27`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md), [Tool registration and Code Mode](./tools-system.md), [Comment and suppression inventory](./comments.md)
