---
feature: skill-catalog
title: Skill catalog lookup
description: Find, rank, and preview the 85 Spectre skills through a BM25 Code Mode tool.
status: built
owner: tools/definitions/skills/index.ts, tools/definitions/skills/rank.ts, tools/index.ts, skills/catalog.ts
opencode: 2.4.5
verified: 2026-12-08
issues: 196, 227
---

# Skill catalog lookup

> Map a task in plain words to the exact skill id, then load that skill without carrying every description in the prompt.

**What you get**

- A ranked shortlist of skill ids for a task, stack, artifact, or symptom.
- A preview of one skill's headings, opening lines, and reference files before you load it.
- A browsable catalog split by tier, group, and category.

## At a glance

| | |
| --- | --- |
| Status | built |
| OpenCode surface | `ctx.tool.transform` for registration, `Tool.Options` for Code Mode and permission, `ctx.skill.transform` for the host-side skill loader |
| Entry points | `tools.spectre.skills` inside `execute`, then the host `skill({ id })` |
| Configuration | none: the thresholds and defaults are constants in the ranker |
| Tests | `test/tools/skills.test.ts`, `test/skills/catalog.test.ts`, `test/tools/catalog-routing.test.ts`, `test/skills/routing.test.ts` |

## 1. Problem

Spectre ships 85 skills, and a session prompt cannot carry every description. The push catalog costs 1,447 tokens against a 1,500-token cap, and it covers only 33 trigger lines. A user asks for a playbook by describing the task, not by naming an id. The model must map "walk through this pull request diff visually" to `pr-canvas` with text it never sees. The host `skill` tool resolves exact ids only, so a guess fails and costs a turn.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Tier | `push`, `hub`, or `pull`: the routing class in a definition's `catalog` field |
| Push | 33 skills whose trigger line enters the `spectre` system prompt: 32 leaves and `communication` |
| Hub | 3 router skills: `spectre-mode`, `playbook`, `ripwire` |
| Pull | 49 skills reached through this tool or an explicit id: 25 playbooks and 24 domain skills |
| Group | The push split: `leaf` or `communication` |
| Category | The pull split: `playbook`, `stack`, `visual`, `design`, `verification`, `writing` |
| Trigger | The one-line push phrase the catalog renders |
| Summary | The one-line hub or pull phrase |
| Zone | A weighted BM25 field: `id` at 3, `meta` at 2, `description` at 1 |
| bodyTokens | Estimated body size, `ceil(content.length / 4)` |

```mermaid Architecture
flowchart LR
  subgraph OpenCode
    prompt["system prompt"]
    execute["execute script"]
    skilltool["skill({ id })"]
  end
  subgraph Spectre
    catalog["renderCatalog"]
    defs["skills/definitions"]
    tool["tools.spectre.skills"]
    rank["rankSkills"]
    inspect["inspectSkill"]
  end
  catalog -->|"render 33 push triggers"| prompt
  defs -->|"load 85 bodies"| tool
  prompt -->|"query for a skill"| execute
  execute -->|"call tools.spectre.skills"| tool
  tool -->|"search ranks"| rank
  tool -->|"inspect previews"| inspect
  inspect -->|"return loadWith"| execute
  execute -->|"load exact id"| skilltool
  defs -->|"register 85 Skill.Info"| skilltool
```

