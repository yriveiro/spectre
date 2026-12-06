# Routing eval: blind slice

Command, lexical arm:

```sh
SPECTRE_ROUTING_PROJECT="$PWD/.spectre/research/evaluation/routing-eval/" \
SPECTRE_ROUTING_PORT=4495 \
bun run eval:routing -- --blind --no-model
```

Command, live arm:

```sh
SPECTRE_ROUTING_PROJECT="$PWD/.spectre/research/evaluation/routing-eval/" \
SPECTRE_ROUTING_PORT=4496 \
SPECTRE_ROUTING_MODEL=opencode-go/deepseek-v4.1-flash#high \
bun run eval:routing -- --blind
```

## Why this directory holds the config

The loader resolves a linked worktree to the main worktree's `spectre.json` unless the local file is dirty. Main's config has no `match` lines, so the eval refuses. This directory is not a git worktree. The eval reads `spectre.json` here and leaves the main config alone.

The config keeps the worktree's seven profiles and JEV judge. It swaps the aliases for three models the live catalogue has: `muse13`, `beam`, `ds41f`.

## Result

| Arm | Hit | Rate | Regret | Regret/row | Abstain | Fired |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `lex:match` | 18/42 | 42.9% | 4.282 | 0.102 | 0 | 7 |
| `jev` | 39/42 | 92.9% | 0.000 | 0.000 | 1 | 0 |
| `model:opencode-go/deepseek-v4.1-flash#high` | 40/42 | 95.2% | 0.000 | 0.000 | 0 | 0 |

50 blind rows, 42 scored, 8 negative. Seven profiles, three allowed models.

## Reading

The lexical arm is not a fallback worth keeping as a routing judge. It misses 24 scored rows and fires on 7 of 8 negatives. The JEV judge and the live model arm both clear the bar, and the live arm is one row better.

Both model arms miss the same two rows:

- "rename that setting everywhere it appears, samples included" → `refactor` expected, `worker` returned.
- "move that helper into the shared folder and update the imports" → `refactor` expected, `worker` returned.

The boundary is real. Both prompts name a decided edit, so `worker` is defensible. The fixture expects `refactor` because the task is a restructure, not a new behaviour. Either the `match` lines need to separate "decided edit" from "restructure" more sharply, or the fixture's label is the thing to revisit. Record it and do not change the label without a second reader.

The JEV arm also abstains on "install everything and tell me whether it comes back clean", where the model arm answers `mechanical`.

Source: `routing-eval.json`.
