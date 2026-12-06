# Architecture sketch: skills quality (worker 6)

Each capability gets the six parts the schema asks for. Costs are from
`.spectre/research/evaluation/capabilities.json`; routing numbers are from the
178-row corpus in `.spectre/research/evaluation/skill-routing.txt` unless a
command is named. OpenCode source is read at `v2.4.5`.

---

## 1. principles — redesign

### 1. Usage first

- "is that test suite actually covering the routing change" → load `principle-evidence` (or `ripwire`), answer with a run.
- "can I push this yet" → load `principle-verification`, name what was run and what was not.
- "this test file is 3000 lines, what do I do" → load `principle-guard-the-context-window`, hand the file to a subagent.

### 2. Data

`Skill.Info` records: `{ id, name, description, autoinvoke: false, path }`.
Catalog record: `{ tier: "push", group: "leaf" | "communication", trigger }`.
The rendered line is `- \`<id>\`: <trigger>`, at most 120 characters.
Always-on payload: 5,105 bytes = 1,272 tokens. Loaded body: at most 2,500 tokens
per leaf; the 32 bodies total 50,149.

### 3. Seams

- `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`) registers the 85 skills.
- The catalog is not a host slot: it is string interpolation into
  `Agent.Info.system` for the `spectre` agent (`agents/definitions/spectre.ts`).
- The host slot that could carry it is `SkillInstructions`
  (`packages/core/src/skill/instructions.ts`). It filters out every skill whose
  `autoinvoke` is `false`. 84 of the 85 set it; `ripwire` sets `true` and is the
  only skill the host lists (149 description tokens), with a downgrade to `false`
  when the binary is absent (`skills/index.ts`).
- The eval reads `SKILL.md` frontmatter through `eval/mirror.ts`; the live
  session reads `catalog.trigger`.

### 4. Module map

- `skills/definitions/principle-*/{index.ts,SKILL.md}`: the 32 leaves. Unchanged.
- `skills/catalog.ts`: `renderCatalog`, the 1,500-token cap, the tool contract. Owns the routing surface.
- `agents/definitions/spectre.ts`: embeds the catalog. Unchanged.
- `eval/mirror.ts` + `eval/fixture.ts` + `ripwire --eval-skills`: the measurement. Gains a surface switch.
- Deleted: nothing. The change is in the trigger text and the measurement, not in the leaves.

### 5. Rationale

Problem: the eval scores the `description` field (118 of 124 permitted rows won),
but the model never sees that field. It sees the 120-char trigger. The same
lexical arm over the rendered triggers wins 10 of 124, and 22 leaves never win
their own row; aggregate hit@1 falls from 96.9% to 25.0%.

Shape: make `catalog.trigger` the measured surface. Add a mirror mode that writes
the trigger (push) or summary (pull) as the description, keep the 1,500-token
cap, and rewrite the weakest triggers from the description's distinctive terms.
Gate the catalog test on a trigger-arm floor as well as the token cap.

Alternative that lost: set `autoinvoke: true` and let the host render the
descriptions. It adds 6,244 tokens for the 32 leaves to every session, 4.9x the
current catalog and 4.2x the cap, and it also lists the 52 pull skills.

Tradeoff accepted: a 120-char line carries less vocabulary than a 100-word
description, so model judgement must cover more. That part is unmeasured.

First build: the mirror switch plus per-leaf trigger-arm output. Measured by
raising judged hit@1 over the 21/160 baseline without crossing 1,500 tokens.

### 6. Fit

The current shape does not match. The leaves, the cap and the catalog renderer
stay; the trigger text, the eval mirror and the catalog test change.

---

## 2. playbooks — keep

### 1. Usage first

- "this endpoint takes 400ms and we want it under 100" → `playbook-hillclimb`.
- "should i add a guard for this case or find the real bug" → `playbook-bug-fix` + `tdd`.
- "drive this PR stack to merge-ready" → `/babysit`, which loads `playbook-babysit`.

### 2. Data

Same `Skill.Info` shape as principles. Catalog record: `{ tier: "pull",
category: "playbook", summary }`. The hub `playbook` holds the task-shape
selection rule. `tools.spectre.skills({ category: "playbook" })` returns 25 rows
from a BM25 index over all 85 skills. Loaded cost: 36,308 tokens across 25
bodies plus the 839-token `/babysit` command. Always-on: 0.

### 3. Seams

- `ctx.skill.transform` registers the 25 skills.
- `tools.spectre.skills` (`tools/definitions/skills`) is the model-facing router.
  The host has no equivalent; its `command` domain (`packages/core/src/plugin/command.ts`)
  is user-invoked.
