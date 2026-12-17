---
feature: version-contract
title: Version contract
description: Pin every OpenCode package and effect exactly, hand effect to the host runtime, and fail a version bump in the suite and in typecheck.
status: built
owner: skills/definitions/effect-best-practices/verified.ts, skills/definitions/effect-best-practices/probe.ts, test/skills/effect-version.test.ts, test/runtime-exceptions.test.ts, package.json, VERSIONING.md
opencode: 2.6.0
verified: 2026-12-08
issues: 205, 206
---

# Version contract

> Hold the plugin to one OpenCode build and one Effect build, so a moved export fails a check instead of a reader's call.

**What you get**

- Every `@opencode/*` package and `effect` carries one exact version, and a partial bump fails the suite with the package named.
- Every Effect symbol that `effect-best-practices` teaches compiles against the installed build, so a renamed export fails `bun run typecheck`.
- A source file may import only `node:path` and `node:fs/promises`, and a third `node:*` import fails a test.

## At a glance

| | |
| --- | --- |
| Status | built |
| OpenCode surface | `ctx.app.version`, logged at load, plus the host module redirect that serves `effect` and `@opencode/plugin` |
| Entry points | the npm manifest, `VERIFIED`, the `/effect-align` command |
| Configuration | `engines.opencode: ">=2.6.0"`, exact `@opencode/*` pins at `2.6.0`, `effect` peer `^4.0.0` with dev pin `4.1.0` |
| Tests | `test/skills/effect-version.test.ts`, `test/opencode-version.test.ts`, `test/runtime-exceptions.test.ts`, `bun run typecheck` |

## 1. Problem

A maintainer moves OpenCode to a new release, and the Effect build under it moves too. The plugin still loads, because the host serves its own `effect` and `@opencode/plugin` copies. Now `effect-best-practices` teaches an export that the new build renamed, and a reader copies a spelling the compiler rejects. Nothing in the plugin named the build it was written against. The same silence meets the next bump, and the one after. A version contract turns that silence into a failing check that names the file and the symbol.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Pin | The exact version string in `package.json` that `bun install` resolves. |
| Stamp | `VERIFIED`, the `{ opencode, effect }` pair that the skill body was checked against. |
| Probe | `probe.ts`, a module that names every Effect symbol the body uses, so the compiler checks each one. |
| Redirect | The host Bun plugin that serves `effect` and `@opencode/plugin` from the host install and refuses a plugin-local copy. |
| Allowlist | The two `node:*` modules that a source file may import. |
| Gate | One of the two checks a bump must pass, the stamp test and the typecheck. |

```mermaid Version bump gate
flowchart TD
  bump["pin moves in package.json"] -->|"pinned() and installed()"| stamp{"VERIFIED equals the pin"}
  stamp -->|"no"| refuse["effect-version.test.ts names the package and the stamp"]
  stamp -->|"yes"| hosts{"installed copy equals VERIFIED"}
  hosts -->|"no"| refuse
  hosts -->|"yes"| compile{"probe.ts compiles"}
  compile -->|"no"| demand["bun run typecheck names the moved symbol"]
  compile -->|"yes"| green["both gates green"]
```

`pinned()` reads `devDependencies.effect`, which is the exact build this repository typechecks against `[test/skills/effect-version.test.ts:29](test/skills/effect-version.test.ts:29)`. `installed()` reads `node_modules/effect/package.json` and throws when the module is absent `[test/skills/effect-version.test.ts:32](test/skills/effect-version.test.ts:32)`. The stamp node compares both against `VERIFIED.effect` `[test/skills/effect-version.test.ts:41](test/skills/effect-version.test.ts:41)`. A mismatch on either edge lands in the refusal node, and the failure carries the package name and the two version strings `[test/skills/effect-version.test.ts:86](test/skills/effect-version.test.ts:86)`.

