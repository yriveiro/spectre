---
feature: commands
title: Command registry and promptCommand
description: Register seven prompt-backed slash commands that append typed text to a prompt body.
status: built
owner: commands/index.ts, commands/definition.ts, commands/definitions/*/index.ts, commands/definitions/*/prompt.md
opencode: 2.4.5
verified: 2026-12-08
issues: 182
---

# Command registry and promptCommand

> Seven slash commands that hand the session a written procedure, the user's typed text, and the skills the procedure needs.

**What you get**

- A slash command for each recurring job: open a PR, open a worktree, run a goal, align a skill, publish a canvas.
- Typed text arrives intact at the end of the prompt behind a marker line, so the model reads a task instead of guessing one.
- A command can attach its skill and a block of measured state before the model starts work.

## At a glance

| | |
| --- | --- |
| Status | built, seven commands registered, four with dedicated tests |
| OpenCode surface | `ctx.command.transform`, `ctx.session.prompt`, `ctx.session.get` |
| Entry points | `/pr`, `/effect-align`, `/wt`, `/drive`, `/babysit`, `/brain`, `/session-dag` |
| Configuration | none, the prompt file name is fixed to `prompt.md` at `commands/definition.ts:8` |
| Tests | `test/commands/pr.test.ts`, `test/commands/wt.test.ts`, `test/commands/drive.test.ts`, `test/commands/brain.test.ts` |

## 1. Problem

OpenCode runs a slash command as a plugin-supplied value with no argument field. The typed text arrives as free-form prose beside the command name. A user who types `/pr` and a sentence expects both to reach the model as one instruction. A user who types nothing expects no invented instruction at all. Without a shared factory, every command would re-implement that split, and each one would spell the marker line differently. The model would then meet two conventions in one session and trust neither. The same drift applies to two facts a command cannot put in prose. One is the skill set the procedure needs. The other is state that is cheap to measure before the first model call.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Command definition | the `{ name, description, execute }` value OpenCode stores and runs when the user types `/name` |
| Prompt body | the definition folder's `prompt.md`, read from disk on every invocation |
| Spec | the object a definition folder passes to `promptCommand` |
| Context function | an optional async hook that measures the session directory and returns a text block |
| Marker line | the `The user added: ` line that carries whatever the user typed |
| Skills admission | the union of the user's attached skills and the spec's skills, with duplicate ids dropped |

```mermaid Architecture
flowchart LR
  subgraph OpenCode
    palette["command palette"]
    transform["ctx.command.transform"]
    exec["Command.execute"]
    get["ctx.session.get"]
    prompt["ctx.session.prompt"]
  end
  subgraph Spectre
    update["commands.update"]
    defs["7 definitions"]
    factory["promptCommand"]
    definition["CommandDefinition"]
    body["prompt.md"]
    contextfn["context function"]
  end
  update -->|"build(ctx)"| defs
  defs -->|"pass(spec)"| factory
  factory -->|"return(definition)"| definition
  definition -->|"add(definition)"| transform
  palette -->|"type /pr"| exec
  exec -->|"execute(invocation)"| definition
  definition -->|"read"| body
  definition -->|"ask(directory)"| get
  get -->|"return location.directory"| definition
  definition -->|"run(directory)"| contextfn
  contextfn -->|"return extra text"| definition
  definition -->|"prompt(text)"| prompt
```

`commands.update` runs once per project instance and builds each definition from the plugin context. Each folder passes a spec to `promptCommand`, and the factory returns the `CommandDefinition` the host stores. `commands.update` adds all seven through one `ctx.command.transform` call, which is the only write Spectre makes to the command registry. When a user types a command, the host runs the stored `execute` closure with the invocation it built. That closure reads `prompt.md` from the folder that owns it, so the body ships beside the code and needs no build step. When the spec names a context function, the closure asks `ctx.session.get` for the session directory and runs the function with it. The function returns a text block or `undefined`, and the closure appends the block after the body. The closure then joins the typed text behind the marker line and hands the whole string to `ctx.session.prompt`. The host turns that call into a user message in the session, and the model reads one prompt built from four parts: body, context block, marker, typed text.

