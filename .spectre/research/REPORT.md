# OpenCode v2.0.0 → v2.4.5 and the Spectre harness

## What now works

1. A persisted catalog of every release from v2.0.0 to v2.4.5: 55 versions, 967 feature/API/removal entries, 27 named gaps.
2. A persisted catalog of Spectre: 118 features, 24 capabilities, model-facing token costs, and OpenCode API dependencies.
3. An API diff read at both tags: 100 plugin/SDK changes, 15 breaking. No removed symbol is used by Spectre source.
4. A measured baseline: typecheck clean, 1,969 tests pass, 0 fail.
5. A measured token model: 178,643 tokens if every feature loads. The always-on skill catalog is 1,447 tokens, including 138 for the playbook ids. The always-on tool namespace is 200 tokens.
6. Skill routing measured blind. Blind6: 43 fair rows, 23 acceptable = 53.5%, and 15 exact = 34.9%. Blind7, the full writer recipe: 57 fair rows, 33 acceptable = 57.9%, and 24 exact = 42.1%. The two fresh batches agree. Without the playbook index blind6 is 22/43 and 13/43. The frozen 32-row slice is 71.9%, but that slice is tuned. Profiles: 95.2% live model, 92.9% JEV, 42.9% lexical.
7. A measured 30-day usage snapshot: 225 sessions in the window, 100 analyzed, 13,774 tool calls, 159 errors, 204 skill calls. The 7-day digest shows 10 of 85 skills loaded.
8. A working evidence dashboard, opened in a real browser with 0 console errors: `.spectre/research/dashboard/index.html`.
9. The routing config now decodes, and a missing alias degrades to a warning instead of failing the table. Commit `6e6ab2f`.
10. Live registration at OpenCode 2.4.5: 5 agents at the capture, 85 skills, 16 tools, 7 commands. `spectre-lean` is the sixth and ran in the outcome eval.
11. One architecture sketch per feature: 118 of 118, no gaps. 60 keep, 51 redesign, 7 measure-first.
12. The 30 stale schedule references are migrated to `tools.automation.*`. 0 remain. 41 playbook and command tests pass.
13. Task outcomes: seven tasks under three arms, 21/21 pass. On five single-session tasks the harness costs 2.3× and 3.4× more. A two-session handoff costs 3.6× and 3.7× less. A three-session chain costs 7.9× and 8.5× less. The advantage grows with each session boundary.
14. Three redesigns are implemented. `UNKNOWN` mergeability waits (`a6001b2`). The lexical judge is deleted (`44c2936`). The 30 schedule references moved to `tools.automation.*` (`342a334`). Principles was measured neutral.
15. The lean agent drops the catalog and keeps the tools and the brain. In a paired run it passes 5/5 single-session tasks at 389,310 tokens, 24% less than the full agent. It passes the three-session chain at 314,243 tokens, 12.3× less than bare. Its selection is weaker: 8/43 acceptable on blind6 against 23/43, so it is not the default.

## Do this next

1. The redesign list is exhausted for now. Three are implemented, three reclassified after live measurement, two are measure-first, one is neutral, and one is partial. The remaining live misses are 12 rival picks and 4 `none`, not category text, so another content rewrite has no evidence behind it.
2. Keep the full agent as the default. Lean selection is 18.6% acceptable on blind6 against 53.5%. Lean is opt-in for skill-free single-session tasks only.
3. Two batches confirm the writer recipe: first pass 51.2% and 54.8% fair, one re-ask recovers 24.4% and 28.9%, final 63.1% and 67.9%. The residual 31 and 27 are opaque ids. Further rounds are diminishing. The model gate failed the bar and is not integrated.

## Method

