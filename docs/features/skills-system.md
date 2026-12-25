---
feature: skills-system
title: Skill registration, tiers, and preload
description: Register all 97 Spectre skills with OpenCode, push a bounded trigger catalog, and attach workspace preloads.
status: built
owner: skills/index.ts, skills/catalog.ts, skills/preload.ts, skills/triggers.ts, skills/statistics.ts, skills/definitions/definition.ts, skills/definitions/index.ts, skills/definitions/spectre-mode/SKILL.md, agents/definitions/spectre.ts, rpc.ts
opencode: 2.6.7
verified: 2026-12-19
issues: none
---

# Skill registration, tiers, and preload

> Spectre registers its 97 skills with the host, pushes 34 trigger lines into the `spectre` agent prompt, and runs a bounded workspace probe for the two stack skills that need one. This page is for the maintainer who adds a definition, or who debugs why a skill never reached the model.

**What you get**

- Every Spectre skill resolves through `skill({ id })` under the id in its definition.
- The `spectre` agent reads a 1,500-token catalog of 34 trigger lines instead of 97 descriptions.
- `effect-best-practices` and `solidjs-best-practices` arrive with a short, bounded summary of the workspace.
- A `spectre` session that edits, tests, or writes docs without loading the matching `principle-*` leaf gets a `spectre.principles` instruction entry naming the unloaded leaves.

## At a glance

| | |
| --- | --- |
| Status | built: 97 definitions registered, 34 pushed, 3 hubs, 60 pull, 2 with preload |
| OpenCode surface | `ctx.skill.transform`, `ctx.agent.transform`, `ctx.session.hook("context")`, `ctx.session.hook("prompt")`, `ctx.session.hook("compaction")`, `ctx.tool.hook("execute.after")`, `ctx.session.instructions.entry`, `ctx.event.subscribe`, `ctx.storage`, `ctx.rpc.register` |
| Entry points | `skill({ id })`, `tools.spectre.skills` for discovery, the `spectre` agent prompt |
| Configuration | `CATALOG_TOKEN_CAP = 1_500`, catalog lines at most 120 chars, preload bounds, `SPECTRE_SKILL_PRELOAD`, `SPECTRE_RIPWIRE` |
| Tests | `test/skills/catalog.test.ts`, `test/skills/preload.test.ts`, `test/skills/statistics.test.ts`, `test/skills/triggers.test.ts`, `test/skills/ripwire-autoinvoke.test.ts`, `test/skills/playbook-hygiene.test.ts`, `test/skills/routing.test.ts`, `test/tools/skills.test.ts` |

## 1. Problem
A session calls a skill only after it knows the id. OpenCode builds an `<available_skills>` guidance block from every registered skill, and it skips each one whose `autoinvoke` is `false`. Spectre declares 96 of its 97 skills that way, so the host guidance alone would hide almost the whole set. The model then faces a prompt with no map of the principles, playbooks, and stack guides that exist. A skill body also runs with no view of the workspace it landed in, so advice about a library version starts with a guess.

## 2. Mental model
| Term | Meaning |
| --- | --- |
| Push | A tier whose line goes into the `spectre` system prompt. Fields: `group` and `trigger`. |
| Push leaf | A single test or check with a moment that fires it. 33 skills, 29 of them `principle-*`. |
| Push communication | The one message-shaping skill. 1 skill, sorted first in the catalog. |
| Hub | A top-level entry point with a `summary` and no trigger. `spectre-mode`, `playbook`, `ripwire`. |
| Pull | A skill found through `tools.spectre.skills` routing or lookup, or an exact id. Fields: `category` and `summary`. |
| Preload | An optional read-only probe that runs when the skill loads, and returns a bounded text block. |