`renderCatalog` writes the 33 push trigger lines into the `spectre` system prompt. `skills/definitions` holds the 85 definitions, and `load()` reads each `SKILL.md` body once per process. `tools.spectre.skills` ranks that set, lists a tier, or inspects one id. On a search, `rankSkills` scores the scoped set and returns at most `limit` rows. On an inspect, `inspectSkill` reads the definition's headings, the opening lines, and every sibling file in the definition folder. Every action returns ids the model can spend on the host `skill` tool, and inspect also returns a ready `loadWith` string. The ranker scores three zones: the id, the summary line with its tier and category words, and the description field. It never scores the body text. Registration is a separate path: the same definitions feed `ctx.skill.transform`, which is how the host loader knows these 85 ids.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.tool.transform` | adds the `skills` tool and the `spectre` namespace | `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/tool.ts:64` |
| `Tool.Info` | the value: `name`, `description`, `input`, `output`, `options`, `execute` | `@opencode/schema` `v2.4.5` `packages/schema/src/tool.ts:142` |
| `Tool.Options` | `namespace: "spectre"`, `codemode: { idempotent: true }`, `permission: "read"` | `@opencode/schema` `v2.4.5` `packages/schema/src/tool.ts:69` |
| Code Mode placement | a tool with `codemode` other than `false` enters Code Mode unless the policy keeps it direct | `@opencode/core` `v2.4.5` `packages/core/src/tool.ts:670` |
| `ctx.skill.transform` | registers the same 85 ids as `Skill.Info` | `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/skill.ts:15` |
| host `skill` tool | the exact-id loader that `loadWith` names | `@opencode/core` `v2.4.5` `packages/core/src/tool/plugin/skill.ts:10` |
| `Skill.prepare` | samples at most 10 sibling files when the host loads a skill | `@opencode/core` `v2.4.5` `packages/core/src/skill.ts:148` |