- `/babysit` is a host command registration; its prompt ends with "Load and
  follow the `playbook-babysit` skill."

### 4. Module map

- `skills/definitions/playbook-*/{index.ts,SKILL.md}`: 25 procedures.
- `skills/definitions/playbook/`: the hub and selection rule.
- `tools/definitions/skills/`: list/search/inspect over 85 skills.
- `commands/definitions/babysit/`: the goal-shaped entry to `playbook-babysit`.
- Deleted: nothing.

### 5. Rationale

Problem: a task whose step order matters needs a named order, exit checks and a
stop boundary, and the model must be able to find the right one.

Shape: keep the hub plus search-tool routing and the on-demand bodies. The
measured routing covers the hub and 4 leaves at 15 of 15 permitted rows, and the
contract tests pass.

Alternative that lost: express each playbook as a host command. Commands are
user-invoked and carry no task-shape selection; the model cannot choose one.

Tradeoff accepted: 21 of 25 leaves have no judged row, so their selection rests
on the tool's BM25 over descriptions plus the hub's rule.

First build: already built. Next measurement is judged rows for the 21 uncovered
leaves, not a shape change.

### 6. Fit

The current shape already matches this sketch.

---

## 3. design — measure-first

### 1. Usage first

- "we have never built anything like this and a wrong choice is expensive" → `principle-exhaust-the-design-space` then `arena`.
- "review this plan and tell me where it fails" → `interrogate`.
- "give me three takes on the layout" → `arena`, several models in parallel.

### 2. Data

Pull skills with `summary`. No always-on line; reached through
`tools.spectre.skills({ query })` or a named SDLC gate. `arena` returns a set of
candidate designs from different models; `interrogate` returns findings;
`show-me-your-work` returns a decision ledger. Loaded cost: 7,734 tokens across 6
bodies.

### 3. Seams

- `subagent` tool (`packages/core/src/tool/plugin/subagent.ts`) is `swarm`'s
  mechanism: several child sessions in one turn.
- `ctx.model.list/default` (`packages/plugin/src/effect/plugin.ts`) and
  `ctx.provider` supply the models `arena` and `interrogate` choose between.
- `tools.spectre.routing` picks the agent and model for a child.
- No host primitive decomposes a design question or scores two designs.

### 4. Module map

- `skills/definitions/{architect,arena,figure-it-out,interrogate,show-me-your-work,swarm}/`.
- `tools/definitions/routing/`: model choice for a child session.
- Deleted: nothing until measurement exists.

### 5. Rationale

Problem: expensive design choices need comparison and an adversarial read before
code.

Shape: keep six prose skills that drive the host `subagent` tool and model
choice. The host covers the spawn and the model list, not the decomposition or
the rubric.

Alternative that lost: delete `swarm` because the host spawns in parallel. The
host spawn does not decide what the children are, what they compare, or how the
winner is chosen.

Tradeoff accepted: 7,734 tokens with zero judged rows and two negative-prompt
fires (arena, swarm). The capability is a cost with an unmeasured benefit.

First build: no build. First measurement is three judged rows per skill in
`eval/fixture.ts`, then `bun run eval -- --held-out`, then a present/stripped
ablation on `architect`.

### 6. Fit

Not applicable until measured.

---

## 4. verification — measure-first

### 1. Usage first

- "should i add a guard for this case or find the real bug" → `principle-fix-root-causes`, then `playbook-bug-fix`.
- "fix this defect" → `tdd` owns the failing-run-before-edit order.
- "is that test suite actually covering the routing change" → `blast-radius`, then `ripwire`.

### 2. Data

Four pull skills. `tdd` states the failing-test cadence; `blast-radius` states
what a change touches; `create-verification-skill` and
`maintain-verification-skill` produce and keep an app-level verification skill.
Loaded cost: 5,427 tokens. Always-on: 0.

### 3. Seams

- The host `shell` tool (`packages/core/src/tool/plugin/shell.ts`) runs the check.
  The host has no ordering rule.
- `eval/ablation/` is the measurement seam: `stage.ts` copies the plugin,
  strips one skill, launches host servers and scores the trajectory.
- `Goal.Definition` RPC (`ctx.rpc`) is already used by `goal` and `worktrees` for
  loop state; verification does not use it.

### 4. Module map

- `skills/definitions/{tdd,blast-radius,create-verification-skill,maintain-verification-skill}/`.
- `eval/ablation/scenarios/tdd-bugfix.json`: the one behavioural scenario.
- Deleted: nothing.

### 5. Rationale