```mermaid Architecture
flowchart LR
  subgraph OpenCode
    SK["ctx.skill.transform"]
    AG["ctx.agent.transform"]
    CX["ctx.session.hook(context)"]
    PR["ctx.session.hook(prompt)"]
    TA["ctx.tool.hook(execute.after)"]
    ST["skill tool"]
  end
  subgraph Spectre
    DF["definitions (97)"]
    LD["load()"]
    TP["toSkillInfo()"]
    RC["renderCatalog()"]
    PL["attachSkillPreload()"]
    TG["attachSkillTriggerGuard()"]
    SM["spectre-mode body"]
  end
  DF --> LD
  LD --> TP
  TP -->|"add(Skill.Info)"| SK
  DF -->|"triggers and summaries"| RC
  RC -->|"system prompt"| AG
  LD -->|"skills with preload"| PL
  PL -->|"register"| TA
  PL -->|"register"| PR
  PL -->|"register"| CX
  DF -->|"principle triggers"| TG
  TG -->|"register(prompt)"| PR
  TG -->|"register(execute.after)"| TA
  TG -->|"put or remove entry"| IE["ctx.session.instructions.entry"]
  ST -->|"load(id)"| SM
  SM -->|"body"| ST
```

`definitions` is one array in `skills/definitions/index.ts`, and every entry carries a `catalog` union member. `load()` reads each `SKILL.md` body once and caches the result. `toSkillInfo` projects a definition to the host `Skill.Info` shape and drops `catalog` and `preload` on the way. `ctx.skill.transform` receives those 97 values, so the host registry owns the bodies. `renderCatalog` reads the same array and writes the trigger lines and group counts into the `spectre` system prompt. `attachSkillPreload` registers hooks only for definitions that declare a preload. `attachSkillTriggerGuard` reads the same definitions' `principle-*` leaf triggers and turns edit, test, and doc signals into a `spectre.principles` instruction entry until the leaf loads or the next prompt resets it. The `spectre` prompt then tells the agent to read `spectre-mode` before work, and `skill({ id })` returns that body. The preload hooks sit apart from the catalog: they read the workspace and append a labelled block, and never change which skills exist.

