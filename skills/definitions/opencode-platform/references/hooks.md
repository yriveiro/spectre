# Hooks

`hook(name, callback)` returns `Effect<Registration, never, Scope>`, so a registration lives as long as the plugin scope. Several plugins may register one hook. OpenCode runs them in plugin order, and later hooks see earlier changes (`plugins/effect.mdx`, Hooks). The callback takes one mutable event and returns `Effect<void>` (`packages/plugin/src/effect/registration.ts`). The failure channel is `never` unless the hook declares otherwise. Only `tool.execute.before` does (`packages/plugin/src/effect/tool.ts`).

OpenCode accepts the optional third argument `{ providerID }` wherever the event carries a `model` field. The session hooks are `context`, `compaction`, `generate`, `title`, `experimental.model.resolve`, `model.request`, `http.request`, `http.response`, `experimental.ws.*`, and `retry`. The `aisdk` `sdk` and `language` hooks accept it too (`packages/plugin/src/effect/registration.ts`, `ModelHooks`).

| Hook | When it runs | What it may change |
| --- | --- | --- |
| `prompt` | on admission of a user prompt, before attachment and skill resolution | `text`, `files`, `agents`, `skills`, `metadata`, `delivery` |
| `context` | the agent loop, including tool-driven continuations | `system`, `messages`, `tools` |
| `compaction` | checkpoint summaries | `messages`, and `result` to skip the model call |
| `generate` | transient `ctx.session.generate` calls | the same request fields as `context` |
| `title` | title generation | `result: string`, which skips the model call |
| `experimental.model.resolve` | as a session resolves a model, before anything is built | `model`, within the same provider |
| `model.request` | once per model request | `baseURL`, `headers` |
| `http.request`, `http.response` | every native provider request | the `Request` and the `Response` |
| `experimental.ws.handshake`, `send`, `receive` | once per model call, then per outbound and inbound `frame` | `url`, `headers`, `frame` |
| `retry` | after OpenCode classifies a failure, before it schedules a retry | `decision` |
| `experimental.step` | before each model step and after a compaction inside a step | `messages` (appends user messages recorded before the step; skips inbox) |
| `experimental.idle` | when model work ends and no input is pending | nothing. It reads `background` (includes `codemode` and `video` kinds) |
| `fork` | after OpenCode copies the history into a fork, before the fork call returns | nothing. It reads the new `sessionID` |

`ctx.experimental.push.hook("send", ...)` is not a session hook. It runs just before a phone notification is sent, and may change `title`, `body`, `attention`, `data`, and `skip`. `ctx.experimental.push.send` and `.clear` send and retract notifications (`packages/plugin/src/effect/push.ts`, new in 2.4.4 with no changelog line).

Three of those rows need more than a cell. `prompt` does not run for synthetic, shell, compaction, or move items. Its edits become the persisted input (`packages/plugin/src/effect/session.ts`, `plugins/server.mdx`, Prompt admission). Native bodies are one-shot streams, so clone a body before you read it (`packages/plugin/src/effect/session.ts`). Since 2.4.4 a `session.http.request` hook may answer the request itself by setting `response`. The provider request is then not sent (`packages/plugin/src/effect/session.ts`, #67635). `decision` is `{ retry: false }` or `{ retry: true, delay }`. Attempt `1` is the first request. A delay of `NaN`, infinity, or a negative number falls back to the computed one (`packages/plugin/src/effect/session.ts`).

The context event carries these fields (`packages/plugin/src/effect/session.ts`):

```ts
interface SessionContext {
  readonly sessionID: Session.ID;
  readonly model: Model.Ref;
  system: Array<SystemPart>;
  messages: Array<SessionRequestMessage>;
  options: Types.DeepMutable<GenerationOptionsFields> & Record<string, unknown>;
  readonly agent: Agent.ID;
  tools: Record<string, { description: string; input: JsonSchema.JsonSchema }>;
}

type SessionRequestMessage = Message & { readonly metadata?: Record<string, unknown> };
```

A message in the `context`, `compaction`, and `generate` events carries the stored message's `metadata`, such as what a `prompt` hook set. It is for reading. OpenCode strips it before the request, so it never reaches the provider (`packages/core/src/session/model-request.ts`, `plugins/effect.mdx`, Sessions). Read per-message state there rather than keeping a second copy keyed by message id.

Since 2.4.6 a message in hook shape exposes provider metadata as `providerMetadata`, the field `@opencode/ai` calls `native`. A hook may set either name. OpenCode keeps both for the next plugin and maps back to `native` before the request (`packages/core/src/session/hook-message.ts`, #68531). A hook that rebuilds messages with `@opencode/ai` constructors therefore keeps the field readable for the plugins after it.

The Effect page lists eleven session hooks. It omits `fork`, `prompt`, `experimental.model.resolve`, and `experimental.idle`, which the tag defines (`plugins/effect.mdx`, `packages/plugin/src/effect/session.ts`). The Promise page documents `fork`, `prompt`, and `experimental.model.resolve` under the same names (`plugins/server.mdx`).

`ctx.shell` has one hook, `"create.before"`. Its event is `{ command, cwd, timeout, shell, env }`, and all five fields are mutable (`packages/plugin/src/effect/shell.ts`).

The tool hooks are `execute.before` and `execute.after` (`packages/plugin/src/effect/tool.ts`). The first may replace `input` or fail with `Tool.Error`. The second may not fail at all:

```ts
interface ToolBefore {
  tool: string;
  readonly sessionID: Session.ID;
  readonly agent: Agent.ID;
  readonly messageID: SessionMessage.ID;
  readonly id: Tool.CallID;
  readonly info?: Tool.Info;
  readonly codemode: boolean;
  input: unknown;
}

type ToolAfter = {
  readonly tool: string;
  readonly sessionID: Session.ID;
  readonly agent: Agent.ID;
  readonly messageID: SessionMessage.ID;
  readonly id: Tool.CallID;
  readonly info?: Tool.Info;
  readonly codemode: boolean;
  readonly input: unknown;
} & ({ readonly status: "completed"; result: Tool.Result } | { readonly status: "error"; error: Tool.Error });
```
