# Plugin shape details

## Resolution

Resolution has two paths. `.opencode/plugins/<name>/` loads automatically (`plugins/index.mdx`, Load). A configured local path must name a directory. OpenCode skips a configured `./plugin/local.ts` file with a warning (`plugins/migrate-v1.mdx`). A local directory with `package.json` `name` and `exports` resolves through them. Without them it uses file names at its root: `server` (else `index`), `tui`, and `rpc`. Each carries a `.ts`, `.tsx`, or `.js` extension (`plugins/index.mdx`, Load). The exports map at the tag has two groups. The core entries are `.`, `./effect`, `./host`, `./runtime`, and `./tui`. The GUI entries are Psychoscript authoring files under `./gui-experimental/*`. They ship `tsconfig.json`, `plugin.schema.json`, `opencode.d.ts`, and `types/*`, replacing the old `./gui*` Electron exports (`packages/plugin/package.json`, #70590). It carries no explicit `./rpc` entry, so that name resolves only through the `./*` fallback to `src/*.ts` (`packages/plugin/package.json`). A local directory without `name` and `exports` probes `server` else `index`, then `tui`, then `rpc`. It also probes Psychoscript `plugin.toml` or legacy `gui-experimental.cjs`/`.js` (`packages/plugin/src/host.ts`). Local discovery is `.opencode/plugins/` (plural). Since 2.4.5 the global config directory is also a discovery root, so `~/.config/opencode/.opencode/plugins/<name>/` loads (`packages/core/src/config/discovery.ts`, `packages/core/src/config/plugin/source.ts`, #68342). A TUI-only package belongs in `cli.json`, and the desktop app loads GUI parts from the global config (`plugins/index.mdx`, Load).

## The Promise API

The root import is the Promise form. `Plugin.define({ id, setup })` takes a `setup(ctx)` that returns `void` or a cleanup.

- `transform`, `hook`, `reload`, and `list` return Promises.
- `transform` returns `Promise<Registration>`, and `dispose()` returns `Promise<void>` (`packages/plugin/src/promise/{plugin,registration}.ts`).
- A tool's `execute` returns `Promise<Result>`. Its context adds `signal: AbortSignal` (`packages/plugin/src/promise/tool.ts`).
- `ctx.event.subscribe` returns an `AsyncIterable`, not a `Stream` (`packages/plugin/src/promise/adapter.ts`). The Effect form is `@opencode/plugin/effect`.