## 3. How it integrates with OpenCode
| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.skill.transform` | 97 `Skill.Info` values, one per definition | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/skill.ts:6-16` |
| `ctx.agent.transform` | the `spectre` system prompt, with `renderCatalog(definitions)` inside it | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/agent.ts:6-16` |
| `ctx.session.hook("context")` | rewrites `event.tools.skill.description` and its `id` description per agent | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/session.ts:41-44` |
| `ctx.tool.hook("execute.after")` | appends the preload block to a completed `skill` call, and puts or clears the `spectre.principles` entry for a fired principle trigger | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/tool.ts:36-55` |
| `ctx.session.hook("prompt")` | records preload entries in `event.metadata` for skills a prompt names, and clears the principle trigger entry on a new prompt | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/session.ts:15-21` |
| `ctx.session.hook("context")`, `ctx.session.hook("compaction")` | splices the stored blocks after each `<skill_content>` part | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/session.ts:223-227` |
| `ctx.session.instructions.entry` | writes `spectre.principles` while a triggered `principle-*` leaf is unloaded, and removes it when the leaf loads or the next prompt resets | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/session.ts:261` |
| `ctx.event.subscribe`, `ctx.storage`, `ctx.rpc.register` | records skill loads per root session and serves the skill statistics ledger | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/storage.ts:3-8`, `packages/plugin/src/effect/rpc.ts:13-28` |

The host type for a registered skill is `Skill.Info` (`packages/schema/src/skill.ts:26-36`). Its fields are `id`, `name`, optional `description`, optional `autoinvoke`, `path`, and `content`. Spectre calls `editor.add` once for each definition (`packages/plugin/src/effect/skill.ts:6-16`).

Registration order is fixed by the entrypoint: agents, then skills, then tools, then commands (`index.ts:34-37`). The catalog text does not depend on that order, because `spectre.ts` evaluates `renderCatalog(definitions)` when the module loads.

A second `editor.add` with an existing id replaces the earlier entry, because the skill editor writes `entries.set` (`packages/core/src/skill.ts:250-253`). A second copy of the plugin under the same id is not fatal. The supervisor keeps the first copy in boot order, and it records the later one as failed with `Duplicate plugin ID` (`packages/core/src/plugin/supervisor.ts:99-113`).

Spectre does not rely on host guidance for its own skills. The host builder drops every skill whose `autoinvoke` is `false` before it renders `<available_skills>` (`packages/core/src/skill/instructions.ts:64`). Meanwhile `skill.resolve` still returns that skill by id (`packages/core/src/skill.ts:321-329`). That is why the push catalog exists. Only `ripwire` keeps `autoinvoke: true`, and only while a binary resolves.

## 4. Using it
### Load a skill the catalog names

The `spectre` agent reads its prompt and calls the native tool with the exact id.

```text
skill({ id: "principle-verification" })
```

The host returns a `<skill_content>` block for that id. The same call works for any of the 97 ids, including the 96 with `autoinvoke: false`.

### Find a skill the catalog does not name

Playbooks and pull skills appear as group counts, not trigger lines. Route the task with the catalog tool first, then load the id it returns.

```text
tools.spectre.skills({ action: "route", task: "slow endpoint" })
skill({ id: "playbook-perf-issue" })
```

### Recognize a missed principle trigger

A `spectre` session that mutates three or more files, edits a test or doc, or runs a verification command gets a `spectre.principles` entry. The entry names each fired `principle-*` leaf that is not loaded and its signal, such as `principle-hygiene` or `principle-verification`. Load the named leaf with `skill({ id })` to clear that id. The next user prompt removes the entry.

### Admit a skill from a command

A command can name skills in its prompt. `/brain` admits `canvas`, and the preload prompt hook then sees that id (`commands/definitions/brain/index.ts:30`).

```text
/brain
```

### Turn preload off

Set `SPECTRE_SKILL_PRELOAD` to `0` or `false` for a session where the workspace probe is noise. The skill still loads, and only the appended block goes away (`skills/preload.ts:90-93`).

```sh
SPECTRE_SKILL_PRELOAD=0 opencode
```

## 5. Contract
### `skills.update`

- **Kind:** plugin registration effect, called from `index.ts`
- **Signature:** `export const update = (ctx: Pick<Plugin.Context, "skill"> & Plugin.Context) =>`
- **Parameters / properties:** `ctx`, the plugin context, of which `skill`, `session`, `tool`, and `permission` are read.
- **Returns / effects:** adds 97 skills through `ctx.skill.transform`, attaches the tool contract, attaches the Effect version watch, attaches the preload hooks, attaches the principle trigger guard, attaches the skill statistics ledger, and logs `Registered skills` with the id list (`skills/index.ts:14-35`).
- **Errors:** dies when a `SKILL.md` folder is missing from the definitions array, with `Add these to skills/definitions/index.ts: <folders>` (`skills/definitions/index.ts:252`). Dies when a registered body cannot be read, with `Cannot read the body of <id>` (`skills/definitions/index.ts:235-240`).

### `Definition` and `SkillCatalog`

- **Kind:** type contract in `skills/definitions/definition.ts`
- **Signature:**

```ts
export type SkillCatalog =
  | { readonly tier: "push"; readonly group: PushGroup; readonly trigger: string }
  | { readonly tier: "hub"; readonly summary: string }
  | { readonly tier: "pull"; readonly category: PullCategory; readonly summary: string };

