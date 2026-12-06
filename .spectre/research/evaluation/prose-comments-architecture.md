# Architecture: prose-comments

This capability had no challenge worker. The main session writes the sketch from the same evidence pack. Verdict: **keep**.

## 1. Usage first

- "Check the new README before the PR." → `tools.spectre.prose({ targets: ["README.md"] })` returns hard and advisory findings with file, line, rule, and why.
- "Is this diff clean?" → `tools.spectre.comments({ path: "src" })` inventories comments, docblocks, and lint/type suppressions, and names the suppression count.
- "Rewrite this paragraph in Simplified Technical English." → load `grammar`, then run `tools.spectre.prose({ text })` on the result.

## 2. Data

- `Finding` = `{ file, line, rule, level: "hard" | "advisory", text, why }`.
- `CommentHit` = `{ file, line, kind: "comment" | "docblock" | "suppression", text }`.
- `prose` input = `{ targets?, text?, disable?, words?, dictionary?, limit?, offset? }`.
- `comments` input = `{ path?, limit?, offset? }`.
- Both tools return a page and a `truncated` flag. The dictionary is a path from `spectre.json`, not a word list in the repo.

## 3. Seams

- `ctx.tool.transform` + `editor.add` (`packages/plugin/src/effect/tool.ts`) registers both tools under `namespace: "spectre"`.
- `options.codemode = { idempotent: true }` marks both read-only calls safe to repeat after a Code Mode suspend.
- `ctx.permission.assert` is the gate for reading files outside the project. The tools themselves read inside the project.
- The grammar rules are a skill body, not host config. There is no host prose linter at 2.4.5.

## 4. Module map

- `tools/definitions/prose/{index,rules,dictionary}.ts` owns the structural rules and the optional lexical dictionary.
- `tools/definitions/comments/index.ts` owns the comment, docblock, and suppression inventory.
- `skills/definitions/grammar/SKILL.md` owns the ASD-STE100 rules and the non-mechanical tells.
- `skills/definitions/code-hygiene/SKILL.md` and `agents/definitions/sicko.ts` own the review pass for comments and workarounds.
- Deleted: nothing. No host module duplicates this work.

## 5. Rationale

Problem: a model will not reliably catch semicolons, passive voice, long sentences, phrasal verbs, or a lint suppression hidden in a diff. A deterministic rule set does. Shape: two read-only Code Mode tools plus a grammar skill loaded only when the task is editorial. Alternative that lost: fold the rules into the grammar skill and let the model apply them. That makes the check non-deterministic and loses the file and line.

Cost: 8,829 loaded tokens, all on demand. `grammar` is 5,371 of them, the tool definitions 1,558, `code-hygiene` 1,317, `sicko` 583. The 7-day audit shows `spectre.comments` 12 calls and `spectre.prose` 4 calls, so the tools are used. `grammar` wins 5 of 5 permitted routing rows.

First build: nothing. Measure whether the 5,371-token `grammar` body earns its cost against a shorter checklist on a blind diff.

## 6. Fit

The current shape matches. The only open question is the grammar body's size, and that is a measurement, not a redesign. Add a grammar ablation before cutting it.
