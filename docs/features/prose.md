---
feature: prose
title: Prose check
description: Check Markdown against ASD-STE100 rules, and rule on words with a local dictionary export.
status: built
owner: tools/definitions/prose/index.ts, tools/definitions/prose/rules.ts, tools/definitions/prose/dictionary.ts, tools/definitions/prose/DICTIONARY.md, skills/definitions/grammar/SKILL.md
opencode: 2.4.5
verified: 2026-12-08
issues: 181, 196, 203, 204, 221
---

# Prose check

> A tool that turns the ASD-STE100 house style into findings a maintainer can fix, plus an optional word ruling from the maintainer's own dictionary export.

**What you get**

- Every hard rule reports a file and a line, so a writer fixes the sentence where it sits.
- Two advisory rules state a habit without failing a run, so a claim about the code survives the check.
- A word ruling answers for the part of speech someone asked about, with the dictionary's own alternatives.

## At a glance

| | |
| --- | --- |
| Status | built, seven structural rules and an optional lexical half |
| OpenCode surface | `ctx.tool.transform` for registration, `ctx.location.directory` for the project root |
| Entry points | `tools.spectre.prose`, the `grammar` skill, the `pr` compose lint |
| Configuration | `dictionary` in `spectre.json`, resolved against the config file that names it, unset by default |
| Tests | `test/tools/prose.test.ts`, `test/tools/dictionary.test.ts` |

## 1. Problem

A maintainer edits a README, and the review says one sentence runs long without naming the rule or the line.
The house style cites ASD-STE100, a standard of numbered rules and a restricted approved vocabulary.
A reviewer who applies it from memory flags different sentences on different days.
The same drift hits a pull request body, a skill file, and a page of this documentation.
A rewrite becomes an opinion, because nobody can point at the rule that a sentence broke.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Hard rule | A finding that fails a check. Five rules carry it. |
| Advisory rule | A finding that a check reports and never fails. Passive voice and present perfect. |
| Target | A file or directory named in `targets`. A directory is walked for Markdown. |
| Finding | One rule, one line, one excerpt, and the reason the rule exists. |
| Structural half | The seven rules read from the text alone, with no word list. |
| Lexical half | A ruling on a word from the dictionary export. |
| Ruling | A verdict, the part of speech, the entry that decided, and the alternatives. |
| Verdict | One of `approved`, `not-approved`, or `unknown`. |
| Unknown | The export has no entry for the word. It is not a violation. |

```mermaid Prose check pipeline
flowchart TD
  IN["call: targets, text, words, disable, limit, offset"] --> DIS{"disable names a known rule?"}
  DIS -->|"no"| REFUSE["refuse(unknown rule)"]
  DIS -->|"yes"| TXT{"text given?"}
  TXT -->|"yes"| LT["lint(text) in memory"]
  TXT -->|"no"| RESOLVE["resolve(target, directory)"]
  RESOLVE -->|"not readable"| ERRORROW["errors row"]
  RESOLVE -->|"a file"| LF["lint(file)"]
  RESOLVE -->|"a directory"| WALK["filesIn walks .md, .mdx, .markdown"]
  WALK -->|"skip node_modules and .git"| LF
  LT --> FOUND["findings: hard or advisory"]
  LF --> FOUND
  FOUND --> PAGE["sort by file and line, then slice(offset, limit)"]
  IN --> ASK{"words given and a dictionary path?"}
  ASK -->|"no"| NORULING["rulings: empty"]
  ASK -->|"yes"| LOAD["loadDictionary(path)"]
  LOAD -->|"unreadable"| PROBLEM["dictionary.problem, every verdict unknown"]
  LOAD -->|"read"| RULE["approves(word, pos)"]
  RULE -->|"approved"| YES["verdict approved"]
  RULE -->|"not-approved"| NO["verdict not-approved with alternatives"]
  RULE -->|"no entry"| UNK["verdict unknown"]
  PAGE --> OUT["output: counts, findings, rulings, dictionary"]
  NORULING --> OUT
  YES --> OUT
  NO --> OUT
  UNK --> OUT
  PROBLEM --> OUT
  ERRORROW --> OUT
```