- Step 1 ran four changelog workers and one source-level API worker. Each wrote JSON and a report under `~/.local/share/spectre/opencode-v2-deep-dive/swarms/changelog/worker-*`. The merged result is in `.spectre/research/opencode-changelog/catalog.json`.
- Step 2 ran no model fleet: the inventory is deterministic. `spectre-catalog/build.ts` parses every declaration, `measure-tools.ts` imports the live tools and measures JSON Schema, and `evaluation/enrich.ts` separates model-facing tokens from source size.
- Step 3 ran six challenge workers, one per capability group. Each had the same evidence pack, the API diff, the capability map, and the source tree. This report uses their verdicts when they land · the table marks anything still pending.
- Every number in this report comes from a file in `.spectre/research/` or a command quoted in it. A claim without a measurement is marked `unmeasured`.

## Finding 1: the API is compatible · the risk is missed seams

The repo pins OpenCode 2.4.5. `bun run typecheck` exits 0 and `bun test` passes 1,955 tests. The API diff shows 15 breaking changes, including `Context.catalog` removal, `SessionDomain.rename`, `VcsDomain.branches`, `Skill.Info.location`, and required `projectID` on worktree create/remove. Spectre source does not use any removed symbol · the only matches are in the research corpus.

Two full runs passed 1,955/0 here. Worker 4 saw one failure in `eval/ablation/tests/loopback.test.ts`. That test passed in isolation and on a full rerun. Treat it as flaky, not a red baseline.

The missed seams are more important than the breakage:

| Host seam at 2.4.5 | Spectre use | Consequence |
| --- | --- | --- |
| `ctx.session.instructions.entry` | used by brain and effect watch | good · no prompt-cache churn |
| `ctx.model.list/default` | used by routing | good · keep |
| `ctx.permission.assert` | used by search, canvas, nocturna | good · keep |
| `ctx.worktree.create/remove` | used by `worktrees` | good · keep |
| `ctx.experimental.generate.decisions` | used by the routing judge | good · keep |
| `ctx.experimental.artifact` | not used directly · canvas calls `artifact_*` tools | works, but the provider seam is untested |
| `ctx.session.form` | unused | questions still use prose |
| `ctx.session.wait/interrupt` | unused | no live control of child work |
| `ctx.tool.call` | unused | tools re-implement host calls |
| `ctx.experimental.automation` | unused | Nocturna scheduling is manual |
| `ctx.experimental.push` | unused | no phone notification path |
| `ctx.provider`, `ctx.vcs` | unused | host data is read through config or `gh` |

Dev-only changes after v2.4.5 add a `classify` tool for decision models, a stateful Code Mode REPL, and a `PluginHost` base-context refactor. None ships in 2.4.5. The `classify` tool overlaps the routing judge · track it, do not target it yet.

## Finding 2: token cost is lazy, not small

| Surface | Loaded tokens | Always-on | Note |
| --- | ---: | ---: | --- |
| Skill bodies, 85 | 141,051 | 0 | only when chosen |
| Push skill bodies, 33 | 52,861 | 0 | 32 leaves + communication |
| Push catalog block | — | 1,272 | cap 1,500 |
| Pull skill bodies, 49 | 79,056 | 0 | hubs + pull |
| Tool definitions, 16 | 30,756 | 200 | description + JSON Schema |
| Commands, 7 | 3,427 | 0 | prompts |
| Agents, 5 | 3,409 | 0 | systems |
| TUI, 5 | 0 | 0 | source only |

The Code Mode catalog is 200 tokens because nothing is pinned and the namespace description names the tools. The 30,756 tool tokens are paid only when a tool definition is loaded. The five heaviest tools are `canvas` 7,916, `nocturna` 3,406, `brain` 2,603, `papercuts` 2,384, and `routing` 2,353.

The host's own skill listing would cost 13,882 always-on tokens for the 85 descriptions. The pushed catalog plus the on-demand skills tool costs 2,780. That is the measured reason the catalog is not a host listing. Source: worker 2, `decisions.json`.

The full skill catalog is 1,272 tokens, under the 1,500 cap. The 141,051 skill bodies are not paid up front. Any claim that "the harness costs 141K tokens" is wrong. The honest statement is: "the harness costs 1,272 tokens always, plus the bodies actually loaded".

## Finding 3: skill routing is weak on the blind slice

`bun run .spectre/research/evaluation/measure-skill-blind.ts` over 32 blind rows:

| Arm | hit@1 | hit@2 | MRR | AUC |
| --- | ---: | ---: | ---: | ---: |
| overlap | 3.7% | 25.9% | 0.197 | 0.252 |
| name | 14.8% | 22.2% | 0.246 | 0.474 |
| bm25-desc | 22.2% | 29.6% | 0.344 | 0.704 |
| bm25-full | 18.5% | 22.2% | 0.272 | 0.622 |
| random | 1.0% | 2.0% | 0.051 | 0.500 |

The honest skill number is the fresh blind4 batch. Two runs of the same prompt scored 14/60 = 23.3% and 17/60 = 28.3%, so one 60-row run moves about 5 points. The two-run estimate is 24/110 = 21.8% on positive rows. Descriptions hit 14.5%, and the ranker 21.8%. Push rows score about 25.9%. Pull rows score about 17.3%, below bm25-full at 23.1%. Most off-catalogue picks are external `ripwire-*` skills, so this is a naming contest, not a discovery gap. A blind judge then reviewed all 55 blind4 rows without seeing the labels or the picks. It found 20 off-scope labels, so 36.4% of the batch is noise. On the 35 fair rows the model is 13/35 = 37.1% exact and 18/35 = 51.4% acceptable. bm25-desc is 22.9% exact on the same rows. The reviewed slice is now the mechanical product of the raw slice and its review, and a test refuses drift.

A fresh batch 5 then tested five symptom-first trigger edits on 49 fair rows. New and old triggers both score 12/49 = 24.5% exact and 19/49 = 38.8% acceptable. The blind4 dev gain did not generalize. The misses split into 11 `none` answers, all pull playbooks, and 17 rival picks, mostly `ripwire-find-bug`. Trigger text is not the bottleneck.

Listing the 25 playbook ids in the catalog costs 138 net tokens. On blind5 dev it lifts acceptable picks to 27/49 = 55.1% and exact to 18/49. `none` falls from 11 to 4. Batch 6 tested it on 43 fresh rows. With the index the model scores 15/43 = 34.9% exact and 23/43 = 53.5% acceptable. Without it, 13/43 = 30.2% exact and 22/43 = 51.2% acceptable. The index wins 9 and loses 8, so the aggregate is not significant. It fixes playbook-shaped `none` answers and does little else.

A task-outcome eval runs seven deterministic tasks under three arms: bare, Spectre without a skill, and Spectre with the named skill loaded. All 21 runs pass. On the five single-session tasks the harness costs 2.3× and 3.4× bare. On the two-session handoff it costs 3.6× and 3.7× less over two runs. A three-session chain with two decisions widens the gap: bare 3.86M tokens, agent 451k (8.5× less), skill 490k (7.9× less). The bare agent rebuilds the project memory by hand, so the harness wins on cost, not capability.

Blind4 is 29 push and 26 pull. On the push rows the live model scores 7/29 (24.1%), and 20 of 28 skill tool calls pick an external `ripwire-*` skill. The failure is a head-to-head naming contest, not hidden discovery. The model prefers `ripwire-find-bug` and `ripwire-change-check` over the Spectre principles because their triggers name the symptom directly.

The frozen 32-row slice scored 23/32 (71.9%) after the trigger rewrite, up from 17/32 (53.1%) after the playbook migration and 16/32 (50.0%) before it. That slice is tuned, and the rewrite did not generalize to blind4. Under the default agent, the same model hits 5/32 (15.6%) with 25 of 26 skill tool calls off-catalogue. The default agent sees no push catalog, so that is the control. A one-line preference rule did not move the result and was reverted. Skill selection is not usable at this description quality.

A fresh 55-row batch was generated before any edit. Baseline: description arm 6/55 (10.9%), skills ranker 10/55 (18.2%). After rewriting 6 playbook descriptions and 6 trigger lines: description arm 9/55 (16.4%, AUC 0.873), skills ranker 15/55 (27.3%, MRR 0.332). The batch is now tuned. Treat the move as a development result, not a blind one.

