# Features

Notes for things we design now and build later. Each file is a requirements
document: what the feature must do, the platform facts it relies on with a source
for each, and what is still open. It is not a log of how we reached the design.

The reference documentation for shipped features lives in
[docs/features](../docs/features/). The files here record decisions and open work.

| File | Status | In one line |
| ---- | ------ | ----------- |
| [model-routing.md](./model-routing.md) | built | A `spectre.json` file (`spectre.jsonc` still reads). It whitelists models and states the effort each profile needs. The resolver turns that effort into a model string for a `subagent` call, not an agent body. |
| [routing.md](./routing.md) | built | A profile states the effort a task needs, not a model id. The model is resolved at call time from the allowlist and the live catalogue. The page, the corpus and the judge also ship. |
| [data-root.md](./data-root.md) | built | Where a skill writes when the output has to outlive the session. The path shape, the permission that covers it, and who writes there. |
| [arena.md](./arena.md) | reserved, not built | Run the same question on several models at once. The main chat picks the best answer. |
| [session-return.md](./session-return.md) | built, unverified live | A session whose worktree was collected moves itself back to main and is told what happened to its work. No fetch: the user updates main. |
| [canvas.md](./canvas.md) | built | An OpenCode artifact built from Markdown, Mermaid, or a parsed diff: publish and update, no store, no launcher. A PR canvas is that artifact built from a real diff, so a reviewer can reach the hunk a claim is about. |
| [code-hardness.md](./code-hardness.md) | built | What the literature says about hard code, what this repository already measures, and the four changes the evidence asked for. All four landed. |
| [ripwire-search.md](./ripwire-search.md) | slices 1-2 built, superseded by [ripwire-first.md](./ripwire-first.md) | The record of `spectre_search`, the one contract over four surfaces, the text judge and the `grep` to `ripgrep` rename. |
| [ripwire-first.md](./ripwire-first.md) | E1-E15 built | Ripwire is the first instrument of a session running as a Spectre agent: moment cues in ready `session.context`, `spectre_search` with `expand` and thin-coverage widening, one refusal at the first code read and at the landing, and `tools.spectre.ripwire` for `check` and `report`. Every hook gates on the agent, so a stock agent keeps `grep` and its reads. |

The skill `skills/definitions/arena/` shares this file's name and is not the same
thing. [playbook-authoring-a-skill](../skills/definitions/playbook-authoring-a-skill/SKILL.md)
records the collision: the skill gives way if the feature ships.

## How the two files fit together

`arena.md` does **not** need to exist before we build `model-routing.md`. The arena
just uses the profiles. That order matters, so here it is in one picture.

```
                    spectre.json
                          │
              ┌───────────┴───────────┐
              │  models{}  whitelist   │   ← every string checked on each call
              │  profiles{}  name→effort  │   ← the router's vocabulary
              └───────────┬───────────┘
        ┌──────────┬───────┴───────┬──────────────┐
        ▼          ▼               ▼              ▼
    skills/     agents/          tools/        arena/ (later)
    the router  the bodies:      reads the     run several
    picks a     prompt, perms,   config and    of them, main
    profile     skills, tools     returns      chat decides
```

The split that matters: **the config decides what a call costs, the agent decides
what it may do.** Profiles carry no permissions, because permissions are an agent
body property and a profile is not a body. A profile that needs a different write
scope names a different `agent`. That is the escape hatch, not a config key.

Three parts of spectre read the same config, and the config holds one copy of
each value. The arena is
just the third reader of a list we already have, which is why we can leave it for
later without blocking anything.

**The mistake to avoid:** one of those parts going around the config and reading it
directly for something that is not on a profile, such as a model ref or an agent
name. The moment that happens, the config file turns back into a private settings
file for `agents/`, and the arena suddenly needs its own model logic.