export type Definition = Omit<Skill.Info, "content" | "description"> & {
  readonly description: string;
  readonly catalog: SkillCatalog;
  readonly preload?: SkillPreload;
};
```

- **Parameters / properties:** table below.

| Property | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | `Skill.ID` | yes | none | The id `skill({ id })` accepts |
| `name` | `Skill.Name` | yes | none | The name the host prints in `<skill_content>` |
| `description` | `string` | yes | none | The routing description, also the host guidance text |
| `autoinvoke` | `boolean` | no | host treats absent as allowed | `false` removes the skill from `<available_skills>` |
| `path` | `AbsolutePath` | yes | `anchor(import.meta.dir)` | The `SKILL.md` file the body is read from |
| `catalog.tier` | `"push" \| "hub" \| "pull"` | yes | none | The tier, and which extra fields apply |
| `catalog.group` | `"leaf" \| "communication"` | push only | none | The push subgroup |
| `catalog.trigger` | `string` | push only | none | The one-line prompt entry, at most 120 chars |
| `catalog.category` | `PullCategory` | pull only | none | `playbook`, `stack`, `visual`, `design`, `verification`, `writing` |
| `catalog.summary` | `string` | hub and pull | none | The lookup summary, at most 120 chars |
| `preload` | `SkillPreload` | no | absent | The probe that runs when the skill loads |

- **Returns / effects:** none. The union makes a hub without a summary, or a push skill without a trigger, a compile error.
- **Errors:** none at runtime, because the type carries the rule.

### `renderCatalog`

- **Kind:** pure function in `skills/catalog.ts`
- **Signature:** `export const renderCatalog = (skills: ReadonlyArray<Definition>): string`
- **Parameters / properties:** `skills`, the definitions to render. The function filters by tier and group and sorts each group by id.
- **Returns / effects:** the prompt block. It holds a header, 34 discipline lines, three SDLC gate lines, and a playbook and pull guide. No side effect.
- **Errors:** none.
- **Budget:** `CATALOG_TOKEN_CAP = 1_500` (`skills/catalog.ts:5`), measured as `Math.ceil(text.length / 4)` (`skills/catalog.ts:29`). The section 8 probe prints the current token and character count from the rendered catalog.

### `attachSkillToolContract`

- **Kind:** hook registration in `skills/catalog.ts`
- **Signature:** `export const attachSkillToolContract = (ctx: Plugin.Context) =>` over `ctx.session.hook("context", ...)`
- **Parameters / properties:** `ctx`. The callback reads `event.agent` and mutates `event.tools.skill`.
- **Returns / effects:** rewrites the description and the `id` property description for six agents, and leaves every other agent alone.

| Agent | Tool description | Id description |
| --- | --- | --- |
| `spectre` | `SKILL_TOOL_DESCRIPTION` | `SKILL_ID_DESCRIPTION` |
| `spectre-lean`, `wraith`, `nocturna`, `operator`, `sicko` | `SUBAGENT_SKILL_TOOL_DESCRIPTION` | `SUBAGENT_SKILL_ID_DESCRIPTION` |
| anything else | unchanged | unchanged |

- **Errors:** none. The callback returns `Effect.void`.

### `attachSkillPreload`

- **Kind:** hook registration in `skills/preload.ts`
- **Signature:** `export const attachSkillPreload = (ctx: Plugin.Context, skills: ReadonlyArray<LoadedSkill>): Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `ctx`, and the loaded skills. Only a skill with a `preload` field enters the map.
- **Returns / effects:** when at least one skill declares a preload, registers `execute.after`, `prompt`, `context`, and `compaction` hooks. When none does, registers nothing (`skills/preload.ts:904`).
- **Errors:** none reach the caller. Every hook runs inside `guardHook`, which logs a warning and returns.

The preload field itself:

```ts
export interface SkillPreload {
  readonly source: string;
  readonly readResources?: ReadonlyArray<string>;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly maxLines?: number;
  readonly run: (context: PreloadContext) => Effect.Effect<PreloadOutcome, unknown>;
}
```

| Property | Type | Required | Default | Bound |
| --- | --- | --- | --- | --- |
| `source` | `string` | yes | none | Printed in the `<skill_preload>` header |
| `readResources` | `string[]` | no | `["package.json"]` | Checked against read permission before the run |
| `timeoutMs` | `number` | no | `2_500` | Clamped to 100 to 5,000 (`skills/preload.ts:524`) |
| `maxBytes` | `number` | no | `4_096` | Clamped to 256 to 4,096 in the frame (`skills/preload.ts:197`) |
| `maxLines` | `number` | no | `80` | Clamped to 10 to 80 in the frame (`skills/preload.ts:197`) |
| `run` | `(context) => Effect` | yes | none | Receives `directory`, `sessionID`, `signal`, `canRead` |

A run returns `{ kind: "ok", body }` or `{ kind: "skip", reason }`. The outcome becomes `attached` or `omitted`, with status `ok`, `skip`, `timeout`, or `error` (`skills/preload.ts:57-69`). The prompt path admits at most 4 skills and 8,192 bytes per request (`skills/preload.ts:23-24`). The tool path leaves the result alone when the block would push the host result past 50 KiB or 2,000 lines (`skills/preload.ts:583`).

### `attachSkillTriggerGuard`

