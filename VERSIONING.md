# Versioning and Live Verification

On-demand runbook for bumping OpenCode or `effect` pins, verifying package dependencies, and testing a local checkout in OpenCode.

## Reading OpenCode source at the target tag

The `opencode-gh` reference tracks `dev`, which is not the version Spectre ships against. Check every path and line at the target tag:

```sh
git ls-tree -r --name-only v<version> | grep <path>
git show v<version>:<path>
git grep <pattern> v<version> -- <path>
```

Find the latest published OpenCode CLI version from npm before a bump:

```sh
curl -s https://registry.npmjs.org/@opencode/cli | grep -o '"latest":"[^"]*"'
```

## Version pins in `package.json`

- `engines.opencode` documents the minimum floor (`>=2.6.7`). Neither npm nor OpenCode enforces it. The plugin reads the value at load, compares `ctx.app.version` with it, and logs a named warning when the host is older. Registration continues, so an older host can fail later at an import the package needs.
- `@opencode/ai`, `@opencode/plugin`, and `@opencode/schema` are exact runtime pins. `@opencode/schema` matches `@opencode/plugin` so branded types such as `AbsolutePath` never split across two copies.
- `@opencode/client`, `@opencode/codemode`, and `@opencode/theme` are exact dev pins. `@opencode/theme` is also an optional peer (`>=2.6.7`).
- `effect` is a `^4.0.0` peer dependency plus an exact dev pin (`4.1.0`) matching OpenCode's catalog at the target tag. OpenCode redirects `effect` and `@opencode/plugin` to its own runtime and refuses a plugin-local copy (`packages/plugin/src/runtime.ts`, `ensurePluginRuntime`).
- `d3` uses a `^7.9.2` caret because it is a bundled page asset rather than a host contract. Run `bun run d3.check` to check for updates.

Compare the installed `effect` build against OpenCode's workspace catalog at the target tag:

```sh
bun -p 'require("./node_modules/effect/package.json").version'
git -C <opencode-gh> show v<version>:package.json \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["workspaces"]["catalog"]["effect"])'
```

After moving an OpenCode version pin, confirm no old version string remains:

```sh
grep -rn '<old-version>' --include='*.json' --include='*.md' --include='*.ts' . \
  | grep -v node_modules
```

`test/opencode-version.test.ts` holds every default the build cannot derive to the pin. `scripts/citations.ts` and `eval/container/image.ts` read the version through `scripts/host-version.ts`, and the `Makefile` extracts it with `sed` at parse time. The `Dockerfile` `ARG` default and the CI clone branch stay literal, and the test compares them to the manifest and to `make print-opencode-version`. A partial bump fails on the file that was missed.

The lock records the bytes of every OpenCode line citation at the pin. After the bump, `bun run docs.citations` reports each citation as `moved to <path>:<line>`, `changed`, `missing`, or `stale`. Re-anchor the pages from those verdicts, then run `bun run docs.citations --write --accept` to record the new tag and hashes in `docs/citations.lock.json`. Commit the lock with the pages. CI never writes it.

`docs.check` and `bun run docs.citations` resolve the host checkout from `SPECTRE_OPENCODE_REPO`, falling back to a sibling `../opencode` checkout for convenience. When neither resolves to a git checkout, the command prints one line naming the variable and exits 1 before any page check. CI clones `--branch v<version>` into `$RUNNER_TEMP/opencode` and sets the variable (`.github/workflows/check.yml`).

## Aligning `effect-best-practices`

Four files hold `skills/definitions/effect-best-practices/` to the pinned `effect` build:

| File | Role |
| ---- | ---- |
| `skills/definitions/effect-best-practices/verified.ts` | Records the verified `opencode` and `effect` versions |
| `skills/definitions/effect-best-practices/probe.ts` | Compiles every Effect symbol named in the skill body |
| `test/skills/effect-version.test.ts` | Checks the `effect` stamp against `package.json` and `node_modules`, and the `opencode` stamp against every `@opencode/*` pin, `engines.opencode`, and the installed `@opencode/plugin` |
| `skills/definitions/effect-best-practices/watch.ts` | Nudges a session when the pin moves ahead of the stamp |