Problem: a fix without a failing run is a guess, and a review without the
change's blast radius is an opinion.

Shape: keep the four prose skills. The repo already has the right instrument for
`tdd`: a present/stripped/replicate ablation with a causal red witness and a
cross-family judge, and its zero-LLM self-test passes all validity gates.

Alternative that lost: delete `tdd` because the SDLC gate already names it. The
gate names the skill; it does not enforce the failing run, which is the outcome.

Tradeoff accepted: 5,427 tokens with zero judged routing rows. The instrument
exists and has no live result, so the effect is unknown.

First build: no build. First measurement is
`bun run eval:ablation -- --live --trials=3 --model=<id>`; then add one
blast-radius scenario to the same harness.

### 6. Fit

Not applicable until measured.

---

## 5. domain-stack — measure-first

### 1. Usage first

- "bump effect to the latest rc" → `effect-best-practices` names the pinned version and the upgrade steps.
- "this Solid component renders twice" → the `solidjs` tool detects Solid 1 vs 2 and audits reactivity.
- "what does the skill transform signature return at 2.4.5" → `opencode-platform`, with the source path.

### 2. Data

Five skill bodies (18,798 tokens), one tool definition (1,889), one command
(688). `ctx` domains named by the capability: app, event, experimental,
location, rpc, session, shell, tool. The effect watcher writes
`ctx.session.instructions.entry` from the manifest pin.

### 3. Seams

- `ctx.skill.transform` for the five bodies.
- `ctx.tool.transform` and `Tool.Info` (`packages/plugin/src/effect/tool.ts`) for `tools.spectre.solidjs`.
- `ctx.session.instructions.entry` (`packages/plugin/src/effect/session.ts`) for the effect-version reminder.
- `ctx.location.directory` for the detector's manifest scan.
- Host's built-in `opencode` skill (`packages/core/src/plugin/skill.ts`) is a docs index, not a contract.

### 4. Module map

- `skills/definitions/{effect,elysia,solidjs,typescript}-best-practices/`.
- `skills/definitions/opencode-platform/`: 7,489 tokens, 35% of the capability.
- `skills/definitions/effect-best-practices/watch.ts`: the drift reminder.
- `tools/definitions/solidjs/{index,detect,audit}.ts`.
- `commands/definitions/effect-align/`.
- Deleted: nothing.

### 5. Rationale

Problem: code written against the wrong Effect, Solid or host version compiles
and then fails.

Shape: version-stamped prose plus one mechanical detector. The host covers tool
registration, the model list and the instructions channel; it does not know the
installed versions.

Alternative that lost: replace `opencode-platform` with the host's built-in
`opencode` skill. The host file points at opencode.ai docs; `opencode-platform`
cites paths at the tag. Measured 5-gram overlap: 0. There is no text to merge.

Tradeoff accepted: 21,375 tokens with zero judged rows. The drift tests pass but
test staleness, not usefulness.

First build: no build. First measurement is judged API rows plus one
present/stripped task; if `opencode-platform` fails to beat its stripped arm,
trim it.

### 6. Fit

Not applicable until measured.

---

## 6. writing — measure-first

### 1. Usage first

- "walk me through what this PR does" → `how`.
- "why was this line changed" → `why`, from history.
- "reply with just the answer, no preamble" → `bro`.

### 2. Data

Six pull skills with a `summary`. `how` returns a walkthrough, `why` a rationale
from git history, `teach` a lesson, `technical-writing` a document, `bro` a
plain restatement, `automate-me` a recorded habit. Loaded cost: 6,928 tokens.
Always-on: 0.

### 3. Seams

- `ctx.skill.transform` registers them.
- The host has no writing slot. `Agent.Info.instructions`
  (`packages/schema/src/agent.ts`) can carry free-form text; it cannot select a
  shape or read a diff.
- `tools.spectre.history` supplies the git evidence `why` uses.

### 4. Module map

- `skills/definitions/{how,why,teach,bro,technical-writing,automate-me}/`.
- `tools/definitions/history/`: commit rationale.
- Deleted: nothing.

### 5. Rationale

Problem: a change needs an explanation in the shape the reader asked for, not
another dump of the diff.

Shape: six on-demand prose skills, each one shape. They cost nothing until
loaded.

Alternative that lost: delete them and let the agent write prose unaided. No
measurement supports that, and four negative-prompt fires say the triggers need
work rather than the bodies.

Tradeoff accepted: 6,928 tokens with zero positive rows and four negative-prompt
fires. The only measured signal is over-triggering.

First build: no build. First measurement is judged rows for the six shapes and a
blind slice.

### 6. Fit

Not applicable until measured.
