# Evidence pack

Everything below was measured in this worktree on 2026-12-06. A verdict needs one of these numbers or a command quoted beside it. Without that, it is a hypothesis and must be labelled as one.

## Baseline

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `bun run typecheck` | exit 0, no diagnostics |
| Tests before the routing fix | `bun test` | 1,955 pass, 0 fail, 14,074 expect() calls, 152 files, 90.89 s |
| Tests after the routing fix | `bun test` | 1,956 pass, 0 fail, 14,075 expect() calls, 152 files, 89.22 s |
| Runtime | `bun --version` | 1.4.5 |
| OpenCode floor | `package.json` | `>=2.4.5` |
| Commit | `git rev-parse HEAD` | `0c5fce43340a91ecd73851c937fe882a2c90e86d` |

## Changelog corpus

- 55 version sections from v2.0.0 to v2.4.5.
- 2,415 reviewed/changelog items extracted before merging.
- 967 catalog entries after the five workers merged: 210 new, 516 updated, 184 API, 24 removed, 16 breaking, 17 upgrade.
- 27 recorded gaps. v2.0.0 is the V2 baseline · v2.0.16 and v2.1.1 have no items · v2.0.18 had no in-scope items.
- Source: `../opencode-changelog/catalog.json` and `catalog.md`.
- Per-version files: `../opencode-changelog/versions/`.
- Merge is reproducible with `bun run ../opencode-changelog/merge.ts`.

## API surface, v2.0.0 → v2.4.5

Source: `../opencode-changelog/worker-5/api-diff.json` and `api-diff.md`, read with `git show` at both tags.

- 100 changes: 78 added, 10 removed, 12 changed. 15 breaking.
- Removed: `Context.catalog`, `CatalogDomain`, `PermissionDomain.rules`, `SessionDomain.rename`, `Skill.Info.slash`, `Worktree.CreateInput.strategy`.
- Renamed: `SessionCompactionResult.providerState` → `native`, `VcsDomain.branches` → `branch.list`, `Skill.Info.location` → `path`.
- Now required: `Worktree.CreateInput.projectID` and `RemoveInput.projectID`.
- Added: `ctx.model`, `ctx.provider`, `ctx.credential`, `ctx.experimental.artifact`, `ctx.experimental.automation`, `ctx.experimental.push`, `ctx.experimental.generate`, `Tool.Context.tool`, `Tool`, `Artifact`, `@opencode/ai/effect`.
- Spectre source search found no use of a removed symbol. The only matches for `ctx.catalog`, `permission.rules`, `ctx.vcs.branches`, `session.rename`, `providerState`, and `ctx.generate` are in the research corpus itself.
- Deprecated `ctx.generate` is unused. Top-level `Tool.Options.pinned` is unused · `test/tools/reachable.test.ts` and `catalog-routing.test.ts` assert it stays absent.

## Token economy

All counts are UTF-8 bytes / 4, the same estimator the repo uses in `skills/catalog.ts`. They are estimates, not provider tokenizer counts.

| Surface | Loaded model tokens | Always-on tokens | Notes |
| --- | ---: | ---: | --- |
| All 85 skill bodies | 141,051 | 0 | loaded only when the skill is chosen |
| Push skill bodies | 52,861 | 0 | 32 leaves + communication · bodies are on demand |
| Push catalog block | — | 1,272 | `renderCatalog(definitions)` · cap 1,500 |
| Per-leaf trigger lines | 860 | — | the remainder is headers and SDLC gates |
| Pull skill bodies | 79,056 | 0 | 49 skills · hub and pull |
| All 16 tool definitions | 30,756 | 200 | full = description + input/output JSON Schema |
| Tool descriptions only | 9,666 | — | schema is the other 21,090 |
| 7 commands | 3,427 | 0 | prompt bodies |
| 5 agent systems | 3,409 | 0 | system prompts |
| 5 TUI features | 0 | 0 | source only · 88,555 source bytes / 4 |