- **Kind:** hook registration in `skills/triggers.ts` — **Signature:** `export const attachSkillTriggerGuard = (ctx: Plugin.Context, skills: ReadonlyArray<LoadedSkill>): Effect.Effect<void, never, Scope.Scope>`
- **Parameters / properties:** `ctx` and the loaded skills. Only `principle-*` push leaves enter the tracked set (`skills/triggers.ts:235-244`). Session state is capped at 256 entries (`skills/triggers.ts:10`).
- **Returns / effects:** when at least one principle leaf exists, registers `tool.execute.after` and `session.prompt` hooks. The after hook puts the `spectre.principles` entry naming each fired unloaded leaf, and removes or updates it as leaves load (`skills/triggers.ts:171-228`, `skills/triggers.ts:230-258`).
- **Errors:** none; entry writes and removals use `Effect.ignore`. Identity gate: only `event.agent === "spectre"` acts (`skills/triggers.ts:158`).

### `attachSkillStatistics`

- **Kind:** hook, event, and RPC registration in `skills/statistics.ts` — **Signature:** `export const attachSkillStatistics = (ctx: Plugin.Context): Effect.Effect<void, never, Scope.Scope>` — **Parameters / properties:** `ctx`. The function reads `storage`, `tool.hook("execute.after")`, `session.hook("prompt")`, `event.subscribe("session.skill.activated")`, and `rpc.register(SpectreRpc)`.
- **Returns / effects:** it records completed skill calls, prompt attachments, and host activations as `tool`, `prompt`, and `direct` loads (`skills/statistics.ts:307-398`). Each root session owns one storage key with `primary` and `subagent` session entries. A process-wide semaphore serializes the read-modify-write cycle. The `skillStatistics` RPC method aggregates rows for the TUI, and `skillStatisticsChanged` announces each write (`rpc.ts:28-41`).
- **Errors:** none reach the caller. Every hook and event handler logs its cause and returns. The RPC handler returns an empty ledger when storage reads fail.

### `SPECTRE_SKILL_PRELOAD`

- **Kind:** environment switch
- **Signature:** `isPreloadDisabled(env: Record<string, string | undefined> = Bun.env): boolean`
- **Parameters / properties:** the value `0` or `false`, in any case, disables every preload hook. Any other value, or no value, leaves them on.
- **Returns / effects:** a disabled preload never runs and never appends.
- **Errors:** none.

### `SPECTRE_RIPWIRE`

- **Kind:** environment switch for one skill
- **Signature:** `const hasRipwire = () => Boolean(Bun.env.SPECTRE_RIPWIRE?.trim()) || Bun.which("ripwire", ...) !== null`
- **Parameters / properties:** a non-empty value keeps `ripwire` at `autoinvoke: true`. With no value, Spectre probes `PATH`.
- **Returns / effects:** when neither resolves, Spectre adds `ripwire` with `autoinvoke: false` (`skills/index.ts:10-22`).
- **Errors:** none. The switch never removes the skill.

### Adding a definition

1. Create `skills/definitions/<id>/SKILL.md` and `skills/definitions/<id>/index.ts`.
2. Import and add the definition in `skills/definitions/index.ts`.
3. Give it a `catalog` member, and a `trigger` or `summary` within 120 characters.
4. Run `bun test test/skills/catalog.test.ts`. It fails when a folder is unregistered, the partition drifts, or the catalog passes 1,500 tokens.

The authoring rules live in the `playbook-authoring-a-skill` skill (`skills/definitions/playbook-authoring-a-skill/SKILL.md`).

## 6. Lifecycle
```mermaid Lifecycle
sequenceDiagram
  participant H as OpenCode host
  participant E as entrypoint effect
  participant S as skills.update
  participant R as skill registry
  participant T as skill tool
  H->>E: effect(ctx)
  E->>H: ctx.agent.transform(spectre system)
  E->>S: skills.update(ctx)
  S->>S: load() reads 97 bodies
  S->>R: ctx.skill.transform(add x97)
  S->>H: session hooks (prompt, context, compaction)
  S->>H: tool hook (execute.after)
  T->>R: resolve(id)
  R-->>T: Skill.Info with body
  T-->>H: skill_content block
  H->>S: execute.after
  S-->>H: result with skill_preload block
```