## 3. How it integrates with OpenCode

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `ctx.command.transform` | one editor callback that adds seven definitions | `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/command.ts` line 24 |
| `CommandDefinition` | `name`, `description`, and an `execute` closure per command | `packages/plugin/src/effect/command.ts` line 14 |
| `CommandInvocation` | read as `sessionID`, `prompt`, `delivery` and forwarded | `packages/plugin/src/effect/command.ts` line 8 |
| `ctx.session.prompt` | the composed text, merged skills, and the host's delivery | `packages/client/src/effect/api/api.ts` line 213 |
| `ctx.session.get` | `session.location.directory` for the context function | `packages/plugin/src/effect/session.ts` line 226 |
| registration store | `editor.set(name, definition)`, last write wins | `packages/core/src/command.ts` line 66 |
| invocation build | `{ sessionID, prompt, delivery }` with delivery defaulting to `steer` | `packages/core/src/session/command.ts` line 26 |

OpenCode owns the registry, the palette entry, and the delivery of the composed text. Spectre supplies values only, and each one is typed against the host `CommandDefinition`, so a misspelled field fails typecheck.

Registration order settles two behaviours. `commands.update` runs last in the plugin effect at `index.ts:37`, so every skill a command attaches exists before the session can use it. The host keys commands by name and `add` replaces on collision, so a definition with an existing name wins silently. The seven names differ from the host built-ins `init`, `review` and `goal`. The host registers those three at `packages/core/src/plugin/command.ts` line 29 and `packages/core/src/plugin/goal.ts` line 351.

The host keeps its own argument convention for built-in markdown commands, `$ARGUMENTS`, at `packages/core/src/plugin/command.ts` line 100. That helper is private to that plugin, and `CommandDefinition` exposes no argument field to a plugin. Spectre therefore uses the marker line and reads it back in prose. Spectre does not replace `$ARGUMENTS`, and it never passes a command name to `$ARGUMENTS`.

## 4. Using it

| Command | Type this | The session receives |
| --- | --- | --- |
| `/pr` | `/pr keep the sharding change out` | the PR prompt, a `<pr-preflight>` block, and the typed constraint |
| `/wt` | `/wt feature-001` | the worktree prompt and the name as the marker token |
| `/drive` | `/drive make the queue pass` | the autonomous-run prompt and the objective |
| `/babysit` | `/babysit 412 413` | the babysit prompt and the PR numbers |
| `/brain` | `/brain 01a1e50e` | the brain prompt and a focus prefix |
| `/session-dag` | `/session-dag ses_abc` | the canvas prompt and a session id |
| `/effect-align` | `/effect-align` | the alignment procedure, with no typed text |

The happy path is `/pr`. Type the command and one sentence of context. The command delivers the PR prompt with a preflight block that names the branch, base, forge, signing setting and working-tree status. The model reads that block and skips the discovery commands it would otherwise run.

The one variation that matters is the bare command. Type `/pr` alone and the marker line is absent, so the body reaches the model unchanged. Each prompt is written for that case. `/wt` asks for a name and stops, and `/drive` asks what the run is for and stops. Whitespace alone counts as bare, so a stray space does not become an instruction.

## 5. Contract

### `promptCommand`

- **Kind:** factory, returns a `CommandDefinition` the host stores
- **Signature:** `(ctx: Pick<Plugin.Context, "session">, directory: string, spec: { name: string; description: string; skills?: ReadonlyArray<Skill.ID>; context?: (sessionDirectory: string) => Promise<string | undefined> }) => CommandDefinition`
- **Parameters / properties:**

