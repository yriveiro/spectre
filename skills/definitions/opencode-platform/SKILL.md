# OpenCode platform

## What this is

The host contract that Spectre code targets, at OpenCode 2.6.7. Read it before you write a plugin `effect`. Read it before any `ctx.*` call, hook, tool, command, agent, skill, MCP transform, session prompt, or RPC method. Every fact in this skill and its references comes from the tag `v2.6.7` of `anomalyco/opencode`, not from the `dev` checkout. A doc path is relative to `services/site/src/docs/content/build/`. A source path keeps its `packages/` prefix. Where a doc page and the tag disagree, this skill follows the tag and names the stale page.

## The plugin shape

`Plugin.define({ id, effect })` takes a `Plugin`: `{ readonly id: string; readonly effect: (context: Context) => Effect.Effect<void, never, R> }`, and `R` defaults to `Scope.Scope` (`packages/plugin/src/effect/plugin.ts`). The `effect` runs when the plugin loads. Its scope closes when the plugin reloads or unloads. That release takes the registrations, the scoped fibers, and the finalizers together (`plugins/effect.mdx`, Lifecycle). Send background work through `Effect.forkScoped`. A plain fork escapes that cleanup.

```ts
import { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";

export default Plugin.define({
  id: "spectre",
  effect: (ctx) =>
    Effect.gen(function* () {
      yield* Effect.logInfo("loaded", { version: ctx.app.version });
    }),
});
```

`effect` is a peer dependency plus a dev pin. `@opencode/plugin` is a runtime dependency (`plugins/effect.mdx`, Publish). OpenCode redirects `effect`, every public `effect/*` subpath, and `@opencode/plugin` plus every public `@opencode/plugin/*` subpath to the host's runtime instances. The redirect covers imports from the plugin's own `node_modules` too, so fibers, loggers, and `Schema` parsers share one copy (`plugins/effect.mdx`, Publish). The doc page prints `effect@4.0.1`. The tag's catalog pins `4.1.0`, and that is the build the host ships (`package.json` at `v2.6.7` → `workspaces.catalog.effect`).

## The rules that bite

- **The redirect is not optional.** `effect` and `@opencode/plugin` always resolve to the host's copy, including from the plugin's `node_modules`. A plugin built against another Effect major receives the host's copy and is unsupported. A private `effect/internal` import fails to load with an error that names the path (`plugins/effect.mdx`, Publish).
- **Never bundle `effect`.** Mark `effect` and `effect/*` external when you build (`plugins/effect.mdx`, Publish).
- **The transform callback is synchronous.** A returned Effect or Promise is the mistake the type prevents (`plugins/effect.mdx`, Tools).
- **The tool snapshot is per model request.** `reload` and `dispose` do not reach a request already in flight (`plugins/effect.mdx`, Tools).
- **`reload` replays transforms. It does not rerun the effect.** Registration order keeps its place, and data the callback captured does not refresh (`plugins/effect.mdx`, Tools).
- **The context has no Core services.** Anything that needs one goes through a domain operation or the server API (`plugins/effect.mdx`, Context).
- **Code mode is the default.** A tool with no `codemode` option never reaches the native tool list. Set `codemode: false` to be called directly (`packages/core/src/tool.ts`).
- **An unpinned Code Mode tool is found with `search`, not listed inline.** Since 2.4.5 the catalog shows every namespace and only pinned signatures; pinning is a deliberate token spend (`packages/core/src/codemode/catalog.ts`).
- **`execute.after` sees a normalized error.** Since 2.4.4 a hook that replaces `event.error` with a plain object is normalized to `Tool.Error`, and a permission denial keeps its reason (`packages/core/src/tool.ts`; #67223, #67098).
- **`ctx.location` is where the plugin loaded.** It is not where every session or event lives, so read the session data when that distinction matters (`plugins/migrate-v1.mdx`).

`node_modules/@opencode/*` ships compiled `dist/` files only, and fresh worktrees hold no `node_modules` before `bun install`. Read every `packages/*` source path from the `opencode-gh` reference repository via `git -C <ref-path> show v2.6.7:<path>`.

## References

Read only the reference the task needs. Each row names its file and the moment to open it.

| File | Read it when |
| --- | --- |
| `references/plugin-shape.md` | You need plugin resolution, local discovery, the exports map, or the Promise API. |
| `references/context.md` | You call a `ctx.*` domain or need the domain table, the context corrections, or the artifact provider shape at 2.4.6. |
| `references/tui.md` | You touch a TUI plugin, its context, a markdown renderer, or a theme field. |
| `references/hooks.md` | You register a session, shell, or tool hook, or need its event and mutable-field shapes. |
| `references/tools.md` | You define or update a tool, set `codemode` or `freeform`, build a `Tool.Error`, or reason about snapshots, names, or Code Mode catalog behavior. |
| `references/editors.md` | You use the command, agent, skill, or MCP transforms, or a session prompt, form, or instruction operation. |
| `references/api.md` | You need the HTTP route families or the client and SDK export lists. |
| `references/lookup-table.md` | You know the question and need the file at the tag to read next. |
