---
feature: solidjs
title: Solid version detection and reactivity audit
description: Detect the Solid line a project runs, then audit its source for version mixing and reactivity mistakes
status: built
owner: tools/definitions/solidjs/detect.ts, tools/definitions/solidjs/audit.ts, tools/definitions/solidjs/index.ts, tools/definitions/solidjs/execute.ts, skills/definitions/solidjs-best-practices/index.ts, skills/definitions/solidjs-best-practices/SKILL.md, skills/definitions/solidjs-best-practices/references/anti-patterns.md
opencode: 2.5.1
verified: 2026-12-08
issues: 196, 215, 216, 217
---

# Solid version detection and reactivity audit

> Decide which Solid line a project runs, then find the source that the wrong line or a React habit breaks. It is for an agent or a reviewer who must change SolidJS code without guessing the version.

**What you get**

- A verdict of `solid-1`, `solid-2`, `mixed`, or `unknown`, with the file and line behind it.
- The dependency, peer, JSX, and config pairs that cannot run together, such as Solid 2 with SolidStart.
- Audit findings keyed by a stable rule id, each with a severity, a line, and a concrete fix.

## At a glance

| | |
| --- | --- |
| Status | built. Read-only, with no config file and no durable state |
| OpenCode surface | `ctx.location.directory`, `ctx.tool.transform`, `ctx.skill.transform`, `ctx.tool.hook("execute.after")`, `ctx.session.hook("prompt")`, `ctx.session.hook("context")` |
| Entry points | `tools.spectre.solidjs`, the `solidjs-best-practices` skill, and that skill's preload block |
| Configuration | none. Detection bounds reads at 200 files, 256 KiB per file, 2 MiB total, and 8 MiB per lockfile, for the tool and the preload (tools/definitions/solidjs/execute.ts:8-13). The audit returns 200 findings by default (tools/definitions/solidjs/execute.ts:94-99) |
| Tests | test/tools/solidjs.test.ts, test/skills/solidjs-best-practices.test.ts |

## 1. Problem

Solid ships two lines that share a component model and disagree about almost every API around it. `createEffect` takes one function on 1.x and two on 2.0. Stores take path writes on 1.x and draft writes on 2.0, and `solid-js/web` becomes `@solidjs/web`. SolidStart adds a third axis, because stable `@solidjs/start` 2.x still runs the 1.x core. An agent trained on React and on older Solid code writes the wrong shape with confidence. The mistake then fails at the compiler or, worse, at hydration. The user is the person who asked for a feature in an existing Solid app and now reads a diff that cannot run there.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Solid line | the major API line the project targets: 1.x stable, or the 2.0 release candidate |
| Mode | the verdict: `solid-1`, `solid-2`, `mixed`, or `unknown` |
| Framework | `solidstart-1`, `solidstart-2`, or `none`. SolidStart 2 is a framework layer on Solid 1 |
| Evidence | one file, line, and reason that supports the verdict |
| Incompatible | a dependency, peer, JSX, or config pair that cannot run together |
| Finding | one audit hit: rule, severity, file, line, message, and fix |
| Rule | a stable id that the anti-pattern catalogue also names |

```mermaid Architecture
flowchart TD
  Start["detect runs, from the tool or the preload"] --> Stat{"target is a directory"}
  Stat -->|"no"| Refused["status refused, one problem string"]
  Stat -->|"yes"| Manifest["read manifest, lockfile, tsconfig, vite config"]
  Manifest --> Declared{"solid-js range or resolved version"}
  Declared -->|"found"| Major["major of the version"]
  Declared -->|"none"| Imports{"source imports, names, and JSX tags"}
  Imports -->|"1.x only"| One["line 1"]
  Imports -->|"2.0 only"| Two["line 2"]
  Imports -->|"both"| Mixed["mode mixed, compatible false"]
  Imports -->|"neither"| Unknown["mode unknown, compatible false"]
  Major -->|"1"| One
  Major -->|"2"| Two
  One --> Matrix{"start, router, meta, jsxImportSource"}
  Two --> Matrix
  Matrix -->|"coherent"| Compatible["compatible true"]
  Matrix -->|"conflict"| Incompatible["incompatible strings, compatible false"]
  Incompatible -->|"audit"| Findings["findings, one per rule and line"]
  Compatible -->|"audit"| Findings
```