| Name | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `ctx` | `Pick<Plugin.Context, "session">` | yes | none | the plugin context, used only for `session.get` and `session.prompt` |
| `directory` | `string` | yes | none | the folder holding `prompt.md`, passed as `import.meta.dir` |
| `spec.name` | `string` | yes | none | the command name the palette resolves |
| `spec.description` | `string` | yes | none | the palette subtitle |
| `spec.skills` | `ReadonlyArray<Skill.ID>` | no | `undefined` | skill ids to admit beside the user's own |
| `spec.context` | `(sessionDirectory: string) => Promise<string \| undefined>` | no | `undefined` | measures the directory, returns a block or `undefined` |

- **Returns / effects:** a `CommandDefinition` whose `execute` reads the body, appends the context block, appends `The user added: <text>` when the text is not blank, merges the skills, and calls `ctx.session.prompt` once with the host `delivery`. It returns `Effect<void>`, so the command delivers a message and produces no value.
- **Errors:** the body read uses `Effect.orDie` at `commands/definition.ts:38`, so a missing `prompt.md` dies with `Cannot read the /<name> prompt at prompt.md: ...` and the defect leaves the typed error channel. A context function that rejects also becomes a defect at `commands/definition.ts:46`.

### `mergeSkills`

- **Kind:** module-local helper in `commands/definition.ts`, reached only through `promptCommand`
- **Signature:** `(existing: ReadonlyArray<{ readonly id: Skill.ID }> | undefined, extra: ReadonlyArray<Skill.ID> | undefined) => ReadonlyArray<{ readonly id: Skill.ID }> | undefined`
- **Parameters / properties:** `existing` is the user's attachment list, `extra` is the spec's ids. The helper returns `existing` untouched when `extra` is absent or empty.
- **Returns / effects:** the user's skills in order, then each spec id that is not already present. It never mutates either input.
- **Errors:** none. It allocates a new array only when it adds an id.

### `/pr`

- **Kind:** command
- **Signature:** `export const pr = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "pr", description: "open a pull request for this branch", skills: [Skill.ID.make("playbook-opening-a-pr")], context: collectPreflight })` at `commands/definitions/pr/index.ts:5`
- **Parameters / properties:** `name: "pr"`, `skills: ["playbook-opening-a-pr"]`, `context: collectPreflight`, and no other spec field. Typed text is optional and lands behind the marker.
- **Returns / effects:** one `ctx.session.prompt` call. When the session directory resolves, the text carries a `<pr-preflight>` block between body and marker. The block names directory, branch, main-worktree, base, forge, gpgsign, ripwire, status, commits ahead, and both diff stats.
- **Errors:** the preflight returns `undefined` when `git rev-parse` fails at `commands/definitions/pr/preflight.ts:73`, and the command still delivers the body. Each git call has a 2.5 s cap at `commands/definitions/pr/preflight.ts:1`.

### `/effect-align`

- **Kind:** command
- **Signature:** `export const effectAlign = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "effect-align", description: "re-align effect-best-practices with the installed Effect version" })` at `commands/definitions/effect-align/index.ts:13`
- **Parameters / properties:** `name: "effect-align"`, no skills, no context function. Typed text is unused by the prompt.
- **Returns / effects:** one `ctx.session.prompt` call carrying a five-step procedure that ends with a deliberate red test run at `commands/definitions/effect-align/prompt.md:71`.
- **Errors:** only the body read. The stamp the procedure moves is gated by `test/skills/effect-version.test.ts`, and no code path in this command runs that test.

### `/wt`

- **Kind:** command
- **Signature:** `export const wt = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "wt", description: "open a worktree for a named unit of work, and move this session into it" })` at `commands/definitions/wt/index.ts:16`
- **Parameters / properties:** `name: "wt"`, no skills, no context function. The first token of the typed text is the worktree name, read from the marker at `commands/definitions/wt/prompt.md:7`.
- **Returns / effects:** one `ctx.session.prompt` call. The prompt tells the model to call `tools.spectre.worktrees({ action: "start", name })` once, and a bare `/wt` asks for a name and stops.
- **Errors:** none of its own. Refusals come from `tools.spectre.worktrees`, and the prompt defers to the playbook for every status except `opened`.