The load is idempotent. `load()` caches its result and returns the cache unless a caller passes `{ fresh: true }` (`skills/definitions/index.ts:244-245`). Registration lives for the plugin scope, so the hooks disappear when the project instance ends. Preload state lives in message metadata, not in a process map. The `prompt` hook stores entries under `spectreSkillPreload`. The `context` and `compaction` hooks replay them (`skills/preload.ts:897`, `skills/preload.ts:702`). The replay skips an entry whose block already follows the skill part, so two context passes do not duplicate text (`skills/preload.ts:651`).

The Effect version watch is a separate registration inside `skills.update`. It subscribes to file changes. It attaches an instruction entry when a workspace pins a different `effect` version than the one `effect-best-practices` records (`skills/index.ts:27`, `skills/definitions/effect-best-practices/watch.ts:22`).
The skill trigger guard is another registration inside `skills.update` (`skills/index.ts:29`). It tracks loaded `principle-*` leaves per session. It writes or clears a `spectre.principles` instruction entry when an edit, test, or doc signal fires an unloaded leaf (`skills/triggers.ts:151-228`). The entry names each unloaded leaf until the leaf loads or the next prompt reset removes it.

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| A `SKILL.md` folder is missing from the definitions array | plugin boot dies with `Add these to skills/definitions/index.ts: <folders>` (`skills/definitions/index.ts:252`) | register the folder |
| A registered `SKILL.md` cannot be read | plugin boot dies with `Cannot read the body of <id>` (`skills/definitions/index.ts:235-240`) | fix the path or the file |
| No `ripwire` binary and no `SPECTRE_RIPWIRE` | `ripwire` registers with `autoinvoke: false`, and the host guidance omits it (`skills/index.ts:22`) | install the binary or set the variable |
| A fired principle trigger is not loaded | the `spectre.principles` entry names the unloaded leaf (`skills/triggers.ts:85-103`) | load the named leaf with `skill({ id })` or wait for the next prompt reset |
| A preload exceeds `timeoutMs` | the hook logs `Skill preload timed out` and the block is omitted with status `timeout` (`skills/preload.ts:532`) | raise `timeoutMs` within the 5,000 ms cap |
| A preload throws or dies | the hook logs `Skill preload failed` and returns status `error` (`skills/preload.ts:453`) | fix the probe, or return `skip` |
| Read permission denies a `readResources` entry | the preload never runs (`skills/preload.ts:365`) | widen the agent rule, not the skill |
| A prompt names more than 4 preloaded skills | the extra entries are dropped from the request (`skills/preload.ts:743`) | split the prompt |
| The tool result has no headroom for the block | the result passes through untouched (`skills/preload.ts:583`) | none needed |
| `skill({ id })` names an unknown id | the host returns `Unable to load skill <id>` (`packages/core/src/tool/plugin/skill.ts:28-29`) | call `tools.spectre.skills` to route to or inspect the real id |

## 8. Evidence

```sh
sed -n '108,205p' skills/definitions/index.ts | grep -c '^  [a-zA-Z]'
# 97
```

```sh
bun -e '
import { definitions } from "./skills/definitions/index.ts";
import { renderCatalog, catalogTokens, CATALOG_TOKEN_CAP } from "./skills/catalog.ts";
const has = (tier, key, value) => definitions.filter((d) => d.catalog.tier === tier && d.catalog[key] === value).length;
const r = renderCatalog(definitions);
const line = (d) => (d.catalog.tier === "push" ? d.catalog.trigger : d.catalog.summary);
console.log("count", definitions.length);
console.log("push", has("push", "group", "leaf"), has("push", "group", "communication"), "hub", has("hub", undefined, undefined));
console.log("pull", has("pull", "category", "playbook"), ["stack", "visual", "design", "verification", "writing"].map((c) => has("pull", "category", c)).join(" "));
console.log("cap", CATALOG_TOKEN_CAP, "tokens", catalogTokens(r), "chars", r.length, "longest", Math.max(...definitions.map((d) => line(d).length)));
console.log("preload", definitions.filter((d) => d.preload !== undefined).map((d) => d.id).toSorted().join(" "));
console.log("autoinvoke-false", definitions.filter((d) => d.autoinvoke === false).length);
'
# count 97
# push 33 1 hub 3
# pull 32 7 3 6 4 8
# cap 1500 tokens 1499 chars 5995 longest 98
# preload effect-best-practices solidjs-best-practices
# autoinvoke-false 96
```