Heaviest tool definitions: `canvas` 7,916 · `nocturna` 3,406 · `brain` 2,603 · `papercuts` 2,384 · `routing` 2,353.
The next five are `solidjs` 1,889 · `pr` 1,585 · `skills` 1,508 · `worktrees` 1,383 · `prose` 1,054.

The Code Mode catalog itself costs 200 tokens because the namespace description names the tools and nothing is pinned. The 30,756 is paid only when a tool definition is actually loaded.

Sources: `../spectre-catalog/catalog.enriched.json`, `tool-cost.json`, `../spectre-catalog/inventory.md`.

## Skill routing quality

Command: `bun run .spectre/research/evaluation/measure-skill-routing.ts`.

The honest slice is the blind one. Command: `bun run .spectre/research/evaluation/measure-skill-blind.ts`.

- 32 blind rows: 27 positive + 5 negative.
- BM25 over descriptions: hit@1 6/27 = 22.2%, hit@2 29.6%, MRR 0.344, AUC 0.704.
- Overlap 3.7%, name 14.8%, full text 18.5%.
- The 96.9% and 84.2% numbers below are tuned corpora. They are not blind and they do not support a claim that skill selection works.

- The original tuned corpus had 178 rows: 160 positive + 18 negative. BM25 over descriptions: hit@1 96.9%, hit@2 99.4%, MRR 0.983, AUC 0.944.
- A fresh 55-row batch (`eval/blind2.json`) was generated before any description edit. Baseline: description arm 6/55 (10.9%), skills ranker 10/55 (18.2%). After rewriting 6 playbook descriptions and 6 trigger lines: description arm 9/55 (16.4%, AUC 0.873), skills ranker 15/55 (27.3%, MRR 0.332). The batch is now tuned. A third fresh batch is needed for a blind claim.
- A third 55-row batch was generated after the rewrite and was not used for tuning. Description arm: 10/55 = 18.2%, AUC 0.847. Skills ranker: 12/55 = 21.8%, MRR 0.298. The batch has some keyword collisions, so this is a lower bound.
- After adding 43 coverage rows, the corpus has 221 rows: 203 positive + 18 negative. BM25 over descriptions after the rewrite: hit@1 85.7%, hit@2 88.7%, MRR 0.883, AUC 0.935.
- BM25 over full text on 221 rows: hit@1 58.6%, MRR 0.695, AUC 0.856. Full text is worse than descriptions.
- Judged-only hit@1 on 221 rows: 171/203 = 84.2% before the rewrite, 85.7% after it.
- All 85 Spectre skills now have at least one row. The 43 added rows are tuned, not blind. The blind slice is 32 rows.
- The drop from 96.9% to 85.7% is the cost of covering the hard playbook, stack, and writing rows. The original 178-row number is no longer the whole picture.
- The test floor is only `AUC > 0.5` (chance), far below the observed 0.935.
- `ripwire-router` is excluded as a candidate · as a rival it takes top-1 on 0/203 positive prompts.

Live model arm on the frozen blind slice:

- Under `--agent=spectre`, `model:opencode-go/deepseek-v4.1-flash#high` hit 16/32 = 50.0%. BM25 descriptions hit 7/27 = 25.9%. The catalog helps.
- 0 skill activations, 28 skill tool calls, 4 text answers. 10 of the 28 tool calls named an off-catalogue skill, mostly ripwire's own.
- 720,512 tokens for 16 hits: 45,032 tokens per hit. Cost $0.0000 on the free Go tier.
- After the playbook migration, the same run scored 17/32 = 53.1% with 9 of 28 tool calls off-catalogue, for 722,742 tokens. Treat the 50.0% to 53.1% difference as model noise, not the doc migration.
- After the trigger rewrite, the frozen slice scored 23/32 = 71.9% with 4 of 26 tool calls off-catalogue, for 698,629 tokens. This is a tuned sample, not a blind estimate.
- The fresh blind4 batch measures the generalization. It is 29 push rows and 26 pull rows. The description arm is 14.5%. The skills ranker is 21.8%.
- Blind4 ran twice with the same prompt. The live model scored 14/60 = 23.3% and 17/60 = 28.3%. By tier: push 7/29 then 8/29, pull 4/26 then 5/26, negatives 3/5 then 4/5. A single 60-row run moves about 5 points, so the two-run estimate is the honest one. Push 15/58 = 25.9%, pull 9/52 = 17.3%, and positive rows 24/110 = 21.8%. The second run spent 1,317,743 tokens for 17 hits, or 77,514 per hit, with 33 of 49 skill tool calls off-catalogue.
- The tier split reframes the failure. On push rows the model scores about 25.9%, and most off-catalogue picks are an external `ripwire-*` skill. On pull rows it scores about 17.3%, below bm25-full at 23.1% on the first run. Hidden pull discovery is not the main cause. The model prefers `ripwire-find-bug` and `ripwire-change-check` over the Spectre principles because their triggers name the symptom directly.
- A blind judge reviewed all 55 blind4 rows against the 102-skill catalog. It never saw the labels or the model's picks. 20 labels are off-scope, so 63.6% of the batch is fair and 36.4% is noise. On the 35 fair rows the model is 13/35 = 37.1% exact and 18/35 = 51.4% acceptable. bm25-desc is 22.9% exact on the same rows.
- The review is now structural. `eval/blind4.review.json` holds the accept sets, and `eval/blind4-reviewed.json` is the mechanical product of the raw slice and that review. `reviewedRows` in `eval/slice.ts` drops a row whose label the review rejects and fails when a prompt is unreviewed. A test recomputes every `*-reviewed.json` from its base and review, so the slice cannot drift from its review.
- After five symptom-first trigger edits, blind4 (now a dev set) moved to 16/35 = 45.7% exact and 22/35 = 62.9% acceptable. It was 13/35 = 37.1% exact and 18/35 = 51.4% acceptable. Push rows moved from 8/29 to 12/29. Pull rows stayed at 4/26.
- Batch 5 tested that gain on fresh rows. The writer produced 84 rows. The blind review kept 49 and dropped 35. On the 49 fair rows, the five edited triggers scored 12/49 = 24.5% exact and 19/49 = 38.8% acceptable. The five old triggers scored the same 12/49 and 19/49. The dev gain did not generalize, so trigger text is not the bottleneck.
- The fresh miss taxonomy on 49 rows: 19 acceptable, 11 `none`, 17 rival picks, 2 wrong Spectre picks. Every `none` target is a pull playbook. The rival picks are mostly `ripwire-find-bug`.
- Listing the 25 playbook ids in the agent catalog costs 138 net tokens, so the catalog is 1,447 of 1,500. On blind5 dev, acceptable picks rose from 19/49 = 38.8% to 27/49 = 55.1%, and exact from 12/49 to 18/49. `none` fell from 11 to 4. Rival picks fell from 17 to 12.
- Batch 6 tested the index on fresh rows: 84 generated, 43 fair. With the index the model is 15/43 = 34.9% exact and 23/43 = 53.5% acceptable. Without it, 13/43 = 30.2% exact and 22/43 = 51.2% acceptable. The index wins 9 rows and loses 8 on blind6, so the aggregate is not significant. On blind5 it wins 12 and loses 4, almost all `none` → playbook. The index is a targeted fix for playbook-shaped declines, not a general lift.
- The writer yield keeps falling: blind4 35/55 fair, blind5 49/84, blind6 43/84. Most drops are id homonyms such as `canvas`, `grammar`, `arena`, and `prototype`.
- A task-outcome eval runs five deterministic tasks on three arms. `bare` is the default agent with no plugin. `agent` is Spectre with no skill loaded. `skill` is Spectre with the named skill loaded. All 15 runs pass. Tokens: bare 213,835. Agent 493,788 (2.3×). Skill 733,852 (3.4×). The named skill loaded on every skill run. The fifth task renames a field across four modules and one consumer has no visible test. Every arm found it. The single-session tasks sit at ceiling for this model, so this measures overhead on easy work.
- The sixth task crosses a session boundary. Turn 1 records the wire key `display_label` in the brain and forbids file edits. Turn 2 runs in a new session and must implement the rename. All three arms pass twice. Bare 1,623,723 and 723,045 tokens (337s and 389s). Agent 303,345 and 327,129 (41s and 49s). Skill 345,756 and 312,505 (50s and 65s). Pooled over two runs the harness is 3.6-3.7× cheaper: bare 2,346,768, agent 630,474, skill 658,261. It is also far more stable: the bare spread is 2.2×, the agent spread 1.08×. The bare arm reconstructed the brain format from the installed package and wrote the neurons by hand, so the harness wins on cost, not capability.
- The seventh task chains three sessions. Two kickoffs record two independent decisions, then a third session implements both. All three arms pass. Bare 3,856,772 tokens and 7 minutes. Agent 451,224 and 57s. Skill 490,079 and 55s. The harness is 8.5× and 7.9× cheaper, up from 3.6-3.7× at two sessions. The advantage grows with each boundary.
- The lean agent keeps the tools and the brain and drops the catalog. A paired run on the five single-session tasks: agent 510,043 and lean 389,310, both 5/5. Lean costs 24% less. It was cheaper on 3 of 5 tasks and more expensive on 2, so the saving is aggregate, not universal. On the three-session chain it passes at 314,243 tokens, 12.3× less than bare and 30% less than the full agent.
- Lean selection is not the default. On blind6 it scores 5/48 = 10.4% exact and 8/43 = 18.6% acceptable, against 20/48 and 23/43 for the full agent. It declines 12 rows. The catalog is the routing surface, so lean fits skill-free single-session work only.
- A model fit gate was measured as a writer pre-filter. On blind6 it keeps 55 of 84 rows with recall 0.86 and precision 0.67. It loses 6 of 43 valid rows while rejecting 23 of 41 invalid ones. The blind review rejects more invalid rows and loses none, so the gate is not integrated.
- One re-ask round on the 41 blind6 drops recovers 10 rows after the blind review: 24.4% of the drops. The batch moves from 43/84 = 51.2% fair to 53/84 = 63.1%. The residual 31 are opaque ids such as `diagram`, `playbook-prototype`, and `principle-verification`. A second round is diminishing.
- Batch 7 repeated the recipe on fresh data. First pass: 46/84 = 54.8% fair. Re-ask: 11/38 = 28.9% recovered. Final: 57/84 = 67.9% fair. The live Spectre arm on the 57 fair rows is 24/57 = 42.1% exact and 33/57 = 57.9% acceptable, with 3 declines. It confirms blind6 at 53.5% acceptable and raises exact from 34.9%.
- The trigger rewrite did not generalize from the frozen slice to blind4. The 71.9% is not a blind number.
- Under the default agent, the same model hit 5/32 = 15.6% with 25 of 26 skill tool calls off-catalogue. The default agent sees no push catalog, so this is the control, not the harness result.
- A one-line preference rule did not move the result. It asked the model to load the Spectre skill instead of a similarly named external one. The score stayed 16/32, with 11 off-catalogue after. Reverted.
- Skill selection is better than lexical but still misses half the blind rows.

