---
feature: comments
title: Comment and suppression inventory
description: Inventory code comments, docblocks, and lint or type suppressions in files and directories
status: built
owner: tools/definitions/comments/index.ts, skills/definitions/code-hygiene/SKILL.md, skills/definitions/playbook-refactoring/SKILL.md, test/comments/inventory.test.ts
opencode: 2.6.7
verified: 2026-12-19
issues: 196
---

# Comment and suppression inventory

> Scan source files and directories for comment lines and suppressed lint or type checks, so an audit starts from a measured list. It is for an agent or maintainer about to delete a comment, review a diff, or count the suppressions a change adds.

**What you get**

- Every comment line in a scope, with its file, line, kind, and text.
- A count of suppression directives next to the total, so a diff shows what it silences.
- A page contract that keeps a large scope readable and states when more hits remain.

## At a glance

| | |
| --- | --- |
| Status | built. Read-only, with no config, no cache, and no state |
| OpenCode surface | `ctx.location.directory` supplies the project root, and `ctx.tool.transform` registers the tool (tools/index.ts:25, tools/index.ts:65) |
| Entry points | `tools.spectre.comments` inside Code Mode, and the `code-hygiene` skill and `playbook-refactoring` playbook that call it |
| Configuration | none. The page size default is `DEFAULT_LIMIT = 400` (tools/definitions/comments/execute.ts:91) |
| Tests | test/comments/inventory.test.ts |

## 1. Problem

A comment is a claim that code alone cannot make, and a suppression is a claim that a check should not see a line. Both accumulate in places nobody lists. A maintainer about to delete a comment reads one file and guesses at the rest of the tree. A reviewer asking "does this diff silence a rule" reads every hunk. Plain search fails here, because `//` sits in URLs, strings, and regex literals, and `#` sits inside YAML values and Python docstrings. The audit starts from a guess about scope, and a guess is the part that misses a file.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Target | one file or directory in `targets`, resolved against the project directory |
| Scope | every target in one call, read in the order given |
| Hit | one comment line, carrying `file`, `line`, `kind`, and `text` |
| Kind | `comment`, `doc`, or `suppression`, decided per line |
| Suppression | a directive that silences a linter or a type checker, such as `eslint-disable` or `@ts-ignore` |
| Page | the slice of hits that the call returns, bounded by `limit` and `offset` |
| Scan | the lexical read of one file that yields its hits |
| Style | `c` for `//` and `/* */`, `hash` for `#`, or `both`, chosen by extension or well-known filename |
| Unsupported | a direct file target whose style no extension or name maps to, listed in `unsupported` instead of `empty` |

```mermaid Architecture
flowchart LR
  subgraph Host["OpenCode"]
    Transform["ctx.tool.transform"]
    Execute["execute sandbox"]
    Model["model call"]
  end
  subgraph Spectre["Spectre comments tool"]
    Input["Input: targets, limit, offset"]
    Inventory["inventory"]
    Files["filesIn"]
    Scan["scanFile"]
    Classify["classify"]
    Output["Output: hits, counts, errors, unsupported"]
  end
  Transform -->|"register(comments)"| Input
  Model -->|"call spectre.comments"| Execute
  Execute -->|"run execute"| Input
  Input -->|"resolve(targets)"| Inventory
  Inventory -->|"walk(directory)"| Files
  Files -->|"skip and sort"| Scan
  Scan -->|"tokenize(text)"| Classify
  Classify -->|"label(kind)"| Scan
  Scan -->|"push hits"| Inventory
  Inventory -->|"page(offset, limit)"| Output
  Output -->|"return"| Execute
```

