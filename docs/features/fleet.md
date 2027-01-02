---
feature: fleet
title: Local-first fleet board and rendered role agents
description: Validate a fleet profile, local board, effective quality, readiness, and render role agents
status: partial
owner: tools/definitions/fleet/index.ts, tools/definitions/fleet/service.ts, tools/definitions/fleet/contract.ts, skills/definitions/fleet-setup/index.ts
opencode: 2.6.7
verified: 2026-12-28
issues: none
---

# Local-first fleet board and rendered role agents

> Keep a repository fleet profile, a plain-file task board, and generated role agents in the repository, with deterministic validation, quality inheritance, and readiness. It is for a maintainer or Fleet Manager who coordinates specialist agents without a hosted project board.

**What you get**

- One validated `.spectre/fleet.jsonc` profile for project paths, verification commands, toolchain pin, board backend, and per-role expertise.
- A local board under `.spectre/fleet/` with initiative, epic, and task files that validate offline and compute effective quality and readiness.
- Seven deterministic role agents rendered into `.opencode/agents/` from generic templates plus the repository profile.
- One dashboard rollup for a canvas progress pane and for local polling automations.

## At a glance

| | |
| --- | --- |
| Status | partial. The local board, validation, quality, readiness, dashboard, add, edit, claim, release, complete, render, and `fleet-setup` ship. Gate rules and the GitHub Projects adapter remain later slices |
| OpenCode surface | `ctx.location.project.canonical`, `ctx.session.get`, `ctx.tool.transform`, `ctx.permission.assert`, and project markdown agents in `.opencode/agents/` |
| Entry points | `tools.spectre.fleet`, the `fleet-setup` skill, and the rendered role files under `.opencode/agents/` |
| Configuration | `.spectre/fleet.jsonc` profile, `.spectre/fleet/{initiatives,epics,tasks}/*.jsonc` board files, and optional `.opencode/agents/` output |
| Tests | `test/fleet/model.test.ts`, `test/fleet/quality-readiness.test.ts`, `test/fleet/profile.test.ts`, `test/fleet/render.test.ts`, `test/fleet/layout.test.ts`, `test/fleet/tool.test.ts`, `test/fleet/dashboard.test.ts` |

## 1. Problem

A multi-agent workflow needs one durable place for the project facts and the work state. When that state lives only in a session prompt, each worktree invents its own task list and its own idea of readiness. When role expertise is copied into hand-written agent files, a project change leaves the copies behind. When readiness is stored as a flag, it disagrees with the dependencies and quality rules. This feature keeps the profile, board, and rendered roles in the repository and derives the rest on every read.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Profile | The validated `.spectre/fleet.jsonc` file with project paths, verification commands, toolchain pin, board backend, and seven role expertise blocks. |
| Board item | One initiative, epic, or task file with a stable id, acceptance criteria, dependencies, state, scope, deliverable, and quality block. |
| Quality block | A non-empty list of exact Spectre skill ids with one-line reasons. |
| Effective quality | The union of the initiative, epic, and task quality entries. It is computed on read and never stored. |
| Readiness | A derived row that says whether an open item has done dependencies and a valid effective quality. It is never stored. |
| Rendered role | A generated `.opencode/agents/<role>.md` file with fixed frontmatter and a profile-derived body. |
| Dashboard | The derived rollup from the `dashboard` action, with totals, per-initiative percent, ready tasks, and blocked tasks with reasons. |
| Canvas pane | One dashboard-layout canvas artifact that the Fleet Manager updates in place as the single progress and agents view. |
| Local automation | A project-local scheduled prompt, code poll, or one-off checkpoint that an agent creates with `tools.automation.create`. |

```mermaid Architecture
flowchart LR
  Profile[".spectre/fleet.jsonc"] -->|"validate"| Fleet["tools.spectre.fleet"]
  Board[".spectre/fleet items"] -->|"load and validate"| Fleet
  Skills["registered skill definitions"] -->|"resolve ids"| Fleet
  Fleet -->|"quality and readiness"| Derived["effective quality and readiness rows"]
  Fleet -->|"render"| Agents[".opencode/agents files"]
  Profile -->|"role expertise"| Agents
  Templates["role templates"] -->|"render"| Agents
```