Run `/effect-align` after an `effect` bump. Keep `probe.ts` in `tsconfig.json`'s `include`. A partial OpenCode bump fails `effect-version.test.ts`. The test names the one `@opencode/*` pin, the engine floor, or the installed `@opencode/plugin` that disagrees with `VERIFIED.opencode`.

## Bun runtime notes

Probe Bun globals by direct property access after a Bun upgrade (`n in Bun` returns `false` for lazily defined members):

```sh
bun -e 'for (const n of ["path","Blob","Glob","sleep"]) console.log(n, typeof Bun[n])'
```

`Bun.path`, `Bun.Blob`, and `Bun.File` do not exist. Use `node:path` for path manipulation and standard Web `Blob` / `File` globals.

`Bun.JSONC.parse` parses comments and trailing commas on Bun `1.4.4`, with two measured limits:

- Its `SyntaxError` reports fixed internal line and column numbers instead of the break location. Report `error.message` without a position.
- It ignores trailing tokens after the first complete JSON value (`Bun.JSONC.parse('{"a":1} {"b":2}')` returns `{ a: 1 }`).

## Verifying a local checkout in OpenCode

1. Remove `"github:yriveiro/spectre"` from `~/.config/opencode/opencode.jsonc`. Setting `OPENCODE_CONFIG_DIR` alone does not unseat the cached install, and the first plugin in boot order wins on duplicate ID.
2. Add the absolute checkout directory to a scratch project's `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/spectre"]
}
```

3. Run `opencode plugin list` twice in that scratch project (the first run in a fresh directory can return empty before the background service picks up config).
4. Prove the plugin `effect` runs by checking startup logs:

```sh
OPENCODE_CONFIG_DIR=/tmp/empty-cfg opencode run --standalone --log-level info --print-logs \
  'reply with the single word: ok'
```

5. For tool changes, prove a `tools.spectre.<name>` call through a Code Mode `execute` program after `bun run check`.

After a tool change merges, refresh the cached install before you test it live: run `opencode plugin update` and restart the TUI. The live runtime runs the cached `github:` copy, so a merged tool stays invisible until the cache refreshes.

If the namespace description names a tool but `execute` returns `Unknown tool`, check the tool's permission label against the calling agent's rules. The host removes a tool from the Code Mode runtime when the rules deny every resource for its label. Keep the label open and gate the mutating action inside the tool instead.

## Verifying Code Mode suspend and resume

`bun run check` typechecks the tool schemas, but it never runs a script in the host sandbox. A syntax, thrown-error, or suspend change in `@opencode/codemode` passes the gate. Run this check after a bump moves the engine.

1. Enable full Code Mode in the scratch project's `opencode.json`. Without the flag a handoff saves no scripts, so a passing run proves nothing:

```json
"experimental": { "full_codemode": true }
```

2. Start the checkout as a managed service, not with `--standalone`. Read the service URL and password from `${XDG_STATE_HOME}/opencode/service.json`. The password is the Basic-auth password (`opencode:<password>`). `OPENCODE_SERVER_PASSWORD` does not replace it for a managed service.

3. Run a plain call and a background call through `execute`. `background: true` returns a `jobID` at once, so the session is idle while the script runs. Its calls must be idempotent or durable for the script to survive the handoff.

4. Trigger the handoff with `POST /api/experimental/persistent-pty/handoff` and a `{}` body. `{"handoff":null}` is a success: no persistent PTY daemon is running, and Code Mode still writes `${XDG_CACHE_HOME}/opencode/codemode/<runID>.snapshot`. `opencode service restart` does not do this, because it calls `Service.stop` without `pty: "handoff"`.

5. Stop the service, then start it again on the same `XDG_DATA_HOME`, `XDG_STATE_HOME`, and `XDG_CACHE_HOME`. The boot resumes the orphaned session and job, spends the snapshot, and delivers the result as a synthetic `<background-result kind="codemode" ...>` message. A reader that keeps only assistant messages misses it. Read `/api/session/:id/message` or listen for that block.

Pass evidence has three parts. The snapshot header names the run and the session. Its `state.durable` holds the JSON `data` that each durable call passes to `wait`. After the restart, the same job reports `state="completed"` with the result.