The tool registers once and then waits. `ctx.tool.transform` receives the `comments` value and adds it under the `spectre` namespace (tools/index.ts:65). A model call reaches it inside the Code Mode sandbox as `spectre.comments` (tools/definitions/comments/execute.ts:352). The `execute` edge carries the input object, and each target resolves against the directory bound at registration behind the read permission gate (tools/definitions/comments/execute.ts:362-378). A directory target crosses `walk` to `filesIn`. That globs the extension registry and the well-known file names, drops the skip set, and sorts the result (tools/definitions/comments/execute.ts:221-246). Each file's basename picks a style from the registry (tools/definitions/comments/execute.ts:152-158). The `c` style runs one tokenizer over `//` and `/* */`, and `hash` over `#`. The `both` style runs both and keeps one hit per line (tools/definitions/comments/execute.ts:160-219). The tokenizers pair comments with string literals (tools/definitions/comments/execute.ts:129-133), and in Python files a line-start triple-quoted string is a docstring and yields `doc` hits. A direct file with no style lands in `unsupported`. `classify` labels each comment line, and the label travels back into the hit list (tools/definitions/comments/execute.ts:135-140). `inventory` collects every hit from every target, then slices the page at `offset` and `limit` (tools/definitions/comments/execute.ts:290-348). The counts describe the whole scope, so `total` can exceed the page. The `return` edge carries one `Output` object, and the call writes nothing.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.directory` | the project root, captured once at registration | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/plugin.ts:30`, `packages/schema/src/location.ts:20` |
| `ctx.tool.transform` | one `comments` tool and the shared `spectre` namespace | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/tool.ts:64`, `packages/plugin/src/effect/registration.ts:27` |
| `Tool.Info` | name, description, input schema, output schema, options, and execute | `@opencode/plugin` `v2.6.7`: `packages/schema/src/tool.ts:147` |
| `Tool.Options.codemode` | `{ idempotent: true }`, so the host keeps the tool inside Code Mode and may re-run it after a suspend | `@opencode/plugin` `v2.6.7`: `packages/schema/src/tool.ts:80`, `packages/schema/src/tool.ts:91` |
| `Tool.Options.permission` | `"read"`, the permission action the host evaluates instead of the tool id | `@opencode/plugin` `v2.6.7`: `packages/schema/src/tool.ts:79`, `packages/core/src/tool.ts:636` |
| Code Mode tool path | `spectre.comments`, built from the namespace and the tool name | `@opencode/plugin` `v2.6.7`: `packages/core/src/codemode/tool.ts:1474` |
| `Tool.Context` | the second `execute` argument, which this tool ignores | `@opencode/plugin` `v2.6.7`: `packages/schema/src/tool.ts:39` |

The tool registers inside `tools.update`, which runs third in the plugin effect, after agents and skills (index.ts:34-37). Spectre constructs `comments` from the project directory before the transform runs (tools/index.ts:25). The transform returns a `Registration` bound to the plugin scope, so the tool lives and dies with the project instance (packages/plugin/src/effect/registration.ts:27).

At the pin, the plugin `Context` exposes no file-read or content-search domain (packages/plugin/src/effect/plugin.ts:28-68). The scanner therefore reads with `Bun.file`, and it adds a value to the host registry rather than replacing a built-in. Code Mode is the only surface. With Code Mode on, the host keeps out of the direct list every tool whose `codemode` is not `false` (packages/core/src/tool/runtime.ts:410, packages/core/src/tool.ts:637). The path inside the sandbox joins the namespace and the name with a dot (packages/core/src/codemode/tool.ts:1474). The sandbox treats a dot as a namespace separator (packages/codemode/src/codemode/tool-runtime.ts:133).

## 4. Using it

### Inventory one file before deleting its comments

```js
const page = await tools.spectre.comments({ targets: ["tools/definitions/goal/contract.ts"] })
```

The call returns seven hits, all `doc`, and `total` is 7 (see Evidence).

### Inventory a tree and page through it

```js
const targets = ["skills", "tools"]
let offset = 0
let page = await tools.spectre.comments({ targets, limit: 100, offset })
while (page.truncated) {
  offset += 100
  page = await tools.spectre.comments({ targets, limit: 100, offset })
}
```

`offset` counts hits across the whole scope, not per target, so the next page starts where the last one stopped. `total` describes the whole scope on every page.

### Count the suppressions a change adds

Read `suppressions` for the count, and filter `hits` on `kind === "suppression"` for the lines. A target that carries no comment lands in `empty`. A direct file whose language has no lexer lands in `unsupported`. A narrow scope reports itself instead of reading as clean.

## 5. Contract

### `tools.spectre.comments`

- **Kind:** tool, in the `spectre` namespace, Code Mode idempotent, permission `read`
- **Signature:** `comments(ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output>` (tools/definitions/comments/index.ts:10)
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `targets` | array of string | yes | none | files or directories to inventory, relative to the project directory or absolute |
| `limit` | integer | no | 400 | hits to return in the page, refused below 0 |
| `offset` | integer | no | 0 | hits to skip before the page starts, refused below 0 |

- **Returns / effects:** one object wrapped by the host as `{ output }` (tools/definitions/comments/execute.ts:382). The tool writes no file and keeps no state.
- **Errors:** inventory failures are `errors` entries and the other targets still scan; a permission denial fails the call with `Tool.Error` before any scan (tools/definitions/comments/execute.ts:362-378).

The output shape, copied from source:

```ts
const Output = Schema.Struct({
  hits: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      line: Schema.Number,
      kind: Schema.Literals(["comment", "doc", "suppression"]),
      text: Schema.String,
    }),
  ),
  errors: Schema.Array(Schema.Struct({ target: Schema.String, reason: Schema.String })),
  empty: Schema.Array(Schema.String),
  unsupported: Schema.Array(Schema.String),
  total: Schema.Number,
  suppressions: Schema.Number,
  scanned: Schema.Number,
  truncated: Schema.Boolean,
});
```

| Field | Meaning |
| --- | --- |
| `hits` | the page, in target order, then file order, then line order |
| `errors` | targets that failed to resolve, each with its reason |
| `empty` | targets that produced no hit |
| `unsupported` | direct file targets whose extension or name has no lexer; zero hits there is not evidence of no comments |
| `total` | hit count across the whole scope, before the page |
| `suppressions` | hits of kind `suppression` across the whole scope |
| `scanned` | files that produced at least one hit, not files read (test/comments/inventory.test.ts:524-528) |
| `truncated` | true when hits remain after this page |

`file` is relative to the project directory, and a target outside that directory yields a path with a leading `..` (tools/definitions/comments/execute.ts:272). `kind` follows three rules in order: a suppression directive wins, then a doc block, a Python docstring, or a line whose trimmed text starts with `*` or `///`, then `comment` (tools/definitions/comments/execute.ts:135-140).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Model
  participant Execute as execute sandbox
  participant Tool as comments tool
  participant Disk as Bun.file
  Model->>Execute: tools.spectre.comments(input)
  Execute->>Tool: execute(input)
  Tool->>Tool: resolve targets
  Tool->>Disk: stat(target)
  Disk-->>Tool: file or directory
  Tool->>Disk: glob and read each file
  Disk-->>Tool: text
  Tool->>Tool: tokenize, classify, page
  Tool-->>Execute: output
  Execute-->>Model: result