The profile is branch-local and committed. The board root is the canonical main worktree, so sessions in linked worktrees share one board. A task's effective quality starts at its initiative, adds its epic, and ends at the task itself. Readiness requires the item to be open, every same-kind dependency to be done, and the effective quality to have no problem. The renderer writes only the six role files. It refuses a same-named file that lacks the generated marker. Profile data enters only the markdown body, never YAML frontmatter.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.location.project.canonical` | the canonical main worktree that holds the shared board root | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/plugin.ts:30`, `packages/schema/src/location.ts:25` |
| `ctx.session.get` | the calling session directory for the profile and agent checkout | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/session.ts:246` |
| `ctx.tool.transform` | one `fleet` tool in the `spectre` namespace | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/tool.ts:64` |
| `ctx.permission.assert` | the `fleet` permission check before board or agent writes | `@opencode/plugin` `v2.6.7`: `packages/plugin/src/effect/permission.ts:32` |
| project markdown agent discovery | seven rendered `.opencode/agents/<role>.md` files become host agents | OpenCode `v2.6.7`: `packages/core/src/config/plugin/agent.ts:22-25`, `packages/core/src/config/plugin/agent.ts:134-144` |
| `permissions` frontmatter | per-role `fleet` and `subagent` rules in each rendered agent | OpenCode `v2.6.7`: `packages/schema/src/config/agent.ts:26`, `packages/schema/src/permission.ts:60-66` |

The tool registers through `ctx.tool.transform` with namespace `spectre`, Code Mode enabled, and permission label `fleet`. Read actions compute from files and return data. Write actions call `ctx.permission.assert` with relative paths before the first side effect. Rendered role files stay in the session checkout, so a branch change to the profile travels with its branch. The board stays at the canonical project root, so every worktree reads the same work state.

## 4. Using it

### Set up the profile

Run the `fleet-setup` skill in a repository. It reads the repository, grills the user for missing decisions, writes `.spectre/fleet.jsonc`, validates the profile, and calls render. It never writes rendered agents by hand.

```ts
await tools.spectre.fleet({ action: "validate", target: "profile" });
await tools.spectre.fleet({ action: "render" });
await tools.spectre.fleet({ action: "validate", target: "all" });
```

### Run the board

```ts
const rows = await tools.spectre.fleet({ action: "readiness" });
const ready = await tools.spectre.fleet({ action: "query", kind: "task", ready: true });
const quality = await tools.spectre.fleet({ action: "quality", item: "tsk-ready-query" });
const pane = await tools.spectre.fleet({ action: "dashboard" });
```

The Fleet Manager publishes the dashboard rollup as one canvas with the `dashboard` layout through `tools.spectre.canvas` and updates that same artifact on every poll. The pane carries a health block with one item per role, its current assignment, and its running or idle state. An assignments table links each running or blocked agent to its task. The link shows a board file path in local mode and an issue URL in github mode. Engineers and the Fleet Manager schedule local automations with `tools.automation.create`. A code automation polls the dashboard every 15 minutes, keeps the last snapshot as state, and sends a prompt only when the board changes. A prompt automation carries a weekday checkpoint with its full context. A one-off automation marks a midpoint checkpoint on a long task.

An initiative, epic, and task are plain JSONC files. `add` writes an item with state `open`. `edit` changes content fields only. State is a closed union of `open`, `claimed`, `done`, and `cancelled`. A done task cannot depend on a non-done task.

## 5. Contract

### `tools.spectre.fleet`