Source: `skill-routing.txt`.

## Profile routing quality

Commands, from `routing-eval/README.md`:

```sh
SPECTRE_ROUTING_PROJECT="$PWD/.spectre/research/evaluation/routing-eval/" \
SPECTRE_ROUTING_PORT=4495 bun run eval:routing -- --blind --no-model

SPECTRE_ROUTING_PROJECT="$PWD/.spectre/research/evaluation/routing-eval/" \
SPECTRE_ROUTING_PORT=4496 \
SPECTRE_ROUTING_MODEL=opencode-go/deepseek-v4.1-flash#high \
bun run eval:routing -- --blind
```

- 50 blind rows, 42 scored, 8 negative, 7 profiles, 3 allowed models.
- `lex:match`: 18/42 (42.9%), 7 negative fires, regret 4.282.
- `jev`: 39/42 (92.9%), 1 abstain, 0 negative fires, regret 0.
- `model:opencode-go/deepseek-v4.1-flash#high`: 40/42 (95.2%), 0 abstain, 0 negative fires, regret 0.
- Both model arms miss the same two rows: `worker -> refactor` on "rename that setting everywhere it appears" and "move that helper into the shared folder".
- The lexical arm is not a fallback worth keeping as a routing judge.

The eval reads a scratch config in `routing-eval/`. A linked worktree otherwise resolves to main's `spectre.json`, which has no `match` lines. The scratch config keeps the worktree's seven profiles and JEV judge and swaps the aliases for three models the live catalogue has.