Read the diagram from the call down. A `disable` name that the rule set does not know stops the call before any file is read. A `text` payload goes straight to `lint`, so a caller checks one paragraph without a scratch file. A `target` resolves against the project directory, and a target that cannot be read becomes an `errors` row instead of a throw. A directory goes through `filesIn`, which walks `.md`, `.mdx`, and `.markdown` and skips `node_modules` and `.git`. `lint` reports each finding as hard or advisory, and the page sorts by file then line before it slices. The word half runs only when the call names `words` and a dictionary path exists. `loadDictionary` turns an unreadable export into a `problem` string, and `approves` returns one of three verdicts. The output carries both halves, the counts, and the dictionary metadata.

The rules split on what the text alone can prove. `tools/definitions/prose/rules.ts:26-73` holds six structural rules, and the long-sentence cap at `tools/definitions/prose/rules.ts:185-197` makes the seventh. The dictionary half sits in a separate module, so the structural check runs with no word list at all. A verdict never fails a check, because a word the reader did not check against the real standard is a claim rather than a fact.

## 3. How it integrates with OpenCode

Every OpenCode source below is at `v2.4.5`, the pin in `package.json`.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | one `add(prose)` call, then the `spectre` namespace | `@opencode/plugin` `v2.4.5`: `packages/plugin/src/effect/tool.ts:63-64` |
| `Tool.Info` | the value the transform accepts, typed against the schema | `packages/schema/src/tool.ts:142-155` |
| `Tool.Options` | `namespace: "spectre"`, `permission: "read"`, `codemode.idempotent: true` | `packages/schema/src/tool.ts:69-91` |
| `ctx.location.directory` | the base a relative target resolves against | `packages/plugin/src/effect/plugin.ts:30` |
| `Tool` re-export | the type the factory returns, imported from `@opencode/plugin/effect` | `packages/plugin/src/effect/index.ts:18` |

OpenCode gives one registry transform for tools, and Spectre adds one `Tool.Info` value through it. `tools.update` reads the config once, then builds the tool from the project directory and the configured dictionary path (`tools/index.ts:28-30`). It adds that value inside `ctx.tool.transform` (`tools/index.ts:48-51`). The namespace call that follows makes the dotted name `tools.spectre.prose` (`tools/index.ts:65-68`). The host types the value against `Tool.Info`, so a misspelled field is a compile error.

Spectre does not patch the registry after startup and registers no hook for this tool. No built-in tool at `v2.4.5` carries the name `prose`, so the registration shadows nothing. The tool holds no session state, and the only file it reads outside its targets is the dictionary the config names.

## 4. Using it

### Check a file or a directory

```js
await tools.spectre.prose({ targets: ["docs/features/prose.md"] })
await tools.spectre.prose({ targets: ["skills/definitions/grammar"] })
```

A directory walk finds Markdown at any depth and reports each finding with the path relative to the project directory.

### Check a sentence in memory

```js
await tools.spectre.prose({ text: "It is seamless; spin up." })
```

The answer carries three hard findings and no file on disk: one semicolon, one marketing adjective, and one phrasal verb.

### Rule on a word

```js
await tools.spectre.prose({ words: ["check", "secure", "grommet"] })
```

The configured dictionary answers `check` as approved for a noun. It answers `secure` as not approved, with five alternatives. It answers `grommet` as unknown, because the export holds no entry for that word.

### Silence one rule

```js
await tools.spectre.prose({ targets: ["skills/definitions/grammar"], disable: ["marketing-adjective"] })
```

The grammar skill names the marketing adjectives on purpose, so it is the one target that needs the exemption.

### Turn on the lexical half

```jsonc
{ "dictionary": "/Users/you/asd-ste100-dictionary.json" }
```

A relative path resolves against the config file that names it. A value of `null` removes a path an earlier config file set.

## 5. Contract

### `tools.spectre.prose`