The compile node is a different mechanism, so it catches a different bump. A stamp that matches a build whose export moved passes the first gate and fails here. A build whose exports still resolve passes this gate and fails the stamp test when the number moved alone `[test/skills/effect-version.test.ts:9](test/skills/effect-version.test.ts:9)`. The probe imports `effect` and three of its submodules, so a moved export fails the build instead of the reader `[skills/definitions/effect-best-practices/probe.ts:16](skills/definitions/effect-best-practices/probe.ts:16)`. The green node is the only state where a bump lands.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.app.version` | the host version printed beside the plugin load log | `[index.ts:32](index.ts:32)` against `v2.6.0` `packages/plugin/src/effect/plugin.ts:29` |
| `ensurePluginRuntime()` | an exact `@opencode/plugin` pin that the host replaces with its own copy | `v2.6.0` `packages/cli/src/index.ts:38`, `packages/plugin/src/runtime.ts:12` |
| the foreign-package refusal | no runtime import of `effect` or `@opencode/plugin` from the plugin's own `node_modules` | `v2.6.0` `packages/plugin/src/runtime.ts:28` |
| the `effect` catalog entry | a `^4.0.0` peer range and an exact `4.1.0` dev pin, the strings that the catalog resolves to | `v2.6.0` `packages/plugin/package.json:44` |

OpenCode registers the redirect once, at CLI start, before it loads any plugin `[packages/cli/src/index.ts:38](packages/cli/src/index.ts:38)`. The redirect is a Bun plugin that maps the two runtime packages to loaders built from the host install `[packages/plugin/src/runtime.ts:17](packages/plugin/src/runtime.ts:17)`. A module path that points at a plugin-local copy of either package hits an `onLoad` filter and fails with a named error `[packages/plugin/src/runtime.ts:31](packages/plugin/src/runtime.ts:31)`. The module list holds exactly two names, `effect` and `@opencode/plugin` `[packages/plugin/src/runtime-modules.ts:7](packages/plugin/src/runtime-modules.ts:7)`. Spectre adds nothing to this mechanism. The contract is a matching pin, so the host copy and the typechecked copy carry the same version.

The `effect` pin follows the host catalog. At `v2.6.0` the plugin takes `effect` from the workspace catalog `[packages/plugin/package.json:44](packages/plugin/package.json:44)`. The catalog resolves that entry to `4.1.0`, and `devDependencies` holds the same string `[package.json:63](package.json:63)`. The probe in section 8 prints the catalog value. The peer range stays `^4.0.0` because a published plugin must declare a range `[package.json:71](package.json:71)`. `VERSIONING.md` states the split between the range a consumer sees and the exact build the repository tests `[VERSIONING.md:26](VERSIONING.md:26)`.

The plugin reads `ctx.app.version` at load and compares it to `engines.opencode` `[index.ts:40-49](index.ts:40-49)`. `App` declares that field as a string `[packages/plugin/src/app.ts:3](packages/plugin/src/app.ts:3)`, and `Context` exposes it as `readonly app` `[packages/plugin/src/effect/plugin.ts:29](packages/plugin/src/effect/plugin.ts:29)`. No host code reads the floor: OpenCode hands the value to the plugin and stops there. The plugin logs a warning with both versions when the host is older, then continues registration.

## 4. Using it

### Bump OpenCode

1. Set `engines.opencode` and every `@opencode/*` pin to the new version `[package.json:22](package.json:22)`, `[package.json:40](package.json:40)`, `[package.json:49](package.json:49)`.
2. Set `VERIFIED.opencode` to the same string `[skills/definitions/effect-best-practices/verified.ts:19](skills/definitions/effect-best-practices/verified.ts:19)`.
3. Run `bun install`, then `bun test test/skills/effect-version.test.ts`. A pin left behind produces one finding per package, such as `@opencode/client is 2.4.4, stamp is 2.4.5` `[test/skills/effect-version.test.ts:118](test/skills/effect-version.test.ts:118)`.
4. Run `bun run typecheck`. The compiler reads every `@opencode` import, and a moved export fails at the import site.
5. Search for the old string across the tree, as the runbook records `[VERSIONING.md:37](VERSIONING.md:37)`.

```sh
grep -rn '2\.4\.4' --include='*.json' --include='*.md' --include='*.ts' . | grep -v node_modules
```

### Bump effect alone

Change the dev pin `[package.json:63](package.json:63)`, leave the peer range alone, then run `/effect-align`. That command reads the pin, reads the installed build, and lets the compiler name each moved symbol `[commands/definitions/effect-align/prompt.md:6](commands/definitions/effect-align/prompt.md:6)`. The gate fails until `VERIFIED.effect` and the body agree with the new build.

### Add a node import

Name the module inside `APPROVED` and in `AGENTS.md`, or the test fails `[test/runtime-exceptions.test.ts:48](test/runtime-exceptions.test.ts:48)`. The two current entries are `node:path` and `node:fs/promises` `[test/runtime-exceptions.test.ts:5](test/runtime-exceptions.test.ts:5)`.

## 5. Contract

### `package.json`

- **Kind:** config
- **Signature:** the npm manifest, read at test time and typed as `OpenCodeManifest` `[test/skills/effect-version.test.ts:69](test/skills/effect-version.test.ts:69)`

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `engines.opencode` | `">=2.6.0"` | none | The floor the plugin documents and compares with `ctx.app.version` at load. No host code reads it `[VERSIONING.md:23](VERSIONING.md:23)`. |
| `dependencies["@opencode/*"]` | exact `"2.6.0"` | none | The runtime pins, compared to `VERIFIED.opencode`. |
| `devDependencies["@opencode/*"]` | exact `"2.6.0"` | none | The dev pins, compared to `VERIFIED.opencode`. |
| `devDependencies.effect` | exact `"4.1.0"` | none | The build the typecheck and the suite resolve. |
| `peerDependencies.effect` | `"^4.0.0"` | none | The range a consumer sees. The test never reads it. |

**Returns.** Nothing. The manifest is a value the gates read.

**Errors.** A pin that disagrees with `VERIFIED` produces a finding string, never a throw `[test/skills/effect-version.test.ts:86](test/skills/effect-version.test.ts:86)`.

### `VERIFIED`

- **Kind:** config
- **Signature:** `export const VERIFIED = { opencode: "2.6.0", effect: "4.1.0" } as const` `[skills/definitions/effect-best-practices/verified.ts:18](skills/definitions/effect-best-practices/verified.ts:18)`

| Property | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `opencode` | `"2.6.0"` | yes | none | The build every `@opencode/*` pin, the engine floor, and the installed plugin must equal. |
| `effect` | `"4.1.0"` | yes | none | The build that `package.json`, `node_modules/effect`, and the skill body must equal. |

**Returns.** A literal pair under `as const`, so each field keeps its exact string type.

**Errors.** None. A stale value is a test failure, not a runtime error.

### `APPROVED`

- **Kind:** config
- **Signature:** `const APPROVED = ["node:path", "node:fs/promises"] as const` `[test/runtime-exceptions.test.ts:5](test/runtime-exceptions.test.ts:5)`

| Property | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| entry | `"node:path" \| "node:fs/promises"` | yes | none | One module a source file may import from. |
| `node:path` | `join`, `relative`, `resolve`, `basename`, `dirname`, `isAbsolute`, `sep` | yes | none | The path helpers, because `Bun.path` does not exist `[VERSIONING.md:67](VERSIONING.md:67)`. |
| `node:fs/promises` | `rename`, `mkdir`, `realpath`, `rm` | yes | none | The four filesystem calls the allowlist grants `[AGENTS.md:18](AGENTS.md:18)`. |

**Returns.** The tuple itself. The scan builds a separate map from each module to the files that import it `[test/runtime-exceptions.test.ts:27](test/runtime-exceptions.test.ts:27)`.

**Errors.** An unapproved specifier fails `no source file imports an unapproved node:* module` `[test/runtime-exceptions.test.ts:44](test/runtime-exceptions.test.ts:44)`. An approved entry with no importer fails `every approved node:* module is still used and listed in AGENTS.md` `[test/runtime-exceptions.test.ts:48](test/runtime-exceptions.test.ts:48)`.

## 6. Lifecycle

```mermaid A bump through both gates
sequenceDiagram
  participant M as maintainer
  participant P as package.json and VERIFIED
  participant T as bun test
  participant C as bun run typecheck
  M->>P: set the pin and the stamp
  M->>T: effect-version.test.ts
  T->>P: pinned() reads devDependencies.effect
  T->>T: installed() reads node_modules/effect
  T-->>M: fail with the version strings, or pass
  M->>C: typecheck
  C->>C: probe.ts compiles every named symbol
  C-->>M: fail at the moved symbol, or pass
```

The two gates run in that order because the stamp test is cheap and the typecheck is slow. Neither one implies the other, so a bump that passes one still runs the other `[test/skills/effect-version.test.ts:9](test/skills/effect-version.test.ts:9)`. A third guard, `test/opencode-version.test.ts`, holds the defaults a reader cannot derive from TypeScript. `scripts/check-docs.ts` and `eval/container/image.ts` read the pin through `scripts/host-version.ts`, and the `Makefile` extracts it with `sed` at parse time. The `Dockerfile` keeps one `ARG` default, and the test holds that literal, the CI clone branch, and the `make print-opencode-version` output to the manifest. The suite reads the manifest and the installed package on each run. It never reads `bun.lock`, because the lock records what resolved rather than what the repository asked for `[test/skills/effect-version.test.ts:22](test/skills/effect-version.test.ts:22)`. Nothing here is durable state. The pins, the stamp, and the probe are files, and the gates read them fresh.

The runtime side registers once per project instance. The watcher subscribes to `filesystem.changed`, records a drift when `package.json` changes, and attaches a reminder through `ctx.session.hook("prompt")` `[skills/definitions/effect-best-practices/watch.ts:147](skills/definitions/effect-best-practices/watch.ts:147)`, `[skills/definitions/effect-best-practices/watch.ts:163](skills/definitions/effect-best-practices/watch.ts:163)`. `skills.update` wires that watcher into the plugin scope `[skills/index.ts:27](skills/index.ts:27)`. The plugin effect runs once per activation, inside a forked scope `[packages/core/src/plugin.ts:80](packages/core/src/plugin.ts:80)`. The reminder stays silent on a session with no recorded drift `[skills/definitions/effect-best-practices/watch.ts:70](skills/definitions/effect-best-practices/watch.ts:70)`.

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| A stamp that no longer matches the dev pin | `the stamp is the pinned version` fails with two version strings `[test/skills/effect-version.test.ts:41](test/skills/effect-version.test.ts:41)` | Set `VERIFIED.effect` to the pin. |
| A Dockerfile or CI clone default left on the old version, or a broken Makefile extraction | `<file> expected <literal>` or `make print-opencode-version` mismatch from `test/opencode-version.test.ts` | Set the default or fix the extraction to the `@opencode/plugin` pin. |
| One `@opencode/*` pin left on the old version | One finding per package, naming the package and both versions `[test/skills/effect-version.test.ts:118](test/skills/effect-version.test.ts:118)` | Set that pin to the stamp. |
| An engine floor below the stamp | `engines.opencode is >=2.4.4, floor is >=2.4.5` `[test/skills/effect-version.test.ts:129](test/skills/effect-version.test.ts:129)` | Raise the floor. |
| `node_modules/effect` is absent | The suite throws `node_modules/effect is absent: run bun install before this suite` `[test/skills/effect-version.test.ts:35](test/skills/effect-version.test.ts:35)` | Run `bun install`. |
| A new Effect build moves an export | `bun run typecheck` fails at the `probe.ts` line that names the symbol `[skills/definitions/effect-best-practices/probe.ts:37](skills/definitions/effect-best-practices/probe.ts:37)` | Fix the body and the probe through `/effect-align`. |
| A third `node:*` import arrives | `no source file imports an unapproved node:* module` fails with the specifier `[test/runtime-exceptions.test.ts:44](test/runtime-exceptions.test.ts:44)` | Use the Bun API, or add the module to both lists. |
| A dependency resolves `effect` inside the plugin's own `node_modules` | The host refuses the load with `plugins must use the host's "effect" and "@opencode/plugin" modules` `[packages/plugin/src/runtime.ts:31](packages/plugin/src/runtime.ts:31)` | Import the bare specifier and let the redirect serve it. |

## 8. Evidence

All commands ran on 2026-12-08 in the repository root.

```sh
bun run docs.check -- docs/features/version-contract.md
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
```

```sh
bun test test/skills/effect-version.test.ts test/runtime-exceptions.test.ts
# 11 pass, 0 fail, 14 expect() calls, 2 files
```

```sh
bun run typecheck
# $ tsc --noEmit
```

```sh
bun -p 'require("./node_modules/effect/package.json").version'
# 4.1.0
bun -p 'require("./node_modules/@opencode/plugin/package.json").version'
# 2.6.0
```

The stamp carries `opencode` `2.6.0` and `effect` `4.1.0` `[skills/definitions/effect-best-practices/verified.ts:18](skills/definitions/effect-best-practices/verified.ts:18)`, and the installed copies print those same strings.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.6.0:package.json \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["workspaces"]["catalog"]["effect"])'
# 4.1.0
```

The host catalog matches the dev pin. The plugin takes that entry through `catalog:` `[packages/plugin/package.json:44](packages/plugin/package.json:44)`.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev grep -n "ensurePluginRuntime" v2.6.0 | head -5
# v2.6.0:packages/cli/src/index.ts:3:import { ensurePluginRuntime } from "@opencode/plugin/runtime"
# v2.6.0:packages/cli/src/index.ts:38:ensurePluginRuntime()
# v2.6.0:packages/plugin/src/runtime.ts:12:export function ensurePluginRuntime() {
```

The redirect runs at CLI start, before the plugin loads.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.6.0:packages/plugin/src/runtime-modules.ts | sed -n '7p'
# const runtimePackages = ["effect", "@opencode/plugin"] as const
```

The refusal covers two packages, which is why the pin needs to match the host on both.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev grep -n "engines" v2.6.0 -- packages/plugin/src packages/cli/src packages/core/src
# packages/core/src/voice.ts:94:      const builtIns = yield* Effect.forEach(Realtime.engines, (engine) =>
```

No host path reads a plugin `engines.opencode`, which is the first gap row.

```sh
grep -rn "app.version" --include=*.ts --include=*.tsx . | grep -v node_modules
# ./index.ts:42:        version: ctx.app.version,
# ./index.ts:44:      if (floor !== undefined && belowFloor(ctx.app.version, floor)) {
# ./index.ts:46:          host: ctx.app.version,
```

The host version feeds the load log and the floor comparison, which is the first gap row.

```sh
bun -e 'const re=/from\s+["'"'"'](node:[a-z_/]+)["'"'"']/g
for (const s of ["import { join } from \"node:path\"", "const fs = await import(\"node:fs\")", "const fs = require(\"node:fs\")"])
  console.log(JSON.stringify(s), JSON.stringify([...s.matchAll(re)].map(m=>m[1])))'
# "import { join } from \"node:path\"" ["node:path"]
# "const fs = await import(\"node:fs\")" []
# "const fs = require(\"node:fs\")" []
```

The scan reads `from` specifiers only, which is the second gap row.

`docs.check` renders both diagrams through `pele`, and the first block in this section passed that render.

```sh
bun -e 'import { render } from "pele"; render(`flowchart TD\n  A --> B`)'
# renders
```

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| The floor is a load-time warning, not an enforcement. An older host still loads the plugin and can fail later at a moved import. | `[index.ts:44](index.ts:44)`, `[VERSIONING.md:23](VERSIONING.md:23)`, the `grep` over the three host source trees in section 8 | #205 |
| The allowlist test scans `from` specifiers only, so `await import("node:fs")` and `require("node:fs")` pass unmeasured. The rule in `AGENTS.md` covers every `node:*` import, and the check covers one form. | `[test/runtime-exceptions.test.ts:32](test/runtime-exceptions.test.ts:32)`, `[AGENTS.md:15](AGENTS.md:15)`, the `bun -e` probe in section 8 | #206 |

## 10. References

- **Entry points:** `package.json:23` (`engines.opencode`), `package.json:46` (`dependencies`), `package.json:54` (`devDependencies`), `package.json:67` (`peerDependencies`), `skills/definitions/effect-best-practices/verified.ts:18` (`VERIFIED`), `commands/definitions/effect-align/index.ts:13` (`/effect-align`)
- **Internals:** `skills/definitions/effect-best-practices/probe.ts:16` (the `effect` imports), `skills/definitions/effect-best-practices/watch.ts:147` (`attach`), `skills/definitions/effect-best-practices/watch.ts:163` (the prompt hook), `skills/index.ts:27` (the wiring), `tsconfig.json:19` (the `include` that compiles the probe), `AGENTS.md:17` (the `node:path` grant), `AGENTS.md:18` (the `node:fs/promises` grant)
- **Tests:** `test/skills/effect-version.test.ts`, `test/runtime-exceptions.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.0` `packages/plugin/src/runtime.ts:12`, `packages/plugin/src/runtime.ts:28`, `packages/plugin/src/runtime.ts:31`, `packages/plugin/src/runtime-modules.ts:7`, `packages/plugin/package.json:44`, `packages/plugin/src/effect/plugin.ts:29`, `packages/plugin/src/app.ts:3`, `packages/cli/src/index.ts:38`, `packages/core/src/plugin.ts:80`
- **Related:** [Architecture](../ARCHITECTURE.md), [documentation contract](../TEMPLATE.md), [VERSIONING.md](../../VERSIONING.md), [`AGENTS.md`](../../AGENTS.md)