Source: `routing-eval/routing-eval.json`.

## Actual usage, 7 days

Command: `tools.spectre.nocturna({ action: "collect", days: 7, limit: 25 })`.

- 13 sessions, 644 tool calls, 2 tool errors, 1 compaction. 4.31M input, 160.6K output, 312.3K reasoning, 72.56M cache read.
- Top tools: `shell` 507, `read` 50, `execute` 27, `spectre.comments` 12, `subagent` 12, `edit` 7, `skill` 5.
- Next: `spectre.ripwire` 5, `spectre.prose` 4, `spectre.routing` 4, `spectre.worktrees` 4, `spectre.pr` 2.
- 10 distinct skills loaded: communication, spectre-mode, worktree-cleanup, architect, code-hygiene, interrogate, model-router, playbook-opening-a-pr, principle-hygiene, tdd.
- 75 of 85 skills did not load in this window.
- Telemetry coverage: 2 live, 1 partial, 11 none.

The window is dominated by this review's own sessions and subagents. It is evidence of what the harness did in one week, not a population estimate. A zero is "not seen", not "unused by everyone".

Source: `usage-7d.json`.

## Actual usage, 30 days

Command: `tools.spectre.nocturna({ action: "collect", days: 30, limit: 250 })`.

- 225 sessions in the window, 100 analyzed, 125 beyond the per-collect cap.
- 13,774 tool calls, 159 errors, 8 retries, 4 compactions. 50.85M input, 3.28M output, 5.66M reasoning, 2.31B cache read.
- Top tools: `shell` 7,311, `edit` 2,278, `read` 1,630, `execute` 557, `write` 460, `skill` 204, `subagent` 157.
- Skill coverage on the analyzed set: 57 transcript, 42 none, 4 partial, 1 live.
- The 30-day window is not dominated by this review. The cap means the totals cover 100 sessions, not all 225.

Source: `usage-30d.json`.

## Live registration at 2.4.5

Command:

```sh
OPENCODE_CONFIG_DIR=<scratch>/config \
opencode run --standalone --log-level info --print-logs --auto \
-m opencode-go/subq-savant-1.4-free#max "reply with the single word: ok"
```

- The local worktree plugin loaded at OpenCode 2.4.5.
- Registered 5 agents at the capture: spectre, operator, sicko, mnemonic, nocturna. `spectre-lean` is the sixth definition and ran in the outcome eval.
- Registered 85 skills.
- Registered 16 tools: comments, prose, routing, worktrees, stack, pr, history, canvas, brain, goal, solidjs, search, ripwire, skills, nocturna, papercuts.
- Registered 7 commands: `/pr`, `/effect-align`, `/wt`, `/drive`, `/babysit`, `/brain`, `/session-dag`.
- Registered hooks: session return, brain injection, search context, search guard, search measurement, Nocturna skill telemetry.
- The model replied `ok`.

The host also listed the cached GitHub plugin with the same ID. The local source was first, and the watcher events name the local worktree. The duplicate is a configuration issue for a live test, not a registration failure.

Source: `live-registration.txt`.

## Challenge findings (workers 1, 2, 5, 6)