The tool loads third, after agents and skills, so the definitions array is already validated when `skillsTool()` builds (`tools/index.ts:42`). It ranks the definitions module directly rather than `ctx.skill.list()`, because `toSkillInfo` drops the `catalog` field before registration (`skills/definitions/definition.ts:78-85`). Tier metadata therefore never crosses the host boundary, and the host registry cannot answer a tier query. The tool reports the package's skill definitions, not the host's live registry. A host-side removal or replacement of an id does not appear in its rows. [#227](https://github.com/yriveiro/spectre/issues/227) tracks the upstream plugin-context gap that would let a tool read the live registry.

The registration adds one tool named `skills`, so it does not shadow the built-in `skill` tool. The `permission: "read"` action ties the tool to the read policy: a policy that denies `read` removes it from the snapshot (`packages/core/src/tool.ts:669`). In Code Mode the qualified name is `tools.spectre.skills`. The host offers the built-in `skill` tool only as a direct call, because that tool sets `codemode: false` (`packages/core/src/tool/plugin/skill.ts:41`).

The tool reaches a session through the tool catalog and the agent prompts. The `spectre` namespace description names `skills (skill catalog search, list, preview)` (`tools/index.ts:21`). The `spectre` prompt tells the model to query `tools.spectre.skills` inside `execute` for playbooks and pull-tier skills (`agents/definitions/spectre.ts:15-17`). The `spectre-lean` prompt carries the same instruction without the rendered catalog (`agents/definitions/spectre-lean.ts:12-14`).

## 4. Using it

### Find a skill for a task

```ts
return tools.spectre.skills({ query: "walk through pull request diff visually in a page" })
```

The call returns `status: "matched"`, `total: 64`, and `pr-canvas` first at `18.93`. Load it with a direct `skill({ id: "pr-canvas" })` after the script returns.

### Browse a family

```ts
return tools.spectre.skills({ tier: "pull", category: "stack" })
```

The call returns `status: "listed"`, `tier: "pull"`, `count: 5`, with `effect-best-practices`, `elysia-best-practices`, `opencode-platform`, `solidjs-best-practices`, and `typescript-best-practices` sorted by id. Omit `tier` and the default is `pull`. Supply `group` without `tier` and the default becomes `push` (`tools/definitions/skills/index.ts:209`).

### Preview one skill

```ts
return tools.spectre.skills({ id: "model-router", previewLines: 6 })
```

The call returns `status: "inspected"` with 14 headings, a preview capped at six lines, four reference paths, `bodyTokens: 3557`, and `loadWith: "skill({ id: \"model-router\" })"`.

### Name the id exactly

A query equal to a full id earns a flat 20 points on top of its BM25 score. `query "playbook-bug-fix"` scores `28.77` for that skill and about `6.4` for the next row.

## 5. Contract

### `tools.spectre.skills`

- **Kind:** tool, Code Mode, namespace `spectre`
- **Signature:**

```ts
export const SkillsInput = Schema.Union([InspectInput, SearchInput, ListInput])
export const SkillsOutput = Schema.Union([
  MatchedOutput,
  ListedOutput,
  InspectedOutput,
  NotFoundOutput,
])
```

- **Parameters / properties:** the `action` tag only steers the union decode. `execute` dispatches on the decoded fields: `id` first, then `query`, then list (`tools/definitions/skills/index.ts:244-246`).

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `action` | `"inspect" \| "search" \| "list"` | no | derived | Matches the struct that decodes |
| `id` | `string` | inspect | none | Exact skill id |
| `previewLines` | `number` | no | `24` | Opening lines to preview, clamped `0..80` |
| `query` | `string` | search | none | Task, stack, artifact, or symptom in plain words |
| `tier` | `"push" \| "hub" \| "pull"` | no | all 85 | Search scope |
| `group` | `"leaf" \| "communication"` | no | none | Push filter |
| `category` | `PullCategory` | no | none | Pull filter |
| `limit` | `number` | no | `5` | Ranked rows to return, clamped `1..25` |
| `tier` (list) | `"push" \| "hub" \| "pull" \| "all"` | no | `pull` | Listed tier |

- **Returns / effects:** four shapes, all JSON.

```ts
MatchedOutput   = { status: "matched"; query: string; total: number; items: MatchedRow[] }
ListedOutput    = { status: "listed"; tier: ListTier; count: number; items: ListedRow[] }
InspectedOutput = { status: "inspected"; id: string; tier: Tier; group?: PushGroup;
                    category?: PullCategory; autoinvoke: boolean; summary: string;
                    description: string; headings: string[]; preview: string;
                    references: string[]; bodyTokens: number; loadWith: string }
NotFoundOutput  = { status: "not-found"; id: string; suggestions: string[] }
```

`MatchedRow` carries `id`, the taxonomy fields, `score`, `summary`, `description`, and `bodyTokens`. `ListedRow` carries the same fields without `score` and `description`. `total` counts every scored skill, so it can exceed the rows in `items`. `InspectedOutput.references` lists every sibling file in the definition folder except `SKILL.md` and a bare `.ts` file, while the host samples at most 10 (`packages/core/src/skill.ts:178`). The tool writes nothing.

- **Errors:** an unknown id returns `status: "not-found"` with up to five suggestions from token overlap, substring, and Dice bigram similarity. A call with no matching term returns `matched` with `total: 0`. Contradictory filters return `listed` with `count: 0`. A malformed payload fails at the host decode step (`packages/core/src/tool/runtime.ts:70`). A `read` deny keeps the tool out of the snapshot (`packages/core/src/tool.ts:669`). A listed definition whose `SKILL.md` is unreadable raises a defect for every action, because `load()` reads all bodies up front (`skills/definitions/index.ts:229-231`).

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant E as execute
  participant T as tools.spectre.skills
  participant L as skills/definitions
  participant K as skill tool
  E->>T: skills({ query })
  T->>L: load()
  L-->>T: 85 loaded skills
  T->>T: rankSkills over the scoped set
  T-->>E: matched rows and scores
  E->>T: skills({ id })
  T->>L: load()
  T->>T: headings, preview, sibling files
  T-->>E: inspected row and loadWith
  E->>K: skill({ id })
  K-->>E: body and base directory
```

The tool registers once per project instance inside the scoped effect and disappears when that scope ends (`packages/plugin/src/effect/registration.ts:27`). `load()` caches the loaded array in a module-level variable and accepts `{ fresh: true }` to re-read (`skills/definitions/index.ts:216-233`). `corpusStatsOf` caches document frequencies in a `WeakMap` keyed by the array identity, so a fresh load rebuilds the corpus (`tools/definitions/skills/rank.ts:148-182`). The tool holds no durable state. `codemode: { idempotent: true }` lets the host rerun the call after a suspend, because a rank or a list has no side effect (`packages/core/src/codemode/tool.ts:1078`).

## 7. Failure modes

| Situation | What surfaces | Probe |
| --- | --- | --- |
| Unknown id | `status: "not-found"` and up to 5 ids in `suggestions` | `{ id: "ripwir" }` returns `["ripwire"]` |
| No scoring term | `matched`, `total: 0`, empty `items` | `tools/definitions/skills/rank.ts:247` |
| Contradictory filters | `listed`, `count: 0` | `test/tools/skills.test.ts:72-76` |
| `limit` above 25 | 25 rows, `total` unchanged | `limit: 100` gives 25 rows of 30 |
| `limit` at or below 0 | 1 row | `limit: -3` gives 1 row |
| `previewLines` outside `0..80` | silent clamp, empty preview at 0 | `previewLines: -5` returns `""` |
| Preview cut inside a fence | an unbalanced code fence in the preview | 6 of 85 previews at 24 lines |
| Both `id` and `query` | decodes to inspect, and `query` disappears | decode yields `{ id: "tdd" }` |
| Definition without a readable `SKILL.md` | `load()` dies before any action | `skills/definitions/index.ts:229-231` |
| Unreadable skill folder | `references: []` | `tools/definitions/skills/rank.ts:113-120` |

## 8. Evidence

All probes ran on 2026-12-08 in the repository root.

```sh
bun test test/skills/catalog.test.ts test/skills/ripwire-autoinvoke.test.ts test/tools/skills.test.ts
# 18 pass, 0 fail, 99 expect() calls, 3 files

bun test test/tools/catalog-routing.test.ts
# 37 pass, 0 fail, 126 expect() calls

bun run docs.check -- docs/features/skill-catalog.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

```sh
bun -e 'import { Effect } from "effect"; const { load } = await import("./skills/definitions/index.ts"); const { rankSkills } = await import("./tools/definitions/skills/rank.ts"); const all = await Effect.runPromise(load()); for (const q of ["profile a slow endpoint", "playbook-bug-fix", "investigation", "investigat", "inv"]) { const r = rankSkills(all, { query: q, limit: 5 }); console.log(q, "->", r.total, r.hits.map((h) => `${h.skill.id} ${h.score}`).join(", ")); }'
# profile a slow endpoint -> 6 playbook-perf-issue 6.46, playbook-trace-forensics 6.46, playbook-feature 4.3, model-router 3.69, principle-test-for-truth 2.99
# playbook-bug-fix -> 37 playbook-bug-fix 28.77, playbook-feature 6.43, playbook-investigation 6.4, tdd 6.38, playbook-hillclimb 6.2
# investigation -> 1 playbook-investigation 6.79
# investigat -> 2 playbook-investigation 2.38, playbook-visual-parity 1.38
# inv -> 0
```

```sh
bun -e 'import { Effect } from "effect"; const { skillsTool } = await import("./tools/definitions/skills/index.ts"); const { toolContext } = await import("./test/tool-context.ts"); const ctx = toolContext("ses_probe"); const run = async (i) => (await Effect.runPromise(skillsTool().execute(i, ctx))).output; const list = await run({}); console.log("list", list.tier, list.count, list.items[0].id, list.items[0].bodyTokens); const one = await run({ id: "model-router", previewLines: 6 }); console.log("inspect", one.headings.length, one.references.length, one.bodyTokens); const wide = await run({ query: "code", limit: 100 }); console.log("limit 100", wide.total, wide.items.length); const zero = await run({ query: "code", limit: -3 }); console.log("limit -3", zero.items.length); const none = await run({ id: "ripwir" }); console.log("miss", none.status, none.suggestions.join(","));'
# list pull 49 architect 1423
# inspect 14 4 3557
# limit 100 30 25
# limit -3 1
# miss not-found ripwire
```

```sh
bun -e 'import { Effect } from "effect"; const { load } = await import("./skills/definitions/index.ts"); const { previewBody } = await import("./tools/definitions/skills/rank.ts"); const all = await Effect.runPromise(load()); const cut = all.filter((s) => ((previewBody(s.content, 24).match(/```/g) ?? []).length % 2) === 1).map((s) => s.id); console.log(cut.join(","));'
# worktree-cleanup,automate-me,elysia-best-practices,playbook-autopilot-stack,model-router,ripwire
```

```sh
bun -e 'import { Effect } from "effect"; const { load } = await import("./skills/definitions/index.ts"); const { renderCatalog, catalogTokens } = await import("./skills/catalog.ts"); const all = await Effect.runPromise(load()); const count = (f) => all.filter(f).length; console.log(all.length, count((s) => s.catalog.tier === "push"), count((s) => s.catalog.tier === "hub"), count((s) => s.catalog.tier === "pull")); console.log(catalogTokens(renderCatalog(all)));'
# 85 33 3 49
# 1447
```

```sh
bun -e 'import { Schema } from "effect"; const { SkillsInput } = await import("./tools/definitions/skills/index.ts"); const d = (p) => Schema.decodeUnknownOption(SkillsInput)(p); const t = (p) => d(p)._tag; console.log(t({ query: "bug", limit: -5 }), t({ id: "tdd", previewLines: -5 }), t({ id: "tdd", query: "bug" }), JSON.stringify(d({ id: "tdd", query: "bug" }).value));'
# Some Some Some {"id":"tdd"}
```

The Mermaid fences render through `pele` 1.13.0: the flowchart returns a 1758x272 SVG and the sequence diagram a 1061x537 SVG.

## 9. Gaps and friction

Checks 2 to 4 and 6 to 7 of the gap lens pass. The feature registers through `ctx.tool.transform`, declares its permission action, sets `codemode.idempotent`, and its description matches the 85-skill set. Check 1 differs on the registry source, and check 5 fails on the bounds of two integer fields.

| Gap | Evidence | Issue |
| --- | --- | --- |
| `limit` and `previewLines` use plain `Schema.Int`, so a negative value decodes and the ranker clamps it with no diagnostic | `Schema.decodeUnknownOption(SkillsInput)({ query: "bug", limit: -5 })` returns `Some`, and `{ id: "tdd", previewLines: -5 }` returns an empty preview instead of a refusal (`tools/definitions/skills/index.ts:36-38`, `tools/definitions/skills/index.ts:59-61`) | #196 |
| A tool `execute` has no live skill registry at the pin, so the tool reports the package's definitions and cannot show a host-side removal or replacement of an id | `execute` takes no `Context` and calls `load()` only (`tools/definitions/skills/index.ts:241-247`), while the host loader resolves from `Skill.Service` (`packages/core/src/tool/plugin/skill.ts:47-48`). The tool description states this scope, and [#227](https://github.com/yriveiro/spectre/issues/227) tracks the upstream plugin-context gap | #227 |

## 10. References

- **Entry points:** `tools/definitions/skills/index.ts:235`, `tools/definitions/skills/index.ts:147`, `tools/definitions/skills/index.ts:82`, `tools/index.ts:48`
- **Internals:** `tools/definitions/skills/rank.ts:235`, `tools/definitions/skills/rank.ts:71`, `tools/definitions/skills/rank.ts:97`, `tools/definitions/skills/rank.ts:109`, `tools/definitions/skills/rank.ts:287`, `skills/catalog.ts:39`, `skills/definitions/index.ts:218`, `skills/definitions/definition.ts:78`, `agents/definitions/spectre.ts:26`
- **Tests:** `test/tools/skills.test.ts`, `test/skills/catalog.test.ts`, `test/tools/catalog-routing.test.ts`, `test/skills/routing.test.ts`
- **Upstream:** `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/tool.ts:64`, `packages/plugin/src/effect/skill.ts:15`, `@opencode/schema` `packages/schema/src/tool.ts:69`, `packages/schema/src/tool.ts:142`, `@opencode/core` `packages/core/src/tool.ts:669`, `packages/core/src/tool.ts:670`, `packages/core/src/tool/plugin/skill.ts:10`, `packages/core/src/skill.ts:148`
- **Related:** [skills-system](./skills-system.md), [tools-system](./tools-system.md), [ARCHITECTURE.md](../ARCHITECTURE.md)