`detect` starts from the target directory and refuses one that does not exist or is not a directory, before it reads a file. It reads the manifest, the lockfile, `tsconfig.json`, and the Vite config, and it scans source imports, imported names, and JSX tags. A declared or resolved `solid-js` version decides the line through the major number. When no version exists, the source evidence alone decides, and the report says so in `warnings`. A source tree with both 1.x and 2.0 evidence becomes `mixed`, and a tree with neither becomes `unknown`. Both states set `compatible: false`, because neither authorizes code. A declared line then meets the framework matrix, where SolidStart, router, meta, and `jsxImportSource` must agree with it. Each disagreement becomes one string in `incompatible`. `audit` runs the same detection first, then reads source and turns each rule hit into a finding. Findings deduplicate by rule, file, and line, so the same mistake on the same line reports once.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.directory` | the project directory the tool resolves `target` against | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/plugin.ts:30` and `packages/schema/src/location.ts:20` |
| `ctx.tool.transform` | one `solidjs` tool in the shared `spectre` namespace | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/tool.ts:64` |
| `Tool.Info` | name, description, input schema, output schema, options, and execute | `@opencode/plugin` `v2.5.1`: `packages/schema/src/tool.ts:147` |
| `Tool.Options` | `permission: "read"` and `codemode.idempotent: true` | `@opencode/plugin` `v2.5.1`: `packages/schema/src/tool.ts:74` |
| `ctx.skill.transform` | the `solidjs-best-practices` skill | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/skill.ts:15` |
| `Skill.Info` | id, name, description, autoinvoke, path, and content | `@opencode/plugin` `v2.5.1`: `packages/schema/src/skill.ts:27` |
| `ctx.session.hook("prompt")` | chooses the skill preloads that a prompt names | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/session.ts:211` |
| `ctx.session.hook("context")` | splices the framed preload block into the user message | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/session.ts:212` |
| `ctx.tool.hook("execute.after")` | appends the preload block when the model calls the skill tool | `@opencode/plugin` `v2.5.1`: `packages/plugin/src/effect/tool.ts:36` |

The tool registers inside `tools.update`, which runs third in the plugin effect (index.ts:34-37), after skills. It captures `ctx.location.directory` once, so `target` resolves against the project directory and not the process working directory (tools/index.ts:57). The host supplies no Solid detector and no file-read domain in `Plugin.Context`, so Spectre reads the tree with `Bun.file` and `Bun.Glob`. The tool declares `permission: "read"`, and the host permission policy checks that action name before it offers the tool (packages/core/src/tool.ts:636). The reader adds a value and never replaces a host registry entry.

The skill and the tool are separate surfaces. The skill sets `autoinvoke: false`, so the host never loads it on its own, and its body tells the model to call `tools.spectre.solidjs` (skills/definitions/solidjs-best-practices/SKILL.md:9). The preload is the only automatic path. `attachSkillPreload` registers three hooks inside the plugin scope: `ctx.tool.hook("execute.after")`, `ctx.session.hook("prompt")`, and `ctx.session.hook("context")` (skills/preload.ts:916). The prompt hook stores the result in message metadata, and the context hook rewrites the user message before the model call (skills/preload.ts:702).

## 4. Using it

### Ask which line a project runs

```ts
const report = await tools.spectre.solidjs({ action: "detect", target: "." });

report.mode; // "solid-1" | "solid-2" | "mixed" | "unknown"
report.solid.line; // "1" | "2" | "unknown"
report.framework; // "solidstart-1" | "solidstart-2" | "none"
report.incompatible; // string[]
```

`detect` is the default action, so `{ target: "." }` alone gives the same report. Read `mode`, `solid.line`, `framework`, and `incompatible`, and treat `compatible: false` as a stop before any edit.

### Find the source that the wrong line breaks

```ts
const audit = await tools.spectre.solidjs({ action: "audit", target: "." });

audit.errors; // errors in the filtered set
audit.warnings; // warnings in the filtered set
audit.files; // source files scanned
```

Read `errors` before `warnings`. Every finding carries `rule`, `severity`, `file`, `line`, `message`, and `fix`, so a report needs no second lookup.