A third 55-row batch was generated after the rewrite and was not used for tuning. It scored 10/55 (18.2%, AUC 0.847) on descriptions and 12/55 (21.8%, MRR 0.298) on the skills ranker. The batch has some keyword collisions, so this is a lower bound. Skill selection is still weak: roughly one prompt in five reaches the right skill.

The tuned corpus below is a different measurement and is not blind:

| Arm | hit@1 | hit@2 | MRR | AUC |
| --- | ---: | ---: | ---: | ---: |
| overlap | 66.0% | 77.8% | 0.746 | 0.770 |
| name | 6.9% | 12.3% | 0.141 | 0.238 |
| bm25-desc | 85.7% | 88.7% | 0.883 | 0.935 |
| bm25-full | 58.6% | 71.4% | 0.695 | 0.856 |
| for-routed | 53.7% | 68.0% | 0.662 | 0.900 |
| random | 1.0% | 2.0% | 0.052 | 0.500 |

Descriptions beat full text on tuned rows. The suite's only floor is AUC > 0.5. The original 178-row corpus scored 96.9%. Adding 43 coverage rows, one per uncovered skill, took it to 221 rows and 85.7% after the description rewrite. All 85 skills now have a row, but the 43 added rows are tuned, not blind.

The playbook rows are the weakest cluster: 15 wins in 33 permitted rows, and 18 playbook leaves never win. Verification is 1 of 4. Writing is 3 of 6. Domain-stack is 3 of 5. Design is 5 of 6. Principles are 119 of 125. These are description problems, not reasons to delete the leaves. The blind slice compounds the problem: only 6 of 27 blind prompts hit their skill.

Profile routing now has a blind result. On 50 rows with 42 scored, `lex:match` routes 18/42 (42.9%) and fires on 7 of 8 negatives. `jev` routes 39/42 (92.9%) with one abstain and no negative fires. `model:opencode-go/deepseek-v4.1-flash#high` routes 40/42 (95.2%) with no negative fires. Both model arms miss the same two rows, both `worker -> refactor` on a decided restructure.

The always-on trigger block is a weaker surface than the descriptions. Over the same 178 rows, BM25 over the 1,272-token trigger block wins 10 of 124 permitted principle rows (25.0% hit@1). Another 22 of 32 leaves never win their own row. Descriptions win 118 of 124 (95.2%). The catalog is cheap, but it is not a substitute for the description. Redesign the triggers from description vocabulary before adding tokens.

Worker 6 measured this with a script that renders the same trigger lines into the eval mirror. The result is in `swarms/challenge/worker-6/decisions.json` under `principles`.

## Finding 4: actual usage is thin and visibility is incomplete

`tools.spectre.nocturna({ action: "collect", days: 7, limit: 25 })`:

- 13 sessions, 644 tool calls, 2 errors, 1 compaction.
- 4.31M input, 160.6K output, 312.3K reasoning, 72.56M cache read.
- Top tools: `shell` 507, `read` 50, `execute` 27, `spectre.comments` 12, `subagent` 12, `edit` 7, `skill` 5.
- Next: `spectre.ripwire` 5, `spectre.prose` 4, `spectre.routing` 4, `spectre.worktrees` 4, `spectre.pr` 2.
- 10 distinct skills loaded. 75 of 85 did not load.
- Telemetry coverage: 2 live, 1 partial, 11 none.

The window is dominated by this review's own sessions and subagents. It shows what this harness did in one week, not a population estimate. The zero rows mean "not seen", not "unused by everyone".

## Finding 5: the routing config is invalid, and the fallback judge is weak

Worker 1 ran the routing path and found four defects. Two are fixed in commit `6e6ab2f`.

