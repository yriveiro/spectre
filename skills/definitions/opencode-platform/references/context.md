# Context, by domain

One row per domain of the `Context` interface. An **editor** registers a synchronous `transform` and a `reload`. **Read** is a plain query, **hook** registers a callback, and **stream** hands back an Effect `Stream` (`packages/plugin/src/effect/plugin.ts`).

| Domain | The operation that matters | Kind | Source |
| --- | --- | --- | --- |
| `app` | `ctx.app.version`, `.name`, `.channel` | read | `packages/plugin/src/app.ts` |
| `location` | `ctx.location.directory`, `.project.id`, `.project.canonical` | read | `packages/schema/src/location.ts` |
| `options` | the `options` object from `opencode.json(c)`, with untyped values | read | `packages/plugin/src/options.ts` |
| `agent` | `list`, `get`, `transform`, `reload` | editor | `packages/plugin/src/effect/agent.ts` |
| `aisdk` | `hook("sdk")` and `hook("language")` to swap the AI SDK model | hook | `packages/plugin/src/effect/aisdk.ts` |
| `command` | `list`, add-only `transform`, `reload` | editor | `packages/plugin/src/effect/command.ts` |
| `credential` | `activate` | write | `packages/plugin/src/effect/plugin.ts` |
| `event` | `subscribe({ types })`, which returns a `Stream` | stream | `packages/plugin/src/effect/event.ts` |
| `experimental` | `terminal.read`, `generate` (`text`, `image`, `decisions`, `transcription`, omits `video` and `speech`), `artifact.transform`, `automation` (`create`, `list`, `delete`), `push` (`hook("send")`, `send`, `clear`) | mixed | `packages/plugin/src/effect/{plugin,artifact,push}.ts` |
| `generate` (deprecated) | `text` only; use `experimental.generate.text` | read | `packages/plugin/src/effect/plugin.ts` |
| `integration` | the API minus deprecated `wellknown`, `transform`, `reload`, and `connection.active`/`resolve`/`status` | editor | `packages/plugin/src/effect/integration.ts` |
| `mcp` | `list`, `transform`, `reload` | editor | `packages/plugin/src/effect/mcp.ts` |
| `model` | `list` (chat models by default), `default`, `transform`, `reload` | editor | `packages/plugin/src/effect/model.ts` |
| `permission` | `list`, `get`, `reply`, `hook("evaluate")`, `assert` | editor | `packages/plugin/src/effect/permission.ts` |
| `plugin` | `list` only | read | `packages/plugin/src/effect/plugin.ts` |
| `provider` | `list`, `get`, `transform`, `reload` | editor | `packages/plugin/src/effect/provider.ts` |
| `reference` | `list`, `transform`, `reload` (`get` is editor-only) | editor | `packages/plugin/src/effect/reference.ts` |
| `rpc` | `register(definition, handlers)`, then `ctx.rpc(Definition)` | write | `packages/plugin/src/effect/rpc.ts` |
| `session` | the operations in "Sessions and prompts", including `form`, plus `hook` | mixed | `packages/plugin/src/effect/session.ts` |
| `shell` | `hook("create.before")`, and no client method at this tag | hook | `packages/plugin/src/effect/shell.ts` |
| `skill` | `list`, `transform`, `reload` | editor | `packages/plugin/src/effect/skill.ts` |
| `storage` | `get`, `set`, `remove`, `scan`, keyed to the plugin id | read/write | `packages/plugin/src/effect/storage.ts` |
| `tool` | `list`, `transform`, `reload`, `hook` | editor | `packages/plugin/src/effect/tool.ts` |
| `vcs` | the API minus `init`, plus `transform` and `reload` | editor | `packages/plugin/src/effect/vcs.ts` |
| `websearch` | `providers`, `query`, `transform`, `reload` | editor | `packages/plugin/src/effect/websearch.ts` |
| `worktree` | the API, `transform`, `reload` | editor | `packages/plugin/src/effect/worktree.ts` |

The context carries no OpenCode Core service (`plugins/effect.mdx`, Context). Two corrections against that page: its `Context` listing omits `credential` and `experimental.artifact`. The tag declares both (`packages/plugin/src/effect/plugin.ts`).

The artifact provider interface changed at 2.4.6. `ArtifactProviderCreateInput`, `UpdateInput`, and `Result` are gone. `ArtifactFile`, `ArtifactTarget`, `ArtifactPublishInput`, and `ArtifactPublished` replace them. `ArtifactProviderDefinition` carries `audiences` and `defaultAudience`. `Artifact.Content` now carries the required `omitted` map and `source` (`packages/plugin/src/effect/artifact.ts`, `packages/schema/src/artifact.ts`, #68443). A consumer that decodes the whole `Content` shape breaks on the addition. Decode only the fields it uses.