### Narrow to one rule, then page

```ts
const page = await tools.spectre.solidjs({
  action: "audit",
  rule: "v1-api-in-v2",
  limit: 20,
  offset: 0,
});

page.findings; // the page
page.total; // the filtered set, before paging
page.truncated; // more findings follow
```

`rule` accepts one of the 18 ids in `AUDIT_RULES` (tools/definitions/solidjs/audit.ts:16-35), and each id matches an `Audit rule` line in the catalogue. An id outside that set fails the input schema. `total` counts the filtered set rather than the returned page.

### Let the preload answer first

When a prompt loads `solidjs-best-practices`, the skill system runs `detect` and appends a `<skill_preload skill="solidjs-best-practices" source="tools.spectre.solidjs({ action: &quot;detect&quot; })">` block to the user message. That block carries the detected mode, the framework, and the solid line. It also carries the optional packages, the config flags, any incompatible pairs, warnings, and up to ten evidence items. Read the block when its `cwd` matches the target, and call the tool when it does not.

## 5. Contract

### `tools.spectre.solidjs`

- **Kind:** tool, in the `spectre` namespace, Code Mode idempotent, permission `read`
- **Signature:** `solidjs(directory: AbsolutePath): Tool.Info<typeof Input, typeof Output>`

- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"detect" \| "audit"` | no | `"detect"` | run the detector or the audit |
| `target` | string | no | the project root | directory to read, relative to the project or absolute |
| `rule` | one of the 18 `AUDIT_RULES` ids | no | none | return only findings with this rule id, and refuse any other id |
| `limit` | number | no | 200 | maximum findings to return |
| `offset` | number | no | 0 | findings to skip before the page starts |

- **Returns / effects:** one object shaped as `Output`. `status` is `"ok"` with `action: "detect"` and a `report`, or `"ok"` with `action: "audit"`, a `report`, `findings`, `errors`, `warnings`, `files`, `total`, and `truncated`, or `"refused"` with `problems`. The tool writes no file and holds no state.

```ts
const Detect = Schema.Struct({
  action: Schema.optional(Schema.Literals(["detect"])).annotate({
    description: "Detect the Solid line. The default when `action` is omitted.",
  }),
  target: Schema.optional(Schema.String).annotate({
    description:
      "Project directory to read, relative to the current project or absolute. Defaults to the project root.",
  }),
});

const Rule = Schema.Literals(AUDIT_RULES);

const Audit = Schema.Struct({
  action: Schema.Literals(["audit"]).annotate({
    description: "Audit Solid source for version mixing and known mistakes.",
  }),
  target: Schema.optional(Schema.String).annotate({
    description:
      "Project directory to read, relative to the current project or absolute. Defaults to the project root.",
  }),
  rule: Schema.optional(Rule).annotate({
    description:
      "Return only findings with this rule id. The ids are the `Audit rule` lines in `references/anti-patterns.md`.",
  }),
  limit: Schema.optional(Schema.Number).annotate({
    description: "Maximum findings to return. Default 200.",
  }),
  offset: Schema.optional(Schema.Number).annotate({
    description: "Findings to skip before the returned page starts. Default 0.",
  }),
});

const Refused = Schema.Struct({
  status: Schema.Literals(["refused"]),
  action: Schema.Literals(["detect", "audit"]),
  problems: Schema.String,
});

