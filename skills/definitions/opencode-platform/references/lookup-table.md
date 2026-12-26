# Lookup table

| Question | File at the tag | What to read |
| --- | --- | --- |
| What can the context do? | `packages/plugin/src/effect/plugin.ts` | the `Context` interface, then the domain file |
| When does this hook run, and what may it change? | `packages/plugin/src/effect/session.ts` | the `SessionHooks` map and the event interface |
| How does a tool get called, named, and snapshotted? | `packages/schema/src/tool.ts`, `packages/core/src/tool.ts` | `Options`, `Info`, `Context`, then the snapshot code |
| Which route and payload? | `packages/protocol/src/groups/<family>.ts` | the endpoint's `payload`, `success`, and description |
| How does OpenCode find and load a plugin? | `plugins/index.mdx` | Load, and the exports map in `packages/plugin/package.json` |
| How do I publish without breaking the runtime? | `plugins/effect.mdx` | Publish |
| How do I expose an RPC method? | `plugins/effect/rpc.mdx`, `packages/plugin/src/effect/rpc.ts` | Define, Implement, then `RpcDomain` |
| Client or SDK? | `client/index.mdx`, `sdk/index.mdx` | the first paragraph of each |
| How does a phone notification work? | `packages/plugin/src/effect/push.ts` | `PushHooks`, `PushNotification`, and the `send`/`clear` operations |
| How does a session form work? | `packages/protocol/src/groups/session.ts` | the `session.form.*` endpoints and `Form.Info` |
| How do the command, agent, skill, and MCP editors differ? | `packages/plugin/src/effect/{command,agent,skill,mcp}.ts` | the editor interface |
| What changed from V1? | `plugins/migrate-v1.mdx` | the context and hook tables |