```

Registration happens once per project instance, and `execute` runs per call. A call reads every file in scope, so work grows with the tree, not with `limit`. `limit` and `offset` only cut the returned array (tools/definitions/comments/execute.ts:337). The tool holds no state between calls, so `codemode.idempotent` is honest here. A suspend and a re-run read the same files and return the same page. Order is deterministic because `filesIn` sorts its result and `inventory` keeps the target order (tools/definitions/comments/execute.ts:245). A file that changes between two calls changes the output, and that is the only source of variation.

## 7. Failure modes

| Condition | Surface | Recovery |
| --- | --- | --- |
| A target does not resolve | an `errors` entry with reason `no such file or directory` (tools/paths.ts:29), and the other targets still scan | fix the path |
| A direct file target has an unknown extension or name | the path in `unsupported` (tools/definitions/comments/execute.ts:275) | add the language to the registry, or report it open |
| A supported file has no comment, or a directory holds no supported file | the target name in `empty` (tools/definitions/comments/execute.ts:333-334) | check the language is listed, or widen the scope |
| A dot directory such as `.github` holds the file | the glob runs with `dot: false` (tools/definitions/comments/execute.ts:231), so the file yields no hit | name the file as a target |
| `limit` or `offset` is negative | a decode refusal (`None`) | pass a non-negative integer |
| Two targets overlap, such as `.` and a file inside it | the same line appears twice and `total` counts both (tools/definitions/comments/execute.ts:304-335) | de-duplicate the target list |
| A plain block line starts with `*` | the line classifies as `doc`, not `comment` (tools/definitions/comments/execute.ts:137) | read `kind` as a hint |
| A file cannot be read between the walk and the read | an `errors` row names the file and the read reason (tools/definitions/comments/execute.ts:268-281), and the other targets still scan | fix the permission, or run the call again |

## 8. Evidence

```sh
bun test test/comments
# 49 pass, 0 fail, 5420 expect() calls, Ran 49 tests across 1 file
```

```sh
bun -e 'import { Effect } from "effect"; import { comments } from "./tools/definitions/comments/index.ts";
const ctx = { location: { directory: process.cwd() }, permission: { assert: () => Effect.void } };
const tool = comments(ctx);
const page = (await Effect.runPromise(tool.execute({ targets: ["tools/definitions/goal/contract.ts"] },
  { progress: () => Effect.void }))).output;