export const Output = Schema.Union([DetectResult, AuditResult, Refused]);
```

`Report` carries `directory`, `mode`, `compatible`, `framework`, `solid` (`declared`, `resolved`, `line`, `prerelease`), optional `start`, `router`, and `meta` package lines, optional `jsxImportSource`, `config` (`appConfig`, `viteConfig`, `startPlugin`, `solidPlugin`), `evidence`, `warnings`, and `incompatible` (tools/definitions/solidjs/detect.ts:27-51). `directory` is relative to the caller's base, or absolute when the target sits outside it, and the base defaults to the target itself (tools/definitions/solidjs/detect.ts:637-641). A `Finding` carries `rule`, `severity` (`"error"` or `"warn"`), `file`, optional `line`, `message`, and `fix` (tools/definitions/solidjs/audit.ts:39-46). `AUDIT_RULES` holds the 18 rule ids, and the catalogue names every one (tools/definitions/solidjs/audit.ts:16-35, skills/definitions/solidjs-best-practices/references/anti-patterns.md:3). Severity depends on the rule and on the detected mode, so `v2-effect-arity` is an error on `solid-2` and a warning on `mixed` (tools/definitions/solidjs/audit.ts:408-411).

- **Errors:** a `target` that does not exist returns `status: "refused"` with `Cannot read <target>: <message>` (tools/definitions/solidjs/execute.ts:148-157). A `target` that is not a directory returns `status: "refused"` with `Not a directory: <target>` (tools/definitions/solidjs/execute.ts:148-157). A call that crosses a read bound returns `status: "refused"` with the bound message for either action, such as `Source files exceed preload bound (200)` (tools/definitions/solidjs/execute.ts:166-185). An unknown action or an unknown `rule` fails the input schema (tools/definitions/solidjs/execute.ts:19, tools/definitions/solidjs/execute.ts:90).

`detect` and `audit` are also exported for a direct caller: `detect(directory: string, options?: DetectOptions)` returns a `Report` (tools/definitions/solidjs/detect.ts:455), and `audit(directory: string, options?: DetectOptions)` returns an `Audit` (tools/definitions/solidjs/audit.ts:466). `DetectOptions` adds `base`, `signal`, `canRead`, `maxSourceFiles`, `maxFileBytes`, `maxTotalBytes`, and `maxLockBytes`, and throws `DetectAbortedError` or `DetectBoundedError` when one applies (tools/definitions/solidjs/detect.ts:53-61).

### `solidjs-best-practices`

- **Kind:** skill, `pull` tier with category `stack`, `autoinvoke: false`
- **Signature:** a `Definition` whose `path` is the skill's `SKILL.md` and whose `preload` is `solidjsPreload` (skills/definitions/solidjs-best-practices/index.ts:113-126)
- **Parameters / properties:**

| Property | Value | Meaning |
| --- | --- | --- |
| `source` | `tools.spectre.solidjs({ action: "detect" })` | provenance label on the framed block |
| `readResources` | `package.json`, `tsconfig.json`, `vite.config.ts` | resources the read policy checks before the preload runs |
| `timeoutMs` | 2000 | wall-clock limit, clamped to 100 to 5000 |
| `maxBytes` | 2048 | byte cap for the framed block |
| `maxLines` | 50 | line cap for the framed block |
| bounds | 200 files, 256 KiB per file, 2 MiB total, 8 MiB per lockfile | the shared `SOLIDJS_DETECT_BOUNDS` constant, passed into `detect` |

- **Returns / effects:** a `<skill_preload>` block on the user message, or an appended block on the skill tool result. The body lists `directory`, `mode`, `compatible`, `framework`, `solid`, the optional packages, `config`, `incompatible`, `warnings`, and at most ten evidence items (skills/definitions/solidjs-best-practices/index.ts:57-73).
- **Errors:** `DetectAbortedError` and `DetectBoundedError` become `kind: "skip"` with the error message, so the prompt proceeds without a block (skills/definitions/solidjs-best-practices/index.ts:102-107). A missing read permission skips the preload before it runs (skills/preload.ts:812).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant Model
  participant Skill as skill preload
  participant Tool as tools.spectre.solidjs
  participant Detect as detect
  participant Audit as audit
  Model->>Skill: load solidjs-best-practices
  Skill->>Detect: detect(directory, bounds)
  Detect-->>Skill: Report, or DetectBoundedError
  Skill-->>Model: framed skill_preload block, or skip
  Model->>Tool: action audit
  Tool->>Detect: detect(target, bounds and base)
  Detect-->>Tool: Report
  Tool->>Audit: audit(target, bounds)
  Audit->>Detect: detect(root, bounds)
  Detect-->>Audit: Report
  Audit-->>Tool: findings, files, counts
  Tool-->>Model: page, totals, truncated
```