- Routing: JEV judge 39/42 (92.9%) on blind rows, 0 negative fires. Lexical fallback 18/42 (42.9%), 7 of 8 negative fires. The tracked `spectre.json` decode failure and the whole-table alias abort are fixed in commit `6e6ab2f`. The lexical arm and the `model.resolve` guard remain. Source: `swarms/challenge/worker-1/decisions.json`.
- Skills: host listing all 85 descriptions costs 13,882 always-on tokens. The pushed catalog plus the on-demand tool costs 2,780. Ranker 88.1% hit@1, 81.3% held-out. Source: `swarms/challenge/worker-2/decisions.json`.
- Principles: descriptions route 118/124 rows · the rendered trigger block routes 10/124 (25.0% hit@1), and 22 of 32 leaves never win. Source: `swarms/challenge/worker-6/decisions.json`.
- Canvas: 198 tests pass. Host artifacts store and serve, but do not compose layouts or a terminal gallery. Source: `swarms/challenge/worker-5/decisions.json`.
- Dashboard: TUI panels cost 0 model tokens and 15,696 source. Host stats has no session scope and no per-tool tokens. RPC has no renderer. Keep TUI, artifact for session-dag. Source: `swarms/challenge/worker-5/decisions.json`.
- Visual: the 4,700 skill-body tokens are the skill half of canvas-artifacts. Merge the capability entry. Source: `swarms/challenge/worker-5/decisions.json`.

## Playbook migration

- 0 `tools.opencode.schedule_*` or `experimental.schedules` references remain in `skills/definitions` or `commands`.
- The 10 affected files use `tools.automation.create`, `.list`, `.pause`, `.delete` with trigger, action, and expires.
- 41 playbook and command tests pass after the migration.
- The live blind arm after the migration is 17/32 = 53.1%, with 9 of 28 skill tool calls off-catalogue.

## What is still unmeasured

- Live registration is measured at 2.4.5. No live execution of each tool, and no live model arm for the skill eval.
- No benchmark of per-tool token spend during real sessions. The TUI `tools`, `savings`, and `subagents` models exist but were not fed a live session here.
- The routing eval ran on the blind slice. The tuned slice was not run. The skill eval used `ripwire --eval-skills`, a lexical arm, and was not run against a live model. Blind skill routing is 22.2% hit@1.
- The 43 new rows are tuned, not blind. No blind row covers those playbooks, design, stack, or writing skills.
- The fresh blind2 batch is now tuned by the rewrite. A third batch is required before a blind claim.

## Useful source facts

- Push catalog is rendered into the `spectre` agent system prompt by `agents/definitions/spectre.ts` via `renderCatalog(definitions)`.
- `skills/catalog.ts` holds `CATALOG_TOKEN_CAP = 1_500`. The 120-character line limit is enforced in `test/skills/catalog.test.ts`.
- `tools/FOR_AGENTS.md` documents the 2.4.5 Code Mode rules: `INLINE_BUDGET = 0`, no pinning, namespace `spectre` on every tool, 120-character first line, 30–95 word description.
- `ctx.session.instructions.entry` is used by `skills/definitions/effect-best-practices/watch.ts` and `tools/definitions/brain/inject.ts`.
- `ctx.model.list/default` is used by `tools/definitions/routing/host.ts` and `guard.ts`.
- `ctx.permission.assert` is used by `tools/definitions/search`, `canvas`, and `nocturna`.
- `ctx.storage` is used by `search`, `papercuts`, and `nocturna`.
- `ctx.worktree.create/remove` is used by `tools/definitions/worktrees/index.ts`.
- `ctx.rpc(Goal.Definition).get` is used by `goal` and `worktrees` · this is a host RPC, not a plugin registration.
- No use of `ctx.experimental.artifact`, `ctx.experimental.automation`, `ctx.experimental.push`, `ctx.session.form`, `ctx.session.wait`, `ctx.session.interrupt`, `ctx.tool.call`, `ctx.vcs`, or `ctx.provider`.
