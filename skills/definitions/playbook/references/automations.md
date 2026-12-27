# Automation wake contract

Playbooks that wait, repeat, or wake a session use this contract. Read it before you call `tools.automation.create`, `update`, `pause`, or `delete`.

## Choose the wake

| Need | Native mechanism | Why |
| --- | --- | --- |
| React inside a running process to session or tool events | Plugin hook or `ctx.event.subscribe` | In-process and typed, with no model wake |
| Wait on CI, a merge, or a review while a goal is armed | Background `shell` plus the goal loop | The goal re-enters the session when the shell ends |
| Wait on that event with no goal | Automation with a code check | No model call per tick, and `done` stops the watch |
| Recurring audit or programme cadence | Automation with a code gate, then a standalone prompt | Time-based re-entry outside a conversation, and idle ticks stay cheap |
| One-off reminder or later check | Automation with `at` | Fires once, then expires or gets deleted |
| React to a connected MCP server push event | Automation with `event` | Only when the server advertises push delivery |
| Enforce a rule on every task | Push trigger line or playbook phase | Never an automation |

## Host surface

`trigger` is `at`, `every`, `cron`, or `event`. `action` is `prompt`, `code`, or `shell`. A code action gets `input = { state, now, runs, args, event? }`.

## The rules

- **Keep the workflow in files.** The state file or programme store holds the objective, queue, and progress. The automation is the cadence, not the runner.
- **Use a goal first when one is armed.** Under a goal, wait with a background `shell`, because the goal wakes the session. Use an automation for waits with no goal, recurring audits, and later checks.
- **Make a prompt stand alone.** The automation has no conversation around it. Name the state file, playbook, action, and stop condition in the prompt.
- **Gate with code before the prompt.** A code action runs with no model call. Read the cheap state, stay quiet when nothing changed, return `{ send: { prompt } }` only when work exists, and return `{ done: true }` to stop a finished watch.
- **Keep the watcher cursor in `state`.** Return `{ state }` from the code action and compare `input.state` on the next run. Keep durable workflow state in `.spectre/` files or the programme store.
- **Bound every automation.** Set `expires`. `tools.automation.list` shows the id and next run. Pause on a hold, and delete on stand-down. `playbook-session-pickup` reads armed automations, and `playbook-pause-safely` pauses or deletes them before its commit.
- **Use event triggers only with a push source.** Set `trigger: { type: "event" }` only when a connected MCP server advertises push delivery. Keep the polling action as the fallback.
- **Keep automations out of principles and one-turn work.** A principle fires per task, and a task that finishes now needs no wake.
- **Respect the host bounds.** Due runs need `opencode serve` up and the project's `automations` setting on. Code actions cannot call `automation.*` or `session.move`, their return caps at 32 KiB, and permissions run unattended after approval at creation. Without automations, name the event in the state file and stop.