A call reads the tree and returns, so `codemode.idempotent` is safe at a Code Mode suspend. The feature writes no file, opens no cache, and keeps no state between calls. Order matters. The preload runs before the first model turn. `audit` runs `detect` before it reads a source file, so every finding reflects one verdict. The preload runs again when the model calls the skill tool, and an existing preload block on the result suppresses a second one (skills/preload.ts:798). The tool passes `SOLIDJS_DETECT_BOUNDS` to both actions, and it turns `DetectBoundedError` into `status: "refused"` with the cap message (tools/definitions/solidjs/execute.ts:8-13, tools/definitions/solidjs/execute.ts:166-185). The preload turns the same error into `kind: "skip"` (skills/definitions/solidjs-best-practices/index.ts:102-107).

## 7. Failure modes

| Condition | Surface | Recovery |
| --- | --- | --- |
| `target` is missing | `status: "refused"`, `problems: "Cannot read <target>: ENOENT ..."` (tools/definitions/solidjs/execute.ts:148-157) | fix the path |
| `target` is a file | `status: "refused"`, `problems: "Not a directory: <target>"` (tools/definitions/solidjs/execute.ts:148-157) | pass a directory |
| no Solid evidence | `mode: "unknown"`, `compatible: false`, empty `evidence` (tools/definitions/solidjs/detect.ts:625-631) | ask which version the project uses |
| both lines in one tree | `mode: "mixed"`, one `version-mixing` finding (tools/definitions/solidjs/detect.ts:563-567) | pick one line and migrate the module |
| Solid 2 with SolidStart | `compatible: false`, an `incompatible` string that names the peer range (tools/definitions/solidjs/detect.ts:569-573) | keep Solid 1.9 or drop SolidStart |
| `rule` is a typo | the input schema refuses the call, so no audit runs (tools/definitions/solidjs/execute.ts:19, tools/definitions/solidjs/execute.ts:90) | read the ids from `AUDIT_RULES` |
| `offset` is past the end | `findings: []`, `total: 3`, `truncated: false` (tools/definitions/solidjs/execute.ts:192-194) | reset `offset` |
| the preload hits a read bound | no block, the prompt continues (skills/definitions/solidjs-best-practices/index.ts:102-107) | narrow `target`, or ask the skill for one subtree |
| the tree is large | `status: "refused"`, `problems: "Source files exceed preload bound (200)"` for both actions (tools/definitions/solidjs/execute.ts:166-185) | pass `target` at a smaller directory |

