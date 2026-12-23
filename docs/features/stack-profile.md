---
feature: stack-profile
title: Workspace stack resolution and playbook selection
description: Resolve workspace manifests and touched paths to stack skills, principles, and oracles
status: built
owner: tools/definitions/stack-profile/index.ts, tools/definitions/stack-profile/execute.ts, tools/definitions/stack-profile/detect.ts, tools/definitions/stack-profile/stacks/blood.ts, tools/definitions/stack-profile/stacks/index.ts, skills/definitions/playbook-resolve-issue/index.ts, skills/definitions/playbook-resolve-issue/SKILL.md
opencode: 2.6.7
verified: 2026-12-23
issues: none
---

# Workspace stack resolution and playbook selection

> Turn the files an issue touches into the stack skills, principles, and oracles the issue playbook should load. It is for the agent that must fix an issue without guessing which library rules apply.

**What you get**

- One advisory row per detected stack, with the version, confidence, skill id, principles, oracle, and evidence.
- A separate `unknown` list for supplied paths that matched no stack or fell outside the workspace.
- A `problems` list for unreadable or oversized manifests, missing mapped ids, and failed detectors.

## At a glance

| | |
| --- | --- |
| Status | built. Read-only, with no config file and no durable state |
| OpenCode surface | `ctx.location.directory`, `ctx.tool.transform` |
| Entry points | `tools.spectre.stackProfile`, and the `playbook-resolve-issue` playbook that calls it |
| Configuration | none |
| Tests | `test/tools/stack-profile.test.ts`, `test/tools/catalog-routing.test.ts`, `test/tools/reachable.test.ts` |

## 1. Problem

An issue arrives with a symptom and a guess about the stack. The agent may load the Effect rules for a Solid component, or skip the library rules entirely. A hardcoded stack skill in a playbook pays that cost in both directions. It loads Effect advice where Effect is absent, and it misses the Solid or Elysia rules where they apply. The agent needs one read-only call that names the stack, the rules, and the version before it plans a change. A wrong stack choice is expensive because the fix, the tests, and the review all inherit it.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Signal | A manifest entry, a `tsconfig.json`, `package.blood` or `workspace.blood`, or a supplied path extension that suggests a stack. |
| Row | One detected stack with its version, confidence, skill id, principles, oracle, and evidence. |
| Confidence | `detected` when a manifest proves the stack and the paths are in its language, or when no paths were supplied. `inferred` when only a path extension suggests it. |
| Oracle | The file or command that settles the API shape, such as `node_modules/effect/dist/<Module>.d.ts` or `blood show --docs`. |
| Unknown | A supplied path that matched no row or fell outside the workspace. |
| Problem | A partial read or mapping failure that the caller must see instead of treating it as a clean profile. |

```mermaid Architecture
flowchart TD
  Call["tools.spectre.stackProfile({ paths })"] --> Manifest["read package.json and Blood manifests"]
  Call --> Paths["resolve supplied paths"]
  Manifest --> Detectors["run the detector registry"]
  Paths --> Detectors
  Detectors --> Rows["rows: skill, principles, oracle"]
  Detectors --> Unknown["unknown paths"]
  Detectors --> Problems["problems"]
```