- **Kind:** tool
- **Signature:** `export const prose = (directory: AbsolutePath, dictionary?: string): Tool.Info<typeof Input, typeof Output>`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `targets` | `string[]` | no | none | Files or directories. A directory is walked for Markdown. |
| `text` | `string` | no | none | Inline Markdown checked in memory. |
| `disable` | `string[]` | no | none | Rule names to skip. An unknown name refuses the call. |
| `words` | `string[]` | no | none | Words to rule on against the dictionary. |
| `dictionary` | `string` | no | configured path | A one-call override of the config path. |
| `limit` | `number` | no | `400` | Maximum findings returned. |
| `offset` | `number` | no | `0` | Findings skipped before the page starts. |

- **Returns / effects:**

| Field | Type | Meaning |
| --- | --- | --- |
| `findings` | array of `{ file, line, rule, level, text, why }` | The returned page of findings, sorted by file then line. |
| `errors` | array of `{ target, reason }` | Targets that could not be read. |
| `empty` | `string[]` | Targets and payloads with no finding. |
| `hard` | number | Hard findings in the whole result, before the slice. |
| `advisory` | number | Advisory findings in the whole result. |
| `total` | number | Every finding, before the slice. |
| `scanned` | number | Files and payloads that produced a finding. |
| `truncated` | boolean | True when the page stops before `total`. |
| `rulings` | array of `{ word, verdict, pos, headword, approvedFor, alternatives, meaning, page, alsoNotApprovedFor }` | One row per asked word. |
| `dictionary` | `{ path, issue, entries, problem? }` | Present only when the call ruled on words. |

- **Errors:** an unknown name in `disable` rejects the call with `unknown rule: <names>. known: <rule list>` (`tools/definitions/prose/index.ts:208-210`). An unreadable target becomes an `errors` row, never a throw (`tools/definitions/prose/index.ts:120-127`). An unreadable dictionary becomes `dictionary.problem` and every verdict is `unknown` (`tools/definitions/prose/dictionary.ts:131-150`).

The rule set is `semicolon`, `phrasal-verb`, `nominalization`, `marketing-adjective`, `passive-voice`, `present-perfect`, and `long-sentence` (`tools/definitions/prose/rules.ts:81`). The first four and the length cap are hard. Passive voice and present perfect are advisory.

### `dictionary`

- **Kind:** config
- **Signature:** `"dictionary"?: string | null` in `spectre.json` or `spectre.jsonc`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `dictionary` | string or null | no | none | Path to a JSON export, or `null` to remove one an earlier config file set. |

- **Returns / effects:** the merged config carries `{ path, from }`, resolved against the file that wrote the key (`tools/definitions/routing/load.ts:189-194`, `tools/definitions/routing/load.ts:211`). With no key, the tool skips the lexical half and still runs the seven rules.
- **Errors:** a missing file, a file that is not JSON, and JSON without an `entries` array each become a `problem` string on `dictionary`. None of them throws (`tools/definitions/prose/dictionary.ts:132-150`).

### `grammar`

- **Kind:** skill
- **Signature:** `id: "grammar"`, `autoinvoke: false`, catalog tier `push` (`skills/definitions/grammar/index.ts:4-13`)
- **Parameters / properties:** none. The skill loads the rule body from `skills/definitions/grammar/SKILL.md`.
- **Returns / effects:** the model reads the same rules the tool checks, plus the rules a regex cannot reach (`skills/definitions/grammar/SKILL.md:33-60`).
- **Errors:** none.

### `lintProse` and `countWords`

- **Kind:** library export
- **Signature:** `export const lint = (text: string, disabled: ReadonlySet<string> = new Set()): Array<Finding>` and `export const countWords = (text: string): number` (`tools/definitions/prose/index.ts:262`, `tools/definitions/prose/rules.ts:91`, `tools/definitions/prose/rules.ts:202`)
- **Parameters / properties:** `text` is Markdown. `disabled` names rule ids to skip.
- **Returns / effects:** `lint` returns findings with `rule`, `level`, `line`, `text`, and `why`. `countWords` counts an inline code span, a link, and a hyphenated compound as one word each (`tools/definitions/prose/rules.ts:83-91`).
- **Errors:** none. An unknown disabled name is ignored here, and only the tool refuses it.

## 6. Lifecycle