- **Kind:** tool, in the `spectre` namespace, permission `fleet`, Code Mode enabled
- **Actions:** `validate`, `quality`, `readiness`, `query`, `add`, `edit`, `claim`, `release`, `complete`, `dashboard`, `render`
- **Input:** a discriminated union on `action`. `validate` takes `target?: "all" | "profile" | "board" | "agents"`. `readiness`, `query`, and `dashboard` accept an optional `initiative` filter, and `dashboard` accepts `staleAfterMinutes`. `add` takes one kind branch and does not accept state. `edit` takes an item id and a content patch (plus `managerSessionID` on initiatives). `claim` takes `id`, optional `worktree`, and optional `workerSessionID`. `release` takes `id` and optional `force`. `complete` takes `id` and optional `state: "done" | "cancelled"`. `render` takes no fields.
- **Output:** discriminated unions by action. Validation returns layout, counts, section results, drift states, and problems. Quality returns provenance contributions and effective rows. Readiness and query return ordered rows. Dashboard returns task-only ready totals, per-initiative progress, ready rows, stalled claims, and problems. Mutations return a status, claim metadata or unblocked wakeup rows when relevant, and problems.
- **Errors:** content and lifecycle refusals return a structured status with problems. Permission denial returns a `Tool.Error`. Unexpected write failures return a failed status with the message.

### Profiles and board files

| File | Shape |
| --- | --- |
| `.spectre/fleet.jsonc` | `version: 1`, `project.paths`, `verify[]`, `toolchain { name, version, probe }`, `board { backend: "local" }`, and `roles` for all seven role ids (each with `skills`, `sources`, and optional routing `profile` defaulting to `judgment`/`deep`/`worker`/`refactor`/`thinking`). |
| `.spectre/fleet/initiatives/<id>.jsonc` | `id`, `title`, `outcome`, `acceptanceCriteria`, `dependsOn`, `state`, optional `claim { sessionID, claimedAt, worktree?, workerSessionID? }`, optional `managerSessionID`, `scope`, `deliverable`, `quality`. |
| `.spectre/fleet/epics/<id>.jsonc` | The same fields plus `initiative`. |
| `.spectre/fleet/tasks/<id>.jsonc` | The same fields plus `epic` and optional `engineer` (`"worker" \| "refactor"`). |

An item file rejects unknown keys. A validation problem covers a derived key, a wrong prefix, or a filename-id mismatch. It also covers a missing parent, a missing dependency, a dependency cycle, or a wrong-kind dependency. Quality entries require an exact registered skill id and a one-line reason. Duplicate skill ids in one block and conflicting reasons across levels are problems.

### Rendered agents and `fleet-setup`

Each rendered file has fixed frontmatter, the generated marker, generic role duties, a repository profile section, and a role expertise section. It also carries a reporting rule that loads `communication` before issue comments and handbacks. The file list is fixed: `fleet-manager`, `technical-product-owner`, `software-architect`, `engineer-worker`, `engineer-refactor`, `security-blue`, and `security-red`. `render` refuses an existing file without the marker and reports unchanged files without rewriting them.

`fleet-setup` is a `design` pull skill. It grounds itself in the repository, asks one decision at a time, confirms the full profile, then calls validate and render. It uses `tools.spectre.skills` for exact ids and never overrides a validation problem. A `github` backend board follows `github-projects` for issue mapping, sub-issue links, blocked-by dependencies, Project Status, and closing triggers. Task completion opens through `tools.spectre.pr` with `closes` set to the task issue.

## 6. Lifecycle

Registration runs inside `tools.update` once per project instance. Each call resolves the session directory and canonical board root, reads the requested files, and computes the result. Write actions assert permission and acquire the board lock with 30-second stale-lock recovery. Inside the lock they reload and validate the full board, then replace one file through a temporary file and rename. `render` precomputes all seven expected bytes, checks ownership for all targets, asserts permission before the first write, and writes only changed files. All seven rendered roles use `mode: all` so Fleet Managers can launch specialists directly inside task worktrees with `tools.opencode.session.create`. `engineer-worker`, `engineer-refactor`, `security-blue`, and `security-red` allow `subagent` for `operator` for routed mechanical checks. Specialists report back and coordinate across sessions with `tools.opencode.session.prompt`. Engineers commit on the task branch and delete any checkpoint automation before handback. They also move their session to `mainDirectory`, the main checkout directory named at dispatch or resolved from the trunk worktree. The Fleet Manager confirms the session is idle in `mainDirectory` through the `session` readback before it removes the worktree. It sends the specialist no notice during teardown. A steered `session.move` return does not confirm the move, so removal waits for the readback. The board lock is removed on success and failure. Canvas panes and automations live in agent sessions, not in the tool. Each Fleet Manager scopes its code watchdog automation (`fleet-board-poll-<initiative>`) to detect both board changes and stalled claims (`dash.stalled`).

