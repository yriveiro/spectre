# Hand off to the moment-skills

Ripwire installs sixteen skills of its own into `~/.local/share/ripwire/skills/`,
one per moment, and they carry the long form of what this table summarises. The
moment → skill map is `ripwire-router`'s job and it keeps itself current, so when a
moment is one of those, load it from there rather than reading a second copy of
that routing here. Three of the sixteen are worth naming from this side:

- `ripwire-quality-bar` owns the moment you think you are done, and it is what
  `--quality-delta` exists for.
- `ripwire-change-check` owns merge safety, and it is what the CLI-only
  `--test-gate` and the MCP-exposed `--edit-check` exist for.
- `ripwire-mcp` holds the server's own wiring, including staleness and rebuild
  behaviour, and is worth reading once if you use the server heavily.

A seventeenth skill ships in the same tree, `ripwire-opt-remarks`, and a plain
install skips it: it is about compiling ripwire itself, so it says nothing about
running it.

Nothing above is a substitute for the row it replaces. This file maps a
**principle's test to a verb**; `ripwire-router` maps a **moment to a skill**. The
two answer different questions, and a verb is the cheaper answer when the question
you have is which measurement would settle a claim you are holding.