console.log(JSON.stringify({ total: page.total, scanned: page.scanned, kinds: [...new Set(page.hits.map((h) => h.kind))],
  first: page.hits[0] }))'
# {"total":7,"scanned":1,"kinds":["doc"],"first":{"line":3,"kind":"doc","text":"/** The host's cap at `packages/core/src/plugin/goal.ts` in OpenCode 2.5.1. */","file":"tools/definitions/goal/contract.ts"}}
```

```sh
bun -e 'import { Effect } from "effect"; import { comments } from "./tools/definitions/comments/index.ts";
const ctx = { location: { directory: process.cwd() }, permission: { assert: () => Effect.void } };
const run = async (input) => (await Effect.runPromise(comments(ctx).execute(input,
  { progress: () => Effect.void }))).output;
const page = await run({ targets: ["nope.ts", "tools/definitions/goal/contract.ts"] });
console.log(JSON.stringify({ errors: page.errors, total: page.total, scanned: page.scanned }))'
# {"errors":[{"target":"nope.ts","reason":"no such file or directory"}],"total":7,"scanned":1}
```

```sh
D=$(mktemp -d); mkdir -p "$D/.github/workflows" "$D/src"
printf '# ci\n' > "$D/.github/workflows/ci.yml"; printf '// app\n' > "$D/src/app.ts"
D="$D" bun -e 'import { Effect } from "effect"; import { comments } from "./tools/definitions/comments/index.ts";
const t = comments({ location: { directory: process.env.D }, permission: { assert: () => Effect.void } });
const page = (await Effect.runPromise(t.execute({ targets: ["."] }, { progress: () => Effect.void }))).output;
console.log(JSON.stringify({ files: page.hits.map((h) => h.file), total: page.total, empty: page.empty }))'
# {"files":["src/app.ts"],"total":1,"empty":[]}
```

The `.github` file produces no hit, while `src/app.ts` does. The glob never enters a dot directory.

```sh
bun -e 'import { comments } from "./tools/definitions/comments/index.ts"; import { Schema } from "effect";
console.log(Schema.decodeUnknownOption(comments("/tmp").input)({ targets: ["."], limit: -5, offset: -2 })._tag)'
# None
```

```sh
ls skills/definitions | grep -i hygiene
# code-hygiene
# principle-hygiene
```

The test at test/comments/inventory.test.ts:532-550 drives an unreadable file and an unreadable directory, and asserts the `errors` rows for both.

## 9. Gaps and friction

None measured.

The seven gap-lens checks return pass for primitive, registration, scope, permission, suspend, schema, and docs. Check 1 names `Bun.file` and finds no file-read domain on the plugin `Context` at the pin. Check 6 accepts `codemode.idempotent` because the tool reads and writes nothing.

## 10. References

- **Entry points:** tools/definitions/comments/execute.ts:352, tools/definitions/comments/execute.ts:290
- **Internals:** tools/definitions/comments/execute.ts:160, tools/definitions/comments/execute.ts:135, tools/definitions/comments/execute.ts:221, tools/definitions/comments/execute.ts:91, tools/definitions/comments/execute.ts:12, tools/definitions/comments/execute.ts:152
- **Registration:** tools/index.ts:25, tools/index.ts:65, tools/index.ts:82
- **Tests:** test/comments/inventory.test.ts
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/plugin.ts:28`, `packages/plugin/src/effect/tool.ts:64`, `packages/plugin/src/effect/registration.ts:27`, `packages/schema/src/tool.ts:74`, `packages/schema/src/tool.ts:80`, `packages/schema/src/tool.ts:147`, `packages/schema/src/location.ts:20`, `packages/core/src/tool.ts:637`, `packages/core/src/tool/runtime.ts:410`, `packages/core/src/codemode/tool.ts:1474`, `packages/codemode/src/codemode/tool-runtime.ts:133`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md), [Tool registration and Code Mode](./tools-system.md), [Skills system](./skills-system.md), [Agents](./agent-registry.md)