```mermaid Prose check lifecycle
sequenceDiagram
  participant P as Plugin effect
  participant U as tools.update
  participant C as config load
  participant H as ctx.tool.transform
  participant M as Model
  participant X as prose.execute
  P->>U: call update(ctx)
  U->>C: load(ctx.location.directory)
  C-->>U: tables.dictionary.path and .from
  U->>U: prose(directory, path)
  U->>H: add(prose tool)
  H-->>U: Registration
  M->>X: call tools.spectre.prose(input)
  X->>X: refuse an unknown disable name
  X->>X: resolve each target
  X->>X: lint each Markdown file
  X->>X: loadDictionary(path) when words are named
  X-->>M: output page
```

The tool registers once per plugin instance, in the third load step after agents and skills (`index.ts:34-37`). Registration is the only durable effect, and it ends with the plugin scope. The dictionary file is read on every call that asks about words, so an edit to the export lands on the next call. The configured path is not re-read, because the factory receives it at registration and holds it in a closure (`tools/definitions/prose/index.ts:264-274`). No finding is cached, and two calls with the same input return the same page.

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| A target does not exist | `errors` row with `no such file or directory`, the call succeeds | read the row and fix the path |
| `disable` names no known rule | the call rejects with `unknown rule: ...` and the known list | remove the name |
| The dictionary file is missing or is not JSON | `dictionary.problem` names the file, and every ruling is `unknown` | fix the path and call again |
| No dictionary is configured and `words` is asked | `rulings: []` with no `dictionary` block | nothing to fix, the question was not answerable |
| A file vanishes between the walk and the read | the call rejects, because `Bun.file(path).text()` throws inside the loop (`tools/definitions/prose/index.ts:134`) | call again. Read at source, not probed as a race. |
| `limit` or `offset` is negative | a wrong page, and `truncated` still reports `true` | pass a non-negative number. Probed in section 8. |

The structural half never throws on content. A bad sentence is a finding, and a bad file name is an error row.

## 8. Evidence

Probe run on 2026-12-08 in the repository root. The three scripted probes below ran from scratch files in the worker directory and used the test call context. Each imports the tool factory from `tools/definitions/prose` and the same context helper the tests use (`test/tool-context.ts`).

```sh
bun test test/tools/prose.test.ts test/tools/dictionary.test.ts
# 58 pass
# 1 fail
# 93 expect() calls
# Ran 59 tests across 2 files.
```

The one failure is the repo-wide count pinned in `test/tools/prose.test.ts:311-362`. It expected `passiveVoice: 275` and `longSentences: 0`. The final run reported `319` and `2`. A probe over the 207 Markdown files counted 318 passive lines at the moment it ran. Of those, 43 sit in `docs/features/` and 4 on this page. Both numbers move as sibling workers add pages, because the count covers the whole tree. The coupling is the gap in section 9.

```sh
bun run .probe/live-prose.ts
# DICTIONARY {"path":"/Users/yriveiro/Dump/asd-ste100-dictionary.json","issue":"Issue 9, 2025-01-15","entries":2198}
# RULINGS [{"word":"check","verdict":"approved","pos":"n","headword":"CHECK","approvedFor":["n"],"alternatives":[],"meaning":"The procedure you do to make sure that something operates correctly or has no defects","page":"2-1-C6","alsoNotApprovedFor":["v"]}, ...]
# SCAN {"hard":0,"advisory":4,"total":4,"scanned":1,"truncated":false,"errors":[]}
# NEG-LIMIT {"total":3,"findings":2,"truncated":true}
# NEG-OFFSET {"total":3,"findings":["marketing-adjective"],"truncated":true}
```

The first three lines probe the configured dictionary, the three verdicts, and a clean hard run over the grammar skill. The last two probe the negative paging gap: a negative `limit` drops the last finding, and a negative `offset` returns the final finding only.

```sh
bun run .probe/edges.ts
# MISSING-TARGET {"ok":true,"out":{"findings":[],"errors":[{"target":"./no-such-dir","reason":"no such file or directory"}],...}}
# UNKNOWN-RULE {"ok":false,"error":"unknown rule: nope. known: semicolon, phrasal-verb, nominalization, marketing-adjective, passive-voice, present-perfect, long-sentence"}
# BUNTEXT-MISSING THREW ENOENT: no such file or directory, open '/private/tmp/definitely-missing-prose.md'
```