## 8. Evidence

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/solidjs-audit
bun -e 'const { detect } = await import("./tools/definitions/solidjs/detect.ts");
for (const f of ["v1","v2","start-v2","start-v2-on-solid-2","mixed","react","unknown"]) {
  const r = await detect(`test/fixtures/solidjs/${f}`);
  console.log(f, JSON.stringify({mode:r.mode, line:r.solid.line, framework:r.framework, compatible:r.compatible, incompat:r.incompatible.length}));
}'
# v1 {"mode":"solid-1","line":"1","framework":"none","compatible":true,"incompat":0}
# v2 {"mode":"solid-2","line":"2","framework":"none","compatible":true,"incompat":0}
# start-v2 {"mode":"solid-1","line":"1","framework":"solidstart-2","compatible":true,"incompat":0}
# start-v2-on-solid-2 {"mode":"solid-2","line":"2","framework":"solidstart-2","compatible":false,"incompat":1}
# mixed {"mode":"mixed","line":"1","framework":"none","compatible":false,"incompat":2}
# react {"mode":"unknown","line":"unknown","framework":"none","compatible":false,"incompat":0}
# unknown {"mode":"unknown","line":"unknown","framework":"none","compatible":false,"incompat":0}
```

```sh
bun -e 'const { audit } = await import("./tools/definitions/solidjs/audit.ts");
for (const f of ["v2-wrong","v2-review","mixed","react","v1-wrong"]) {
  const r = await audit(`test/fixtures/solidjs/${f}`);
  console.log(f, JSON.stringify({mode:r.report.mode, files:r.files, errors:r.errors, warnings:r.warnings, rules:[...new Set(r.findings.map(x=>x.rule))].sort()}));
}'
# v2-wrong {"mode":"solid-2","files":1,"errors":7,"warnings":3,"rules":["a11y-img-alt","type-any","v1-api-in-v2","v2-draft-return","v2-effect-arity","v2-store-path-setter","version-mixing","xss-inner-html"]}
# v2-review {"mode":"solid-2","files":1,"errors":3,"warnings":2,"rules":["effect-async","props-destructured","ssr-browser-global","ssr-nondeterministic","v2-effect-arity"]}
# mixed {"mode":"mixed","files":1,"errors":1,"warnings":0,"rules":["version-mixing"]}
# react {"mode":"unknown","files":1,"errors":4,"warnings":3,"rules":["react-hook","react-import","react-key","react-map","react-prop"]}
# v1-wrong {"mode":"solid-1","files":1,"errors":3,"warnings":0,"rules":["v2-api-in-v1","version-mixing"]}
```

```sh
bun -e 'const { AbsolutePath } = await import("@opencode/schema/schema");
const { Effect, Schema } = await import("effect");
const { solidjs, Input } = await import("./tools/definitions/solidjs/index.ts");
const tool = solidjs(AbsolutePath.make(process.cwd()));
const run = async (i) => (await Effect.runPromise(tool.execute(i, { sessionID: "ses_x" }))).output;
const decode = (payload) => Schema.decodeUnknownOption(Input)(payload)._tag;
console.log("default:", (await run({ target: "test/fixtures/solidjs/v1" })).action);
console.log("file:", JSON.stringify((await run({ action: "audit", target: "package.json" })).problems));
console.log("typo:", decode({ action: "audit", target: "test/fixtures/solidjs/v2-wrong", rule: "v1-api-in-v3" }));
const p = await run({ action: "audit", target: "test/fixtures/solidjs/v2-wrong", rule: "v1-api-in-v2", limit: 1 });
console.log("page:", JSON.stringify({n:p.findings.length, total:p.total, truncated:p.truncated}));
const q = await run({ action: "audit", target: "test/fixtures/solidjs/v2-wrong", rule: "v1-api-in-v2", offset: 100 });
console.log("past:", JSON.stringify({n:q.findings.length, total:q.total, truncated:q.truncated}));'
# default: detect
# file: "Not a directory: package.json"
# typo: None
# page: {"n":1,"total":3,"truncated":true}
# past: {"n":0,"total":3,"truncated":false}
```

```sh
bun -e 'const { detect, DetectBoundedError } = await import("./tools/definitions/solidjs/detect.ts");
try { await detect("test/fixtures/solidjs/v1", { maxSourceFiles: 0 }); }
catch (e) { console.log(e.name, "|", e.message); }
const c = new AbortController(); c.abort();
try { await detect("test/fixtures/solidjs/v1", { signal: c.signal }); }
catch (e) { console.log(e.name, "|", e.message); }'
# DetectBoundedError | Source files exceed preload bound (0)
# DetectAbortedError | SolidJS detection aborted
```

```sh
D=$(mktemp -d)
bun -e 'const dir = process.argv[1];
await Bun.write(`${dir}/package.json`, JSON.stringify({ dependencies: { "solid-js": "^1.9.0" } }));
for (let i = 0; i < 201; i += 1) await Bun.write(`${dir}/S${i}.tsx`, "export const Thing = () => <div />;\n");' "$D"
bun -e 'const { AbsolutePath } = await import("@opencode/schema/schema");
const { Effect } = await import("effect");
const { solidjs } = await import("./tools/definitions/solidjs/index.ts");
const tool = solidjs(AbsolutePath.make(process.cwd()));
const run = async (i) => (await Effect.runPromise(tool.execute(i, { sessionID: "ses_x" }))).output;
const detected = await run({ target: process.argv[1] });
const audited = await run({ action: "audit", target: process.argv[1] });
console.log("detect:", detected.status, "|", detected.problems);
console.log("audit:", audited.status, "|", audited.problems);' "$D"
# detect: refused | Source files exceed preload bound (200)
# audit: refused | Source files exceed preload bound (200)
rm -rf "$D"
```

```sh
cd "$(mktemp -d)"
bun -e 'const { AbsolutePath } = await import("@opencode/schema/schema");
const { Effect } = await import("effect");
const { solidjs } = await import("/Users/yriveiro/Development/github/spectre-worktrees/solidjs-audit/tools/definitions/solidjs/index.ts");
const tool = solidjs(AbsolutePath.make("/Users/yriveiro/Development/github/spectre-worktrees/solidjs-audit"));
const out = (await Effect.runPromise(tool.execute({ target: "test/fixtures/solidjs/v1" }, { sessionID: "ses_x" }))).output;
console.log(out.report.directory, "|", out.report.mode);'
# test/fixtures/solidjs/v1 | solid-1
```

```sh
bun -e 'const { AUDIT_RULES } = await import("./tools/definitions/solidjs/audit.ts"); console.log(AUDIT_RULES.length)'
# 18
bun test test/tools/solidjs.test.ts test/skills/solidjs-best-practices.test.ts
# 34 pass, 0 fail, 246 expect() calls, Ran 34 tests across 2 files
bun run docs.check
# docs check: 27 page(s) pass frontmatter, headings, gap tables, mermaid, links, references, length, and prose
```

The fixtures pin each verdict: `v1`, `v2`, `start-v1`, `start-v2`, `start-v2-on-solid-2`, `start-v2-wrong-config`, `mixed`, `react`, and `unknown`. The tests assert those verdicts and each rule family at test/tools/solidjs.test.ts:27-279. The tool tests pin the caller-relative directory, the read bound, and the closed rule set at test/tools/solidjs.test.ts:101-199. The skill tests assert the version gate, the nine-step workflow, the reference set, and that every audit rule appears in the catalogue at test/skills/solidjs-best-practices.test.ts:21-87.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| `limit` and `offset` use `Schema.Number`, so a fraction or a negative decodes and then silently truncates or clamps, where `Schema.Int` would refuse it | tools/definitions/solidjs/execute.ts:94-99 and tools/definitions/solidjs/execute.ts:202-204. A `limit: 1.5` returned one finding, and an `offset: -5` returned the page from zero | #196 |

The seven gap-lens checks keep their previous verdicts except on the closed gaps. Check 1 names `ctx.location.directory`, `ctx.tool.transform`, `ctx.skill.transform`, and the session and tool hooks. It no longer measures a `process.cwd()` deviation, because `report.directory` follows the caller's base (tools/definitions/solidjs/detect.ts:637-641). Check 4 passes because `permission: "read"` is the host action name. The refusal for a bad `target` is a validation result inside `execute`, not a security boundary. Check 5 fails once, on `limit` and `offset`. Check 6 passes because a read-only tool may set `codemode.idempotent`, and it writes nothing. Check 7 passes for the OpenCode claims at `v2.5.1`.

## 10. References

- **Entry points:** tools/definitions/solidjs/index.ts:25, tools/definitions/solidjs/detect.ts:455, tools/definitions/solidjs/audit.ts:466, skills/definitions/solidjs-best-practices/index.ts:113
- **Internals:** tools/definitions/solidjs/detect.ts:238, tools/definitions/solidjs/detect.ts:258, tools/definitions/solidjs/detect.ts:319, tools/definitions/solidjs/audit.ts:190, tools/definitions/solidjs/audit.ts:454, skills/preload.ts:702, skills/preload.ts:904
- **Registration:** tools/index.ts:57, skills/index.ts:16, skills/index.ts:26
- **Catalogue:** skills/definitions/solidjs-best-practices/SKILL.md:5, skills/definitions/solidjs-best-practices/references/anti-patterns.md:3, skills/definitions/solidjs-best-practices/references/version-gate.md
- **Tests:** test/tools/solidjs.test.ts, test/skills/solidjs-best-practices.test.ts
- **Upstream:** `@opencode/plugin` `v2.5.1` `packages/plugin/src/effect/plugin.ts:30`, `packages/schema/src/location.ts:20`, `packages/plugin/src/effect/tool.ts:64`, `packages/schema/src/tool.ts:147`, `packages/schema/src/tool.ts:74`, `packages/plugin/src/effect/skill.ts:15`, `packages/schema/src/skill.ts:27`, `packages/plugin/src/effect/session.ts:211`, `packages/plugin/src/effect/session.ts:212`, `packages/core/src/tool.ts:636`
- **Related:** [Architecture](../ARCHITECTURE.md), [Documentation contract](../TEMPLATE.md), [Skill catalog](./skill-catalog.md), [Skills system](./skills-system.md), [Tool registration and Code Mode](./tools-system.md)