The call reads `package.json` once and, when present, `workspace.blood` and `package.blood`. It resolves each supplied path against the workspace and checks that the path is a file inside that workspace. A path outside the workspace, or a directory, goes to `unknown` and the directory also goes to `problems`. The manifest and the accepted paths feed a fixed registry of detectors: TypeScript, Effect, SolidJS, Elysia, the OpenCode plugin, and Blood. Each detector returns a row only when its signal is present. A Blood row is detected from either Blood manifest or inferred from a supplied `.blood` path, and its declared version is the manifest's `toolchain` pin. The rows deduplicate by language and framework, and the call sorts `detected` rows before `inferred` rows. A mapped skill or principle id is checked against the live skill registry. An id that no definition owns is dropped and reported in `problems`. The result is advisory. The caller still confirms the API against the oracle and the installed version.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.directory` | the workspace the tool profiles | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/plugin.ts:30` and `packages/schema/src/location.ts:20` |
| `ctx.tool.transform` | one `stackProfile` tool in the shared `spectre` namespace | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/tool.ts:64` |
| `Tool.Info` | name, description, input schema, output schema, options, and execute | `@opencode/plugin` `v2.6.7`: `packages/schema/src/tool.ts:147` |
| `Tool.Options` | `permission: "read"` and `codemode.idempotent: true` | `@opencode/plugin` `v2.6.7`: `packages/schema/src/tool.ts:74` |

The tool registers inside `tools.update`, which runs third in the plugin effect, after agents and skills (`index.ts:34-37`). It captures `ctx.location.directory` once, so every call reads the project the plugin loaded for (`tools/index.ts:50`). The host offers no file-read domain on the plugin context, so the tool reads the fixed manifests and the literal install paths with `Bun.file`. The tool declares `permission: "read"`, and the host filters the catalog by that action name. It doesn't replace a host registry entry. It reports candidates that the playbook loads through the native `skill` tool.

## 4. Using it

```ts
const profile = await tools.spectre.stackProfile({
  paths: ["src/auth.ts", "test/auth.test.ts"],
});