1. Fixed: the tracked `spectre.json` did not decode. `judge.endpoint` and `judge.key` were excess properties under the strict `Config` decode. A fresh clone got `status: "problems"`, and `guard.ts` stopped enforcing. The code never read either key.
2. Fixed: one stale alias aborted the whole table. `opencode-go/beam-free` is absent from the live catalogue. `kept.missing.length === 0` gated `modelsValid`, so a single missing alias returned `problems` instead of degrading to the profiles that resolve. The table now keeps the valid models and the order, and returns the missing aliases as warnings.
3. Open: the lexical fallback judge is weak. It routes 18 of 42 blind rows (42.9%) and fires on 7 of 8 negative prompts. The JEV primary routes 39 of 42 (92.9%) and fires on 0 negatives.
4. Open: the linked worktree reads main's `spectre.json`, which has no `match` lines, so neither judge can choose a profile.

The profile surface and the JEV arm earn their cost. The remaining redesign deletes or demotes the lexical arm and registers `experimental.model.resolve` for same-provider enforcement.

## Finding 6: three workflow defects

1. Worktrees assume the trunk is named `main`. `read.ts` matches only a branch named `main`, and `survey.ts` compares `origin/main`. A repository whose trunk is `master` returns an empty audit and refuses start. Worker 3 measured this on a temporary repository.
2. The goal playbooks still name a removed host surface. Four playbooks and `/drive` tell the reader to use `tools.opencode.schedule_*` or `experimental.schedules`. At 2.4.5 the replacement is the automation namespace. The tool contract stays, but the wake path is stale.
3. The stack classifier treats `UNKNOWN` mergeability as ready. On a real open PR it returned `clear` and `ready` while `gh` reported `UNKNOWN`. The same PR then read `CONFLICTING`/`DIRTY`. A fresh design types mergeability as `MERGEABLE`, `CONFLICTING`, or `UNKNOWN` and waits on `UNKNOWN`.
4. The playbooks drifted from the host tool names. Commit `0238a8f` fixed 13 `todolist` references and 2 `gh pr create` calls. The 30 `schedule_*` or `experimental.schedules` references are now migrated to `tools.automation.create`, `.list`, `.pause`, and `.delete`. Each carries trigger, action, and expires. 0 remain. 41 playbook and command tests pass.

## Verdict table

The challenge fleet finished with six workers. The table below is the merged verdict. Every row has at least one measurement or one named gap. All six architecture drafts are in `.spectre/research/challenge/`.