## 7. Failure modes

| Failure | How it surfaces | Recovery |
| --- | --- | --- |
| Profile is missing or malformed | `validate` marks the profile section invalid with the profile path or JSONC message | Fix the profile and validate again. |
| A source path is missing | The profile section reports the path index and source path | Restore the file or correct the profile. |
| A board file has an unknown key or bad state | `validate` returns a problem naming the file and field | Fix the file. |
| A task has a missing dependency or cycle | `validate` and readiness report the missing id or cycle path | Fix the graph. |
| A quality id is unknown or conflicts across levels | Quality validation returns the skill and conflict | Correct the quality block or ancestor. |
| A done item still depends on open work | Validation reports the terminal-integrity problem | Complete or change the dependency. |
| Render finds an unowned role file | `render` rejects the whole write and names the path | Move or remove the user-owned file, then render again. |
| A write is denied | The tool returns `Tool.Error` from the permission assertion | Ask for permission or adjust the rule. |
| A linked worktree calls `add` or `edit` | The action rejects because board mutations require the canonical checkout | Run the mutation from the main checkout. |

## 8. Evidence

```sh
bun test test/fleet
# 53 pass, 0 fail
```

```sh
bun run docs.check -- docs/features/fleet.md
# docs check: 1 page(s) pass frontmatter, headings, gap tables, mermaid, links, references, citations, length, and prose
```

The tests reject invalid keys and states. They check deterministic effective quality unions and conflicts. They prove readiness flips when a dependency changes. They also cover terminal integrity, byte-identical render output, unowned file refusal, permission denial, and linked worktree write refusal. They pin dashboard rollups for ready, blocked, and degraded boards.

## 9. Gaps and friction

None measured. Gate rules are a later slice. They are listed as partial scope, not as a measured gap. The GitHub Projects adapter is a later union variant of `board.backend`.

The adapter follows the `github-projects` skill. It maps each initiative, epic, and task to one issue. It links epics as sub-issues of initiatives and tasks as sub-issues of epics. It records item dependencies as blocked-by links. Completion runs through `tools.spectre.pr` with `closes: [<task-number>]` on the pull request. GitHub honors the closing keyword only on a merge to the default branch. A repository workflow on `issues: [closed]` then closes each parent whose sub-issues are all closed as completed. Spectre makes no separate close calls on parents. It reads the states back with `tools.spectre.issues` and reports the GitHub result.

## 10. References

- **Entry points:** `tools/definitions/fleet/index.ts:8`, `skills/definitions/fleet-setup/index.ts:4`
- **Internals:** `tools/definitions/fleet/contract.ts:1`, `tools/definitions/fleet/board.ts:2`, `tools/definitions/fleet/quality.ts:1`, `tools/definitions/fleet/readiness.ts:1`, `tools/definitions/fleet/dashboard.ts:1`, `tools/definitions/fleet/profile.ts:1`, `tools/definitions/fleet/render.ts:1`, `tools/definitions/fleet/layout.ts:1`, `tools/definitions/fleet/store.ts:1`
- **Tests:** `test/fleet/model.test.ts`, `test/fleet/quality-readiness.test.ts`, `test/fleet/profile.test.ts`, `test/fleet/render.test.ts`, `test/fleet/layout.test.ts`, `test/fleet/tool.test.ts`, `test/fleet/dashboard.test.ts`
- **Upstream:** `@opencode/plugin` `v2.6.7` `packages/plugin/src/effect/tool.ts:64`, `packages/plugin/src/effect/plugin.ts:30`, `packages/schema/src/location.ts:25`, `packages/plugin/src/effect/permission.ts:32`, `packages/core/src/config/plugin/agent.ts:22-25`
- **Related:** [Tool registration](./tools-system.md), [Skill registration](./skills-system.md), [Skill catalog](./skill-catalog.md), [Stack profile](./stack-profile.md), [Agent registry](./agent-registry.md)