```sh
bun test test/skills/catalog.test.ts test/skills/ripwire-autoinvoke.test.ts test/tools/skills.test.ts
# 33 pass, 0 fail, 233 expect() calls
```

```sh
bun test test/skills/preload.test.ts
# 21 pass, 0 fail, 165 expect() calls
```

```sh
bun test test/skills/triggers.test.ts
# 4 pass, 0 fail, 18 expect() calls
```

The tests assert the named claims. The partition is 97 into 33 / 1 / 3 / 32 / 28 (`test/skills/catalog.test.ts:124-157`). Every catalog line stays at 120 chars or less, and the render stays under the cap (`test/skills/catalog.test.ts:193-208`). Registration strips `catalog` and `preload` (`test/skills/catalog.test.ts:256-300`). The tool rewrite sets the parent text for `spectre`, the subagent text for four agents, and leaves the rest alone (`test/skills/catalog.test.ts:313-355`). The zero-hook case is `registers zero hooks when no skill declares preload` (`test/skills/preload.test.ts:542`). The trigger guard test drives edits, a test run, a README write, and a test-file edit. It also covers a leaf load, a prompt reset, and a repeated failure (`test/skills/triggers.test.ts:94-170`).

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.6.7:packages/core/src/skill/instructions.ts | sed -n '61,67p'
# skill.description === undefined || skill.autoinvoke === false
#   ? []
#   : [{ id: skill.id, name: skill.name, description: skill.description }],
```

```sh
bun run docs.check -- docs/features/skills-system.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

## 9. Gaps and friction
| Gap | Evidence | Issue |
| --- | --- | --- |
| None measured | checks 1 to 7 return `pass` or `n/a`, and the probes in section 8 support each claim | none |

The feature reaches the host through `ctx.skill.transform`, `ctx.agent.transform`, and the session and tool hooks. Every registration lives in the plugin scope. The preload probe asks the host read policy before it opens a file. The one claim without a runtime probe is the duplicate-id sentence: it reads the supervisor filter at `v2.6.7`, and no probe loads two copies.

## 10. References
- **Entry points:** `skills/index.ts:14`, `skills/definitions/index.ts:244`, `skills/catalog.ts:39`, `skills/catalog.ts:119`, `skills/preload.ts:904`, `skills/triggers.ts:230`, `skills/statistics.ts:276`
- **Internals:** `skills/definitions/definition.ts:11-25`, `skills/definitions/definition.ts:59-63`, `skills/definitions/definition.ts:72-79`, `skills/definitions/index.ts:108`, `skills/catalog.ts:5`, `skills/preload.ts:16-26`, `skills/triggers.ts:8`, `skills/triggers.ts:151-228`, `skills/statistics.ts:7-9`, `rpc.ts:28`, `agents/definitions/spectre.ts:14`, `agents/definitions/spectre.ts:26`, `skills/definitions/spectre-mode/SKILL.md:11-35`
- **Tests:** `test/skills/catalog.test.ts`, `test/skills/preload.test.ts`, `test/skills/statistics.test.ts`, `test/skills/triggers.test.ts`, `test/skills/ripwire-autoinvoke.test.ts`, `test/skills/playbook-hygiene.test.ts`, `test/skills/routing.test.ts`, `test/tools/skills.test.ts`, `test/tools/catalog-routing.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/skill.ts:6`, `packages/plugin/src/effect/session.ts:223`, `packages/plugin/src/effect/tool.ts:36`, `packages/plugin/src/effect/storage.ts:3-8`, `packages/plugin/src/effect/rpc.ts:13-28`, `packages/schema/src/skill.ts:26`, `packages/core/src/skill/instructions.ts:64`, `packages/core/src/tool/plugin/skill.ts:12`
- **Related:** [skill-catalog](./skill-catalog.md), [agents](./agent-registry.md), [lifecycle-hooks](./lifecycle-hooks.md)