### `/drive`

- **Kind:** command
- **Signature:** `export const drive = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "drive", description: "drive one task to its exit predicate under the built-in goal loop" })` at `commands/definitions/drive/index.ts:13`
- **Parameters / properties:** `name: "drive"`, no skills, no context function. All typed text after the marker is the objective at `commands/definitions/drive/prompt.md:7`.
- **Returns / effects:** one `ctx.session.prompt` call. The prompt arms the host goal loop through `tools.spectre.goal` and forbids typing `/goal` directly at `commands/definitions/drive/prompt.md:39`.
- **Errors:** none of its own. `tools.spectre.goal` reports `rejected` and `failed` with a `problems` list, and the prompt names the handling for each.

### `/babysit`

- **Kind:** command
- **Signature:** `export const babysit = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "babysit", description: "drive a pull-request stack to merge-ready under the built-in goal loop" })` at `commands/definitions/babysit/index.ts:12`
- **Parameters / properties:** `name: "babysit"`, no skills, no context function. Typed text supplies PR numbers and an optional mode at `commands/definitions/babysit/prompt.md:7`.
- **Returns / effects:** one `ctx.session.prompt` call. The prompt reuses the goal loop with a `tools.spectre.stack` verdict as the predicate and never merges at `commands/definitions/babysit/prompt.md:15`.
- **Errors:** none of its own. An empty stack stops the run, and a worktree refusal from `tools.spectre.goal` ends it.

### `/brain`

- **Kind:** command
- **Signature:** `export const brain = (ctx: Pick<Plugin.Context, "session">) => promptCommand(ctx, import.meta.dir, { name: "brain", description: "publish or update the canonical Brain connectome canvas for .spectre/brain", skills: [Skill.ID.make("canvas")], context: summarizeBrain })` at `commands/definitions/brain/index.ts:14`
- **Parameters / properties:** `name: "brain"`, `skills: ["canvas"]`, `context: summarizeBrain`. The first token of typed text is an optional neuron focus at `commands/definitions/brain/prompt.md:6`.
- **Returns / effects:** one `ctx.session.prompt` call. The context block is one line of live counts, `active/total` neurons, synapses, and curation alerts at `commands/definitions/brain/index.ts:11`.
- **Errors:** `summarizeBrain` catches its own failure and returns `undefined` at `commands/definitions/brain/index.ts:8`, so an unreadable brain delivers the prompt without the block.

### `/session-dag`

- **Kind:** command
- **Signature:** `const spec = { name: "session-dag", description: "publish or update an interactive DAG canvas for the current or named session", skills: [Skill.ID.make("canvas")] }` at `commands/definitions/session-dag/index.ts:4`, passed by `sessionDag` at `commands/definitions/session-dag/index.ts:10`
- **Parameters / properties:** `name: "session-dag"`, `skills: ["canvas"]`, no context function. A `ses_...` token in the marker becomes `content.sessionID`, and an `art_...` id switches the call to `action: "update"` at `commands/definitions/session-dag/prompt.md:7`.
- **Returns / effects:** one `ctx.session.prompt` call. The nine-line body asks the model to publish or update a canvas and report the returned `id` and `url`.
- **Errors:** none of its own. A refusal arrives from `tools.spectre.canvas`, and the prompt asks the model to quote `problem` verbatim.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant User
  participant TUI
  participant Host as OpenCode Command
  participant Factory as promptCommand
  participant Body as prompt.md
  participant Ctx as context function
  participant Session as ctx.session
  User->>TUI: types /pr fix the sidecar
  TUI->>Host: SessionCommand.execute({ command, text })
  Host->>Factory: execute({ sessionID, prompt, delivery })
  Factory->>Body: Bun.file(...).text()
  Body-->>Factory: prompt text
  Factory->>Session: get({ sessionID })
  Session-->>Factory: location.directory
  Factory->>Ctx: context(directory)
  Ctx-->>Factory: extra text or undefined
  Factory->>Session: prompt({ text, skills, delivery })
  Session-->>User: user message