profile.rows; // detected stacks, detected before inferred
profile.unknown; // paths that matched no row or fell outside the workspace
profile.problems; // unreadable manifests, failed detectors, missing mapped ids
```

Read `rows` first. Each row names the `skill` id to load, the `principles` to apply, and the `oracle` to read before writing code. A row with no `skill` still carries principles, so the caller can apply the language rules even when no stack skill exists. Read `unknown` next. A supplied path in that list did not contribute to the profile. Read `problems` last. A non-empty list means the profile is partial, and the caller must say so rather than treat the result as clean.

A Blood project profiles a `Blood` row with skill `blood-best-practices` from `workspace.blood` or `package.blood`, or from a supplied `.blood` path. The row reads `toolchain` as the declared version.

The `playbook-resolve-issue` playbook is the main caller. Phase D passes the paths the issue touches. Phase F loads every `rows[].skill` and applies every `rows[].principles` leaf. A profile with no rows falls back to `typescript-best-practices` plus the general principles.

## 5. Contract

### `stackProfile`

- **Kind:** tool, in the `spectre` namespace, Code Mode idempotent, permission `read`
- **Signature:** `export const stackProfile = (directory: AbsolutePath): Tool.Info<typeof Input, typeof Output>` (`tools/definitions/stack-profile/index.ts:10`)
- **Parameters:**

| Name | Type | Required | Meaning |
| --- | --- | --- | --- |
| `paths` | `string[]` | no | Workspace-relative or absolute paths that scope relevance. A `.ts` or `.tsx` path can infer TypeScript and a `.blood` path infers Blood from the extension. Omit to profile the manifests alone. |

- **Returns:** `{ status: "profiled", rows, unknown, problems }`. `status` is always `profiled`. A partial read is data in `problems`, not a failed call.

| Row field | Type | Meaning |
| --- | --- | --- |
| `language` | `string` | Base language, such as `TypeScript`. |
| `framework` | `string?` | Stack or framework on the language, such as `Effect`. |
| `version` | `{ declared?, installed? }` | Manifest range and installed version, when readable. |
| `confidence` | `detected \| inferred` | Manifest proof or path-only inference. |
| `skill` | `string?` | Registered stack skill id to load. |
| `principles` | `string[]` | Registered principle ids to apply. |
| `oracle` | `string` | The file or command that settles correct API use. |
| `evidence` | `{ file, line?, detail }[]` | At most ten files or lines that justify the row. |

- **Errors:** the tool returns `profiled` for every readable workspace. The host refuses a payload that fails the input schema at decode. An unreadable or oversized manifest, a path that is not a file, a failed Solid detector, or an unregistered mapped id becomes a `problems` entry.

## 6. Lifecycle

Registration happens once per project instance inside `tools.update`. The factory closes over the project directory, and the host scope owns the registration. Each call reads the manifests and the supplied paths again. The tool keeps no state between calls, so two calls with the same input and the same tree return the same rows. `codemode.idempotent` is honest because a call writes nothing. A suspend and a replay read the same files and return the same page. The one source of variation is a file that changed between calls.

## 7. Failure modes

| Failure | How it surfaces | Recovery |
| --- | --- | --- |
| `package.json` is invalid JSON | `problems` names the file, and the TypeScript detector still runs from `tsconfig.json` | Fix the manifest, then call again. |
| A manifest exceeds 256 KiB | `problems` names the file and the cap | Profile the rest, or reduce the manifest. |
| A Blood manifest is oversized or unreadable | `problems` names the file and the cap, and the Blood row still appears with no declared version | reduce the manifest, or fix its permissions. |
| A dependency version is not a string | `problems` names the package, and the row omits `declared` | Fix the manifest value. |
| An installed package manifest is corrupt or oversized | `problems` names the install path, and the row omits `installed` | Reinstall the package, or fix the lockfile. |
| A supplied path is a directory | `problems` names the path, and `unknown` lists it | Pass a file path, not a directory. |
| A supplied path escapes the workspace | `unknown` lists it, and the tool never reads it | Pass a path inside the workspace. |
| No detector matches | `rows` is empty, and `unknown` explains the supplied paths | Fall back to the general principles and say the stack is unknown. |
| A mapped skill or principle id is unregistered | `problems` names the id, and the row omits it | Fix the mapping, or load the nearest registered skill. |

## 8. Evidence

```sh
bun test test/tools/stack-profile.test.ts
# 24 pass, 0 fail
```

```sh
bun test test/tools/catalog-routing.test.ts test/tools/reachable.test.ts test/tools/schema-boundary.test.ts
# 54 pass, 0 fail
```

```sh
bun run docs.check -- docs/features/stack-profile.md
# docs check: 1 page(s) pass frontmatter, headings, gap tables, mermaid, links, references, citations, length, and prose
```

The Mermaid fence renders through `pele` in `bun run docs.check`. `test/tools/stack-profile.test.ts` exercises the failure rows above. The cases cover invalid JSON, an oversized manifest, a non-string version, a corrupt installed manifest, a directory path, an outside path, and the schema boundary. They also cover a Blood manifest pin, Blood path inference, a directory named `package.blood`, and an oversized Blood manifest. The catalog and reachability tests pin the tool's registration and its Code Mode path.

## 9. Gaps and friction

None measured. The tool is read-only, registers through `ctx.tool.transform`, reuses the Solid detector, and reports a partial read as data. The only external reads are `package.json`, `tsconfig.json`, `workspace.blood`, and `package.blood`. It also reads the literal `node_modules` package metadata under the workspace. A supplied path is checked against the workspace and then only `stat`ed, so it cannot reach a content read.

## 10. References

- **Entry points:** `tools/definitions/stack-profile/index.ts:10`, `skills/definitions/playbook-resolve-issue/SKILL.md:92`
- **Internals:** `tools/definitions/stack-profile/detect.ts:126`, `tools/definitions/stack-profile/detect.ts:147`, `tools/definitions/stack-profile/stacks/index.ts:10`
- **Tests:** `test/tools/stack-profile.test.ts`, `test/tools/catalog-routing.test.ts`, `test/tools/reachable.test.ts`, `test/tools/schema-boundary.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/tool.ts:64`, `packages/schema/src/tool.ts:74`, `packages/schema/src/tool.ts:147`
- **Related:** [Tool registration](./tools-system.md), [Solid version detection](./solidjs.md), [Skill registration](./skills-system.md)
