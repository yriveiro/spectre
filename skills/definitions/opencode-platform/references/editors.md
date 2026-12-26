# Editors and sessions

## Commands, agents, skills, MCP

The command transform is add-only. Its executor receives `{ sessionID, prompt, delivery }` and returns `Effect<void, unknown>`. That is enough to forward the invocation into `ctx.session.prompt` (`packages/plugin/src/effect/command.ts`). `session.command({ sessionID, name, ...PromptInput.Prompt, delivery? })` runs a command callback immediately (`packages/protocol/src/groups/session.ts`).

The agent transform edits a mutable draft. It can set the default with `editor.default(id)`, and `undefined` clears it (`packages/plugin/src/effect/agent.ts`). A skill transform adds a full `Skill.Info`: `{ id, name, description?, autoinvoke?, path, content }`. It updates a draft of the same shape, and `reload` replays the transforms (`packages/schema/src/skill.ts`, `packages/plugin/src/effect/skill.ts`).

The MCP editor uses `set` to add or replace a server, `update` to edit one, and `remove` to drop one. Setting `disabled: true` disables it and disconnects it. Setting `disabled: false` enables it and lets OpenCode connect. A call to `reload()` reapplies the transforms and reconciles the servers (`plugins/effect.mdx`, MCP). The editor itself is in `packages/plugin/src/effect/mcp.ts`.

## Sessions and prompts

`SessionDomain` holds `list`, `create`, `get`, `remove`, `switchAgent`, `switchModel`, `prompt`, `generate`, `command`, `compact`, `synthetic`, `interrupt`, `update`, `move`, `context`, and `form`, plus the experimental `wait` and `instructions` (`packages/plugin/src/effect/session.ts`).

- `prompt({ sessionID, text, delivery?, resume? })` durably admits one input and schedules the loop unless `resume` is false. `delivery` is `"steer" | "queue"`, and steer is the default (`packages/protocol/src/groups/session.ts`, `packages/schema/src/session-inbox.ts`).
- `generate({ sessionID, prompt })` returns `{ text, tokens, cost }` from the current context and mutates no history (`packages/protocol/src/groups/session.ts`).
- `synthetic({ sessionID, text, resume? })` admits text that no user sent (`packages/protocol/src/groups/session.ts`).
- `compact({ sessionID, delivery? })` returns the admitted inbox item, not a finished summary. Compaction steers by default, so it runs at the next step boundary and does not wait behind queued prompts (`packages/protocol/src/groups/session.ts`).
- `wait({ sessionID })` waits for the loop to become idle. `context({ sessionID })` returns the messages after the last compaction. `interrupt({ sessionID })` returns `{ interrupted }`, and its `resume` query resumes pending steering and control items; since 2.4.6 the `opencode.session.interrupt` tool is available without the `full_codemode` flag (`packages/core/src/tool/plugin/session-interrupt.ts`, #68976). `move({ directory, delivery? })` moves the session and its children at a delivery boundary, and since 2.4.5 an idle move no longer wakes it (`packages/protocol/src/groups/session.ts`, `packages/core/src/session/move.ts`, #68090). Since 2.4.5 `remove` and `move` cancel the session's pending forms and permission requests (`packages/core/src/location-lifecycle.ts`, `packages/core/src/session/interaction-settlement.ts`, #68080). Since 2.4.4 a prompt, command, skill, or shell call no longer unarchives an archived session. The 2.4.2 protocol descriptions said it did, and the 2.4.5 ones drop the sentence (`packages/protocol/src/groups/session.ts`, #67365).
- `form.list`, `.create`, `.get`, `.reply`, and `.cancel` list, create, read, answer, and drop session forms (`packages/protocol/src/groups/session.ts`, `SessionForm*` operations). The changelog says "answer"; the method is `reply`.
- `instructions.entry.put({ sessionID, key, value })`, `.list`, and `.remove` write durable instruction entries. They render as `<context key="...">` blocks and announce at the next step boundary without queueing a turn (`plugins/effect.mdx`, Sessions, and `packages/protocol/src/groups/session.ts`).