```

Registering twice is safe. `commands.update` adds seven definitions by name. The host editor keys them by name at `packages/core/src/command.ts` line 66, so a second run replaces each entry instead of duplicating it.

The body is read at invocation, not at registration. Editing `prompt.md` takes effect on the next use with no reload. Deleting it makes the next invocation die.

The context function runs once per invocation, before any model call, and its result is not cached. The delivery flag is forwarded unchanged from the host invocation, which defaults to `steer` at `packages/core/src/session/command.ts` line 34. Nothing in Spectre retries a command.

## 7. Failure modes

| What breaks | How it surfaces | What recovers |
| --- | --- | --- |
| `prompt.md` is missing | the read dies with `Cannot read the /<name> prompt at prompt.md: ENOENT`, and no prompt reaches the session | ship the file, the next use works |
| the context function rejects | the effect dies at `commands/definition.ts:46` with the rejection reason and no prompt reaches the session | fix the function, or return `undefined` |
| `ctx.session.get` fails | `Effect.result` at `commands/definition.ts:43` yields a failure, the directory stays `""`, and the block is skipped | the prompt delivers without the block |
| the session directory is empty | the `sessionDir !== ""` guard at `commands/definition.ts:45` skips the block | the prompt delivers without the block |
| the typed text is whitespace | `said === ""` at `commands/definition.ts:50` leaves the marker out | nothing, this is the bare-command path |
| the preflight git call fails | `collectPreflight` returns `undefined` before building the block at `commands/definitions/pr/preflight.ts:73` | the prompt delivers without `<pr-preflight>` |
| two definitions share a name | `editor.set` at `packages/core/src/command.ts` line 66 replaces the earlier value with no error | remove one, the last registration wins |

## 8. Evidence

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/feature-docs
bun test test/commands
# 27 pass, 0 fail, 65 expect() calls
# INFO: Registered commands { commands: [ "/pr", "/effect-align", "/wt", "/drive", "/babysit", "/brain", "/session-dag" ] }

bun run ~/.local/share/spectre/feature-docs/swarms/docs/commands/probe.ts
# A bare no session.get: delivered=1 skills=playbook-opening-a-pr delivery=queue block=false marker=false
# B whitespace only: delivered=1 skills=playbook-opening-a-pr delivery=queue block=false marker=false
# C typed text: delivered=1 skills=playbook-opening-a-pr delivery=queue block=false marker=true
# C typed text: tail="\",\n});\n```\n\n\nThe user added: keep sharding out"
# D empty directory: delivered=1 skills=playbook-opening-a-pr delivery=queue block=false marker=false
# E session.get fails: delivered=1 skills=playbook-opening-a-pr delivery=queue block=false marker=false
# F throwing context: threw kaboom
# G brain no session.get: delivered=1 skills=canvas delivery=queue block=false marker=true
# H resolvable directory: delivered=1 skills=playbook-opening-a-pr delivery=queue block=true marker=false
# H resolvable directory: tail="2 insertions(+), 1 deletion(-)\n</pr-preflight>"

bun run ~/.local/share/spectre/feature-docs/swarms/docs/commands/merge-probe.ts
# none in prompt: [{"id":"canvas"}]
# same id in both: [{"id":"canvas"}]
# different id in prompt: [{"id":"effect-best-practices"},{"id":"canvas"}]

bun run ~/.local/share/spectre/feature-docs/swarms/docs/commands/missing-probe.ts
# rejected: Cannot read the /ghost prompt at prompt.md: Error: ENOENT: no such file or directory

