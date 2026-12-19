# Playbook authoring a skill

Write or cut down a SKILL.md. This playbook is about the voice and the length,
not about what the skill should say: that call is yours, made before you open
the file. A skill is a decision somebody does not have to make again.

## Start

1. Fix the shape
2. Cut
3. Place the reason
4. Point at structure
5. Check
6. Hand the leaf over

## Phase A: Fix the shape

Every skill here is a folder with two files: `index.ts` and `SKILL.md`. Nothing
else belongs inside it, and a definition that is one file still gets a folder
with one file in it.

`index.ts` is the declaration, the thing the parent imports. It carries the id,
the name, the description, and the anchor. Nothing above the definitions
directory reaches for its internals, so a second file there is a signal that the
boundary is wrong rather than permission to add one.

`SKILL.md` has three body shapes. A **principle leaf** states a test and a moment
you load it on. A **procedure or playbook** runs ordered steps or phases. A
**compact leaf** is one heading with no `##` sections when the body is short (for
example, `principle-guard-the-context-window`). A `The moves` list that reads
like sequential steps belongs in a procedure.

Check `skills/definitions/` for a leaf that already owns the claim before writing
either. This template covers a principle leaf:

```markdown
# Principle: <Name>

<Three to five sentences: what the principle is, why it exists, and what it sits beside.>

## The moves

**A move, stated once.** Concrete enough to act on. Place commands and literal file names here.

## What this principle is not

- **Not <the over-application>.** <Why it is wrong.>
```

- Keep `## The moves` flat. Do not split one claim across altitude headings (`Core values`, `Strategies`, `Tactics`).
- Omit `## What this principle is not` unless a bullet blocks a real mistake that the positive text does not prevent.
- Name the owner in one clause when another leaf owns a claim instead of restating it.

## Phase B: Cut

**When in doubt, delete.** The test for every paragraph: does it change a
decision? A rule that is explained but not obeyed is a rule, and a paragraph
that only says why the rule is reasonable is a comment about the rule.

Tell the reader to do the thing and skip the reason. Keep the reason only where
the rule is confusing without it — the counter-intuitive claim, the one a
competent reader would get wrong.

Do not restate a claim another leaf owns. Name the owner in a clause and move
on. A claim written twice is a claim that will be updated once.

Match tone to scope. A leaf about a comment's punctuation is written differently from one about a call graph.

## Phase C: Place the reason

The `description` in `index.ts` is the routing surface, so it is the most important
sentence in the folder and the one most often written wrong. It names the
**moment**, not the doctrine: a real prompt's words, not the principle's
vocabulary. "Hard to follow", "just forwards", "one caller" route. "Reader load"
does not.

- **Keep literal nouns and artefacts.** Prompts name concrete files and objects
  (`README`, `package.json`, `tsconfig.json`). Replacing them with generic
  phrases drops recall.
- **Never borrow a neighbour's vocabulary.** A handoff clause using another
  leaf's keywords steals its prompts. Keep each leaf sharp because
  near-synonymous leaves degrade routing across the whole set.

Then check it by asking whether a real prompt's words appear in it. If they do
not, the description is about the wrong thing.

One word for each action, keep the articles, and avoid an `-ing` form where a
plain verb does the work. `grammar` is the pass for all of this and it is not
optional on a leaf.

## Phase D: Point at structure

Send the reader to the structural source rather than transcribing it: a type, a
config key, a README, the neighbouring file. A leaf that restates a signature
goes stale at the next refactor and lies quietly until somebody trusts it.

Delegate by path. Name the skill that owns a topic and let that leaf carry the
claim.

A workflow you ran three times and cannot find written down is the input
to a new leaf. Say so to the user rather than quietly adding one: a leaf nobody
asked for is a leaf nobody will read.

When you port a skill from elsewhere:

1. **Claim only unowned ground.** Keep only what existing leaves do not cover,
   and cite owners for the rest.
2. **Meet the leaf checklist in Phase E** if you add a leaf.
3. **Do not import a mode or workflow as a principle leaf.** Register procedures
   at `tier: "pull"` instead. `features/arena.md` reserves the `arena` name. If
   that feature ships, the `arena` skill gives way.
4. **Measure on the blind slice and per-skill table** through `eval/README.md`.
   Never quote single-session numbers without naming the corpus and slice. Watch
   per-skill regressions rather than the whole-set average.

## Phase E: Check

Structural checks, and they are cheap:

- The folder holds `index.ts` and `SKILL.md`, and nothing else.
- `index.ts` imports `anchor` from `../definition` and points it at
  `import.meta.dir`.
- Every path the body names exists. `tools.spectre.comments` takes those paths
  and returns the comments and suppressions in each, so a wrong path comes back
  empty rather than being asserted — an unexpected empty is a wrong path.
- The body is registered in `skills/definitions/index.ts`. The loader dies when
  a folder holds a body it does not list, so a new leaf that is not registered
  takes the whole set down at startup.
- The description names a moment, and a reader can tell from it when *not* to
  load the leaf.

**Playbook checklist.** Register under `category: "playbook"` in
`skills/definitions/index.ts`. Obey `test/skills/playbook-hygiene.test.ts`. Cap
at 200 lines and 2,500 body tokens. Keep `## Start` a monotonic `1..K` list, and
keep the `## Phase` sections contiguous. Include a concrete verification check,
a failure-recovery clause, and zero unbounded retries such as `try again`.

**Leaf checklist.**

- Register in `skills/definitions/index.ts` with a valid `catalog` entry.
  `test/skills/catalog.test.ts` checks the partition, trigger lengths, token
  cap, and blind-slice four-word bar.
- Add a row in `skills/definitions/ripwire/SKILL.md` naming the ripwire verb or
  `none.` plus the floor. Update the spelled-out `none` count in
  `skills/definitions/spectre-mode/SKILL.md` (`names the ... leaves with no
  instrument`) when the `none.` count changes. `test/skills/ripwire-map.test.ts`
  checks both and validates every `--flag` against `ripwire --help` (lines
  containing `deprecat` are exempt).
- Check the description is non-blank and meets the BM25 AUC floors in
  `test/skills/routing.test.ts`. Add judged and `neg` rows in `eval/fixture.ts`.
  `eval/tests/fixture.test.ts` rejects blind rows that quote the leaf's own
  description.

`ripwire --eval-skills` reads YAML frontmatter from `SKILL.md`, while OpenCode
reads `description` from `index.ts`. `eval/mirror.ts` builds a temporary mirror
from the live definitions so both stay in sync.

If any Phase E check fails, fix the file before Phase F. If a check exposes a
missing path or conflicting contract you cannot settle locally, stop and report
the blocker.

Write test cases when the skill is structural, and skip them when the claim is
subjective. A procedure with phases has a first phase you can check is the right
first phase. A principle about prose does not.

Do not run the typecheck or the tests as part of authoring. They are the change
that opened the pull request's job, not this one's.

## Phase F: Hand the leaf over

Open the pull request through `playbook-opening-a-pr`: small commits, a
Conventional Commit title, a body that says what the leaf now claims and what it
no longer says. Write the diff note for a reviewer who is deciding whether the
leaf still earns its place.

## Outputs

What the skill is for, the design decisions that were not obvious, what was cut
and why, and the result of the Phase E checks.
