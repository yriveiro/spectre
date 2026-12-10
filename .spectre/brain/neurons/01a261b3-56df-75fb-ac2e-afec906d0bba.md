---
id: 01a261b3-56df-75fb-ac2e-afec906d0bba
schema_version: 1
kind: constraint
claim: "test/tools/prose.test.ts gates every non-dot Markdown file in the repository under ASD-STE100: zero semicolons, phrasal verbs, nominalizations, long sentences, and present-perfect lines, 9 marketing-adjective hits, and a pinned passive-voice line count of 275, while docs/ is gated by docs.check instead."
subject:
  - tools/definitions/prose/index.ts
  - test/tools/prose.test.ts
  - skills/definitions/grammar/SKILL.md
at: 2026-12-10T20:44:32.863Z
---

- `tools/definitions/prose/index.ts` walks directories with `Bun.Glob("**/*.{md,mdx,markdown}")` and `dot: false`, so `node_modules`, `.git`, and dot-directories such as `.spectre` stay out.
- Hard rules (`semicolon`, `phrasal-verb`, `nominalization`, `long-sentence` over 25 words) and `present-perfect` stay at 0 repo-wide; `marketing-adjective` is locked at 9 against the ban list in `skills/definitions/grammar/SKILL.md`.
- `passive-voice` is advisory and counted per line, so a line rewrap moves the count; the held baseline is `PASSIVE_VOICE_BASELINE = 275` in `test/tools/prose.test.ts:15`, and the tracked surface excludes `docs/` because `docs.check` applies the same rules there.