That probes the two refusal shapes and the one unhandled read.

```sh
bun run .probe/bad-dict.ts
# {"findings":[],"errors":[],"empty":[],"hard":0,"advisory":0,"total":0,"scanned":0,"truncated":false,"rulings":[{"word":"check","verdict":"unknown",...}],"dictionary":{"path":"/Users/yriveiro/Dump/nope.json","issue":"","entries":0,"problem":"/Users/yriveiro/Dump/nope.json: no such file"}}
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/schema/src/tool.ts | sed -n '142,155p'
# export type Info<
#   Input extends ValueSchema<any> = ValueSchema<any>,
#   ...
#   readonly options?: Options<CMInput, CMOutput>
# }
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  ls-tree -r --name-only v2.4.5 packages/core/src/tool/plugin | grep -c prose
# 0
```

That probes the no-shadow claim against the host's built-in tool folder.

```sh
bun run docs.check -- docs/features/prose.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

Two claims rest on a source line alone. The first is the position of tools in the load order, which `index.ts:34-37` states and no test drives. The second is the race in `tools/definitions/prose/index.ts:134`, which is read at source and not induced.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| The configured dictionary path is read at registration and held in a closure, so a change to `spectre.json` needs a restart. `docs/ARCHITECTURE.md:69` says config is read on the call that needs a value. | `tools/index.ts:28-30` reads the config and passes the path, `tools/definitions/prose/index.ts:264-267` takes it as a constructor argument, and `tools/definitions/prose/index.ts:241` reads only the per-call override or that frozen value. | #181 |
| `limit` and `offset` accept a negative number, and `slice` then returns a wrong page while `truncated` reports `true`. A negative value cannot mean anything here. | Probe in section 8 (`NEG-LIMIT`, `NEG-OFFSET`), with `tools/definitions/prose/index.ts:238-239` and `tools/definitions/prose/index.ts:251`. | #196 |
| The `targets` description promises `.md` and `.mdx`, while the walk accepts `.markdown` too. | `tools/definitions/prose/index.ts:11` against `tools/definitions/prose/index.ts:84` and `tools/definitions/prose/index.ts:94`. | #203 |
| The repo-wide prose gate pins absolute counts for the whole tree, so an edit to an unrelated page fails this feature's test. | `test/tools/prose.test.ts:311-362`. The probe in section 8 read 275 pinned against 319 observed, over 207 files. | #204 |


| An unknown name in `disable` throws a bare `Error` through `Effect.promise`, so the host receives a `Die` and cannot classify it as a `Tool.Error` | `tools/definitions/prose/index.ts:209-210`, `:273-274`, and the probe in section 8 | #221 |

The other checks pass. The tool reaches the host only through `ctx.tool.transform`, and it declares no hook or subscription. The refusal is a typed `Error` from `execute`. The schemas hold no rejected constructor. The tool marks itself idempotent, which a read-only tool may do.

## 10. References

- **Entry points:** `tools/definitions/prose/index.ts:264`, `tools/index.ts:30`, `skills/definitions/grammar/index.ts:4`
- **Rules:** `tools/definitions/prose/rules.ts:12`, `tools/definitions/prose/rules.ts:26`, `tools/definitions/prose/rules.ts:81`, `tools/definitions/prose/rules.ts:202`
- **Dictionary:** `tools/definitions/prose/dictionary.ts:90`, `tools/definitions/prose/dictionary.ts:122`, `tools/definitions/prose/dictionary.ts:173`, `tools/definitions/prose/DICTIONARY.md:7`
- **Config:** `tools/definitions/routing/load.ts:189`, `spectre.json:75`
- **Consumers:** `tools/definitions/pr/lint.ts:1`, `tools/definitions/pr/lint.ts:145`, `scripts/check-docs.ts`
- **Tests:** `test/tools/prose.test.ts`, `test/tools/dictionary.test.ts`
- **Upstream:** `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/tool.ts:63`, `packages/schema/src/tool.ts:69`, `packages/schema/src/tool.ts:142`, `packages/plugin/src/effect/plugin.ts:30`, `packages/plugin/src/effect/index.ts:18`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md), [Tools system](./tools-system.md), [Configuration](./configuration.md)