bun run ~/.local/share/spectre/feature-docs/swarms/docs/commands/register-probe.ts
# after one update: 7 babysit,brain,drive,effect-align,pr,session-dag,wt
# after two updates: 7 babysit,brain,drive,effect-align,pr,session-dag,wt

bun -e 'import { render } from "pele"; const page = await Bun.file("docs/features/commands.md").text(); const fences = [...page.matchAll(/```mermaid [A-Za-z]+\n([\s\S]*?)```/g)].map((m) => m[1]); for (const fence of fences) console.log(`svg=${render(fence).svg.length} chars`);'
# svg=10491 chars
# svg=8994 chars
```

```sh
cd /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev
git show v2.4.5:packages/plugin/src/effect/command.ts | sed -n '14,18p'
# export interface CommandDefinition {
#   readonly name: string
#   readonly description?: string
#   readonly execute: (input: CommandInvocation) => Effect.Effect<void, unknown>
# }
git show v2.4.5:packages/core/src/command.ts | sed -n '66p'
#         add: (definition) => editor.set(definition.name, definition),
git show v2.4.5:packages/core/src/session/command.ts | sed -n '26,34p'
#       invocation: {
#         sessionID: input.session.id,
#         prompt: {
#           text: input.text,
#           files: input.files,
#           agents: input.agents,
#           skills: input.skills,
#         },
#         delivery: input.delivery ?? "steer",
```

The tool runtime is not reachable from a plugin context at the pin. `ToolDomain` exposes `transform`, `reload`, `list` and `hook` and no call surface at `packages/plugin/src/effect/tool.ts` line 63, so a command cannot run `tools.spectre.pr` itself. The `tools.spectre.*` calls in every prompt are the model's work, and the probe log above covers only the text a command composes.

One claim is unprobed. The palette rendering of these seven entries depends on the TUI client, which this page did not drive. The registration log proves the host received seven names.

## 9. Gaps and friction

| Gap | Evidence | Issue |
| --- | --- | --- |
| `/pr` reads the branch, base, status and worktree list with `Bun.spawn git`, although `ctx.vcs.get`, `ctx.vcs.base`, `ctx.vcs.status` and `ctx.worktree.list` expose those facts at the pin | `commands/definitions/pr/preflight.ts:70-79` against `packages/plugin/src/effect/vcs.ts` line 38 and `packages/plugin/src/effect/worktree.ts` line 18 | #182 |
| the context hook is typed `(directory: string) => Promise<string \| undefined>`, so a context function reaches a host service only by closing over `ctx` in the factory | `commands/definition.ts:28` and the single argument at `commands/definitions/pr/index.ts:10` | #182 |

Both rows come from the primitive check. A host query exists for the job, and the Spectre type that would reach it carries only a path. Two facts in the same block stay outside the host contract. The git adapter reports no remote URL and no `commit.gpgsign`, so those two lines need their own source at the pin.

Registration and permission pass. A command registers through the host transform, and it refuses nothing of its own, so the refusal lives in the tool each prompt names. The schema and suspend checks do not apply: a command decodes no input and runs no durable mutation.

## 10. References

- **Entry points:** `commands/index.ts:13`, `commands/definition.ts:21`
- **Internals:** `commands/definition.ts:10`, `commands/definition.ts:33`, `commands/definitions/pr/preflight.ts:68`, `commands/definitions/brain/index.ts:6`
- **Tests:** `test/commands/pr.test.ts`, `test/commands/wt.test.ts`, `test/commands/drive.test.ts`, `test/commands/brain.test.ts`
- **Upstream:** `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/command.ts` line 8 and line 24, `packages/core/src/session/command.ts` line 11, `packages/core/src/command.ts` line 62, `packages/schema/src/prompt-input.ts` line 28, `packages/schema/src/session-inbox.ts` line 11
- **Related:** [ARCHITECTURE.md](../ARCHITECTURE.md), [TEMPLATE.md](../TEMPLATE.md)