| Capability | Verdict | Why | Evidence | Source |
| --- | --- | --- | --- | --- |
| mode | keep | 4,543 loaded · 23 always-on · communication won 6/6 · no host equivalent | `worker-1/decisions.json` | worker 1 |
| routing | keep · lexical deleted | live model 40/42 (95.2%) · JEV 39/42 (92.9%) · lexical 18/42 (42.9%) · lexical arm deleted in `44c2936` | `routing-eval/routing-eval.json` | measured |
| skills-system | keep · live model 53.5% | catalog 1,447 + Code Mode tool 1,508 tokens · blind6 23/43 acceptable and 4 `none` · the 22.2% was the lexical arm, not the model | `skill-model-blind.json` | measured |
| agent-system | keep | 1,193 tokens · registration and permission rules pinned by 7 tests · host supplies the seam | `worker-2/decisions.json` | worker 2 |
| tool-system | keep | 30,756 loaded, 200 always-on · 39 no-pin/reachability tests · host owns registration and catalog | `worker-1/decisions.json` | worker 1 |
| search | keep | 8,478 loaded · 6,701 of it the ripwire body · 348 tests · host has grep/glob but no index | `worker-2/decisions.json` | worker 2 |
| worktrees | keep | 3,790 loaded · 93 tests · host covers create/remove, not state classification or session move · trunk bug | `worker-3/decisions.json` | worker 3 |
| goal-autonomy | redesign · done | 10,042 loaded · 33 tests · 30 schedule references moved to `tools.automation.*` in `342a334` · host `/goal` owns the loop | `worker-3/decisions.json` | worker 3 |
| brain-memory | keep | 4,308 loaded · 96 tests · 593 root / 246 worker injected tokens on a 56-claim brain | `worker-4/decisions.json` | worker 4 |
| nocturna-audit | keep | 5,115 loaded · 27 tests · host `Session.Info` covers totals, not per-message tally | `worker-4/decisions.json` | worker 4 |
| papercuts-friction | keep | 2,384 loaded · 18 tests · `ctx.storage` spans projects, host has no dedup/grouping | `worker-4/decisions.json` | worker 4 |
| history | keep | 2,440 loaded · 26 tests · real file: 9 commits, 8 bodies, blame, 0 problems | `worker-4/decisions.json` | worker 4 |
| canvas-artifacts | keep | 12,616 loaded · 198 tests · host artifacts store and serve, but do not compose layouts or a terminal gallery | `worker-5/decisions.json` | worker 5 |
| pr-stack | redesign · done | 7,683 loaded · 76 tests · composer sound · `UNKNOWN` mergeability now waits, typed in `a6001b2` | `worker-3/decisions.json` | worker 3 |
| prose-comments | keep | 8,829 loaded · comments 12 calls, prose 4 in 7 days · grammar 5/5 rows · no host prose lint | `usage-7d.json`, `prose-comments-architecture.md` | main |
| dashboard | keep | TUI panels cost 0 model tokens and 15,696 source · host stats lacks session scope and per-tool tokens · RPC has no renderer | `worker-5/decisions.json` | worker 5 |
| principles | redesign · measured neutral | trigger rewrite old vs new: both 12/49 exact and 19/49 acceptable on blind5 · trigger text is not the bottleneck | `worker-6/decisions.json` | worker 6 |
| playbooks | keep · live 7/14 acceptable | 36,308 loaded · blind6 5/14 exact and 7/14 acceptable · 15/33 was the lexical ranker · misses are rival picks and 3 `none` | `blind6-index.json` | measured |
| design | keep | 7,734 loaded · 5/6 on expanded rows · arena loses | expanded eval | measured |
| verification | keep · live 3/3 acceptable | 5,427 loaded · blind6 1/3 exact and 3/3 acceptable · 1/4 was the lexical ranker | `blind6-index.json` | measured |
| domain-stack | measure-first · live 2/5 | 21,375 loaded · blind6 2/5 exact and 2/5 acceptable · misses: elysia middleware to `reuse-first`, opencode-platform to `opencode`, typescript any to `none` | `blind6-index.json` | measured |
| writing | measure-first · live 2/4 | 6,928 loaded · blind6 0/4 exact and 2/4 acceptable · misses: technical-writing to `none`, why to `orient` | `blind6-index.json` | measured |
| visual | merge | 4,700 bodies are the skill half of canvas-artifacts; a separate capability double-counts them | `worker-5/decisions.json` | worker 5 |
| evals | redesign · partial | 1,203 tokens · playbook says no transcript store, host has `session.context` · typed Choice/Score questions fit the judge · suite green, read-set change open | `worker-4/decisions.json` | worker 4 |

Three redesigns are implemented and measured: routing, goal-autonomy, and pr-stack. Principles was measured neutral. Skills-system, playbooks, and verification are reclassified: their premises were lexical numbers, and the live model sits at 53.5%, 7/14, and 3/3. Domain-stack and writing are measure-first, because their live misses are rival picks and `none`. Evals is partial.

Capabilities overlap where one feature serves two jobs. The unique total is 178,643 tokens. The three workflow capabilities share `playbook-autopilot-stack` (1,671), so their union is 19,844, not 21,515. The capability map now records `sharedFeatures` for every row.

## Per-feature sketches

All 118 features have a sketch in `features/feature-sketches.json` and `feature-sketches.md`. The fit split is 60 keep, 51 redesign, and 7 measure-first. The redesign count is driven by 30 principle triggers, 14 domain descriptions, and five workflow tools/commands. Each sketch states two usages, the data it owns, the OpenCode seam, its modules, one alternative that lost, and its evidence.

## Architecture rule

The harness already has the right host seams for the capabilities that survive:

