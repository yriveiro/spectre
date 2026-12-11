# AGENTS.md

Working notes for anyone (human or agent) changing this repository.

## What this repo is

Spectre is an OpenCode plugin. `index.ts` at the repository root default-exports `Plugin.define({ id, effect })`, and OpenCode calls `effect` once per project instance to register skills, agents, tools, and commands.

Minimum supported OpenCode version is **2.5.1** (`engines.opencode` in `package.json`). Ship TypeScript source as-is. Do not add a build step, a bundler, a `prepare` script, or a `dist/` directory.

## Runtime: Bun first

OpenCode ships as a Bun standalone executable (`1.4.4` at `2.5.1`). Use Bun APIs (`Bun.file`, `Bun.write`, `Bun.Glob`, `Bun.spawn`, `Bun.$`, `Bun.JSONC.parse`, `bun:test`) before `node:*` modules or npm packages.

`test/runtime-exceptions.test.ts` approves only two `node:*` imports in source code:

- `node:path` for `join`, `relative`, `resolve`, `basename`, `dirname`, `isAbsolute`, and `sep`.
- `node:fs/promises` for `rename`, `mkdir`, `realpath`, and `rm`.

## OpenCode contract

- Load the `opencode-platform` skill before changing `ctx.*` calls, hooks, or tool definitions.
- Read OpenCode source at the target tag (`git show v<version>:<path>`), never at `opencode-gh`'s `dev` HEAD.
- Keep `index.ts` at the repository root and `"exports": { ".": "./index.ts", "./tui": "./tui/index.tsx" }` in `package.json` so both `github:` specs and local directory configs resolve.
- Keep `"types": ["node", "bun"]` in `tsconfig.json`. Dropping `"node"` breaks ambient types used by Bun APIs.
- Import host singletons from `@opencode/plugin/effect`, not `@opencode/schema/*`. This covers `Tool`, `Agent`, `Artifact`, `Command`, `Model`, `Provider`, `Skill`, `Vcs`, and `Worktree`.
- Prefer `Effect.gen` over `Effect.fn` in the plugin entrypoint.

## Layout invariants

Every skill, tool, and command definition lives in its own folder under `skills/definitions/<id>/`, `tools/definitions/<id>/`, or `commands/definitions/<id>/`, even when it has one file:

```text
skills/definitions/<id>/index.ts      declaration
skills/definitions/<id>/SKILL.md      body
tools/definitions/<id>/index.ts       declaration
commands/definitions/<id>/index.ts    declaration
commands/definitions/<id>/prompt.md   prompt
```

- Agent definitions stay flat files under `agents/definitions/<id>.ts`.
- Nothing outside a definition folder imports its internal files. Add siblings beside `index.ts` when a definition grows.
- Use the `#` aliases in `package.json#imports` for a cross-folder module (`#tools/guard`, `#tools/definitions/<id>`), not a new `../..` traversal. Add an alias there when a shared module needs one.
- Each TUI feature lives in its own folder under `tui/<feature>/` and registers through `register<Feature>(context)` from `tui/index.tsx`. Shared render helpers stay in `tui/render.ts`, `tui/blade.tsx`, and `tui/blade-layout.ts`.

## On-demand docs

- `VERSIONING.md` — OpenCode and `effect` version pins, `peerDependencies` rules, `Bun.JSONC.parse` limits, and live plugin verification.
- `tools/FOR_AGENTS.md` — Code Mode tool schema rules and verification commands.
- `skills/FOR_AGENTS.md` — skill authoring rules and eval budgets.
- `/effect-align` — procedure for aligning `effect-best-practices` after an `effect` bump.

## Checks

```sh
bun install
bun run check
```

`bun run check` runs `typecheck`, `lint`, `format:check` (formatting, import
order, and lint on changed code files), `docs.check`, and `bun test`.
`bun run format` writes formatting and safe fixes for the whole tree.
`bun run d3.check` is a maintenance check against the npm registry, so it stays
out of the required gate. `bun run check:all` is `bun run check` plus
`bunx biome check --error-on-warnings .` over the whole tree. The two style
rules (`style.noNonNullAssertion`, `style.useTemplate`) apply to production
code and stay off only for `test/**`, `eval/**`, examples, and fixtures through
`biome.json` overrides. `.github/workflows/check.yml` runs `bun run check:all` on
every push to `main` and every pull request.

`.github/workflows/check.yml` installs the ripwire release named by the
`RIPWIRE_VERSION` job variable and sets `SPECTRE_REQUIRE_RIPWIRE=1`. The
ripwire contract tests then fail when the binary is missing, rather than skip.
A local run without ripwire still skips them.

`docs.check` validates `docs/features/*.md` against `docs/TEMPLATE.md`:
frontmatter fields, heading order, Mermaid rendering through `pele`, local and
OpenCode-at-`v2.5.1` line references, OpenCode citation bytes against
`docs/citations.lock.json`, page links, page length, and the prose rules. A
page that cannot pass does not land. After a pin bump, `bun run docs.citations`
names every moved citation. Re-anchor the pages, then
`bun run docs.citations --write --accept` records the new pin.

`docs.check` and `bun run docs.citations` resolve the OpenCode host checkout
from `SPECTRE_OPENCODE_REPO`, falling back to a sibling `../opencode` checkout.
Without either they exit 1 with one line naming the variable, before any page
check. CI clones the pinned tag and sets the variable
(`.github/workflows/check.yml`).

The test preload points `GIT_CONFIG_GLOBAL` at a config with commit signing off. It also deletes inherited `GIT_CONFIG_*` variables, so git-committing tests do not prompt for a hardware key. When testing a local checkout live in OpenCode, remove `"github:yriveiro/spectre"` from `~/.config/opencode/opencode.jsonc` first or the cached copy wins on duplicate plugin ID. See `VERSIONING.md` for live verification commands.
