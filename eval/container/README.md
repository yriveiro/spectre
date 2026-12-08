# `eval/container/`

The shared Docker runner for the evals that boot OpenCode in a container.

| File | What it holds |
| ---- | ------------- |
| `image.ts` | `REPO`, `IMAGE`, `ensureImage(build)` — the image is `spectre-eval:2.4.6`, built from `docker/Dockerfile` |
| `start.ts` | `start({ workspace, configDir, pluginDir, mockBaseURL })` returns `Running` with the client, container name, host port, logs and `stop()` |
| `plugin.ts` | `preparePlugin(directory, mode, root = REPO)` copies the publish set into `<directory>/plugin` |
| `index.ts` | re-exports `REPO`, `IMAGE`, `ensureImage`, `Running`, `start`, `preparePlugin` |

The publish set is the `files` list from `package.json` plus `package.json` and
`node_modules`, read from `root`. It excludes `.git`, `.env`, `eval/` and every
file outside that set. Mock mode hardlinks it for the read-only `/plugin` mount.
Live mode copies it because the host server writes there.

`start` mounts three things into the image: the publish set at `/plugin`, the
run's workspace at `/workspace`, and a generated config at
`/root/.config/opencode/opencode.json`. The config points a mock provider at the
host, so no credential enters the container. `stop()` removes the container.

## `eval:contract`

```sh
bun run eval:contract -- --worktree=.
bun run eval:contract -- --worktree=../feature --build
bun run eval:contract -- --keep
```

The contract prepares the worktree's publish set, boots the image with the
`correction` fixture's mock provider, and creates one session — no prompt. It
waits up to 30 seconds for the `Registered skills` log line, parses the
Go-quoted list, and compares it with the folders under
`<worktree>/skills/definitions/`. It prints the worktree HEAD and a hash of
`git status --porcelain`, then exits 1 on a finding or a missing line.

`--worktree` defaults to this repository. `--build` rebuilds the image first.
`--keep` leaves the container and run directory in place for inspection and
stops the host mock. Without `--keep`, the tool stops the container and mock and
removes the run directory.