- A skill is a `Skill.Info` registered through `ctx.skill.transform` · its body loads on demand. The catalog is a prompt block, not a tool schema.
- A tool is a `Tool.Info` registered through `ctx.tool.transform` · it joins Code Mode unless `codemode: false`. Unpinned tools are found with `search`, not listed inline.
- A persistent instruction is `ctx.session.instructions.entry`, not a system-prompt edit.
- A model policy is `ctx.model` plus `spectre.json`, not a model id in a skill body.
- A worktree is `ctx.worktree`, not a second git implementation.
- A published page is `ctx.experimental.artifact`, not a second artifact server.
- A metrics snapshot is an artifact plus the TUI's existing `SessionMessageInfo` readers, not an RPC method until a metric must stream or mutate.

## Dashboard decision

The product dashboard stays in the TUI. The research evidence dashboard is an artifact.

- The three TUI panels derive per-tool and per-profile usage from `SessionMessageInfo` (`tui/tools/usage.ts`, `tui/subagents/usage.ts`, `tui/savings/usage.ts`). They cost 0 model tokens and 15,696 source tokens.
- The host stats endpoint has no session scope and its per-tool record has no token field. A static artifact cannot replace the panels for per-session attribution.
- `session-dag` stays an artifact because a zoomable graph has no TUI renderer. `tools.spectre.canvas` already publishes through the host `artifact_*` tools.
- RPC has no metrics consumer and no renderer. Add RPC only when a metric must update while a run is in flight without a new tool call, or must change configuration.
- The research dashboard in this directory is separate: it is a static evidence page for this review, not a product feature. A real browser rendered it with 0 console errors.

## Gaps

1. The routing eval ran on the blind slice. The tuned slice was not run.
2. All 85 skills have a row, but the 43 added rows are tuned, not blind. Blind skill routing is 22.2% hit@1.
3. Live registration is measured. No live execution of each tool at 2.4.5.
4. v2.0.0–v2.0.25 are commit-derived, not reviewed release notes.
5. v2.0.0, v2.0.16, v2.0.18, and v2.1.1 have no catalogued entry · each is named in `catalog.json.gaps`.
6. The 7-day usage window is dominated by this review. The 30-day window is not, but its digest caps at 100 of 225 sessions.
7. Dev-only changes after v2.4.5 (classify tool, stateful Code Mode REPL, PluginHost base context) are noted but not targeted.
8. The ripwire skill body is 6,701 tokens, 79% of the search capability. `ripwire --help` is 22,445 characters, about 5,611 tokens, so the body adds only about 1,090 tokens over the help. The body's unique content is workflow prose. That value is still unmeasured.

## Files

| File | Use |
| --- | --- |
| `.spectre/research/opencode-changelog/catalog.json` | 967 changes by version, kind, area, impact |
| `.spectre/research/opencode-changelog/api-diff.json` | 100 API changes, 15 breaking |
| `.spectre/research/spectre-catalog/catalog.enriched.json` | 118 features, model and source tokens |
| `.spectre/research/evaluation/capabilities.json` | 24 capabilities with feature lists and costs |
| `.spectre/research/evaluation/evidence.md` | frozen measurements and gaps |
| `.spectre/research/challenge/worker-1..6/decisions.json` | six challenge verdicts, measurements, host overlap, API risk |
| `.spectre/research/challenge/worker-*/architecture.md` | six-part architecture sketches per capability |
| `.spectre/research/features/feature-sketches.json` | one sketch per feature: usage, data, seam, modules, rationale, fit, evidence |
| `.spectre/research/features/feature-sketches.md` | the same sketches in readable form |
| `.spectre/research/challenge/worker-*/report.md` | exact commands and outputs behind each verdict |
| `.spectre/research/evaluation/prose-comments-architecture.md` | the one sketch the fleet did not cover |
| `.spectre/research/evaluation/skill-routing.txt` | raw routing table |
| `.spectre/research/evaluation/usage-7d.json` | 7-day usage snapshot, the digest with per-skill names |
| `.spectre/research/evaluation/usage-30d.json` | 30-day usage snapshot: 225 sessions, 100 analyzed, 13,774 tool calls |
| `.spectre/research/dashboard/index.html` | evidence dashboard |
| `.spectre/research/dashboard/screenshot.png` | full-page render |
| `.spectre/research/README.md` | how to regenerate everything |
