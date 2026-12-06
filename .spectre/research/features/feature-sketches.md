# Per-feature architecture sketches

Expected 118 features. Written 118. Gaps 0.

| Fit | Count |
| --- | ---: |
| keep | 60 |
| redesign | 51 |
| merge | 0 |
| delete | 0 |
| measure-first | 7 |

| Kind | Count |
| --- | ---: |
| agent | 5 |
| command | 7 |
| skill | 85 |
| tool | 16 |
| tui | 5 |

## agent:mnemonic

- Fit: keep
- Usage: Sweep this project's brain and reconcile stale claims. / Seed brain neurons from what the code cannot show.
- Data: The brain ledger at .spectre/brain/neurons/<ulid>.md and synapses.ndjson, plus the sweep outcome words cold, seeded, and partial; it owns the only brain edit allow.
- Seam: ctx.agent.transform at packages/plugin/src/effect/agent.ts:5-19 plus the ordered permission rules from agents/index.ts; writes go through tools.spectre.brain.
- Modules: agents/definitions/mnemonic.ts, agents/index.ts, agents/definitions/definition.ts, test/agents/permissions.test.ts
- Rationale: A curation sweep scans hundreds of notes, which no asking session can afford in context, and the one-writer invariant lives in the rule order rather than in prose. Alternative that lost: let any session write the brain directly, which deletes the only enforcement that mnemonic is the sole writer.
- Evidence: 507 model tokens; only mnemonic receives the edit allow after the deny, asserted by 7 passing tests in test/agents/permissions.test.ts; the brain suite adds 96 passing tests (worker-4 decisions.json).

## agent:nocturna

- Fit: keep
- Usage: Audit last week's sessions for wasted tokens. / Find where Spectre drops rules or misuses the host.
- Data: Rolling 7-day session digests, skill telemetry, papercut rollups, and per-session watermarks in ctx.storage; read-only unless the prompt asks for a fix.
- Seam: ctx.agent.transform subagent at packages/plugin/src/effect/agent.ts:5-19; evidence comes from the nocturna tool reading ctx.session, ctx.storage, and ctx.permission (the ctx names in the catalog are prompt instructions, not calls).
- Modules: agents/definitions/nocturna.ts, tools/definitions/nocturna, test/tools/nocturna.test.ts, test/tools/nocturna-telemetry.test.ts
- Rationale: An audit replays many sessions, and that context belongs in a child session rather than the session being audited. Alternative that lost: a nocturna skill loaded by the asking session, which pays the replay in the very context it is measuring. Host /stats covers time-range aggregation but not per-session anomaly ranking or skill telemetry.
- Evidence: 1,709 model tokens, the largest agent prompt; nocturna tool plus agent costs 5,115 loaded tokens; 27 nocturna tests pass; no live audit run exists (worker-4 gap).

## agent:operator

- Fit: keep
- Usage: Delegate the file reading to a cheap model. / Run this mechanical refactor without loading the Spectre hub.
- Data: No store; the definition owns its subagent system prompt and its delivery and escalation contract (STATUS, REASON, TOUCHED, RECOMMENDED_NEXT).
- Seam: ctx.agent.transform at packages/plugin/src/effect/agent.ts:5-19; named as a profile agent by tools.spectre.routing and the model-router skill.
- Modules: agents/definitions/operator.ts, agents/index.ts, skills/definitions/model-router, tools/definitions/routing
- Rationale: Routing spawns a worker for mechanical and search tasks that must not pay the spectre-mode and communication bootstrap. Alternative that lost: route those tasks to the spectre agent, which forces hub reads on work that needs neither.
- Evidence: 437 model tokens; agent registration tests assert operator.mode is "subagent" and its data-root and brain rules; live registration at 2.4.5 listed operator.

## agent:sicko

- Fit: keep
- Usage: Clean the comments out of this diff. / Audit these files for comment rot before I merge.
- Data: A report of deleted comments, MUST KILL symbols, deletion count, and skips; it consumes comments and history tool output but owns no persistent store.
- Seam: ctx.agent.transform subagent registration at packages/plugin/src/effect/agent.ts:5-19; spawned by the code-hygiene skill through the host subagent tool.
- Modules: agents/definitions/sicko.ts, skills/definitions/code-hygiene, tools/definitions/comments, tools/definitions/history
- Rationale: Comment judgment wants a fresh adversarial reader with a fixed keep list, so the author is not grading their own prose. Alternative that lost: fold the keep list into the code-hygiene skill and have the asking session self-review, which removes the fresh perspective and the cheap model route.
- Evidence: 583 model tokens; code-hygiene names sicko as the judge it spawns; test/agents/permissions.test.ts keeps it a subagent with a brain deny (7 pass).

## agent:spectre

- Fit: keep
- Usage: Turn on Spectre mode for this task. / A routed task should run under the Spectre agent.
- Data: The Agent.Info system prompt (173 model tokens) plus the rendered push-skill catalog (1,272 always-on tokens under the 1,500 cap).
- Seam: ctx.agent.transform(editor.update) at packages/plugin/src/effect/agent.ts:5-19 and Agent.Info at packages/schema/src/agent.ts:29-46, driven by agents/index.ts.
- Modules: agents/definitions/spectre.ts, agents/index.ts, skills/catalog.ts, skills/definitions
- Rationale: The mode disposition must travel with the agent that acts on it, and the catalog is rendered once into that prompt. Alternative that lost: put the same text in Agent.Info.instructions or every session's system prompt, which makes the 1,272-token catalog always-on for sessions that never select a skill.
- Evidence: 173 model tokens; push catalog block 1,272 always-on tokens under the 1,500-token cap; live registration at OpenCode 2.4.5 listed spectre among 5 agents (evidence.md token table and live-registration.txt).

## command:babysit

- Fit: redesign
- Usage: Type /babysit 412 to drive a PR stack to merge-ready without merging it. / Type /babysit with no numbers to take the whole open stack as the goal.
- Data: A prompt body that names the tools.spectre.stack verdict as the predicate, arms tools.spectre.goal, and follows playbook-babysit without a second loop.
- Seam: ctx.command.transform(editor.add) via CommandDefinition at packages/plugin/src/effect/command.ts:10-24; the prompt is delivered through ctx.session.prompt.
- Modules: commands/definitions/babysit/index.ts, commands/definitions/babysit/prompt.md, skills/definitions/playbook-babysit
- Rationale: The command is the goal-shaped entry to the stack procedure and stops at merge-ready. The alternative that lost is a merge loop, which the stack contract explicitly does not authorize.
- Evidence: 839 model tokens; 8 tests in test/commands/drive.test.ts cover /drive and /babysit; prompt.md:17 names experimental.schedules and tools.opencode.schedule_create, both absent or diagnosed removed at v2.4.5.

## command:brain

- Fit: keep
- Usage: Type /brain to publish the project connectome from .spectre/brain. / Type /brain with a neuron prefix to focus the published connectome on one claim.
- Data: A prompt body that calls tools.spectre.canvas({ action: publish | update, content: { kind: brain, focus? } }) and reports the artifact id and url.
- Seam: ctx.command.transform(editor.add) at packages/plugin/src/effect/command.ts:10-24; the resulting artifact is created through the host artifact tool selected by canvas/publish.ts.
- Modules: commands/definitions/brain/index.ts, commands/definitions/brain/prompt.md, tools/definitions/canvas/brain.ts
- Rationale: It is the one-word entry to the canonical brain canvas and forbids custom HTML. The alternative that lost is a hand-built HTML page, which would drift from the connectome renderer.
- Evidence: 248 model tokens; 2 tests pass in test/commands/brain.test.ts.

## command:drive

- Fit: redesign
- Usage: Type /drive make the retry queue pass its tests to run one task to a stated exit predicate. / Resume a paused drive and read the ledger before taking the next unit.
- Data: A prompt body that collects one objective, one predicate, and one check, then calls tools.spectre.goal({ action: arm }) and the playbook-autonomous-run procedure.
- Seam: ctx.command.transform(editor.add) via CommandDefinition at packages/plugin/src/effect/command.ts:10-24; the prompt is delivered through ctx.session.prompt.
- Modules: commands/definitions/drive/index.ts, commands/definitions/drive/prompt.md, skills/definitions/playbook-autonomous-run
- Rationale: It is the goal-shaped entry to the autonomous run and delegates all deterministic checks to tools.spectre.goal. The alternative that lost is a second loop in the command, which would duplicate the host goal reviewer.
- Evidence: 927 model tokens; 8 tests pass in test/commands/drive.test.ts; prompt.md:52 tells the caller to use tools.opencode.schedule_create, and git grep schedule_create at v2.4.5 returns nothing.

## command:effect-align

- Fit: keep
- Usage: After an Effect bump, re-align effect-best-practices with the installed build. / When the pin moved but the version stamp did not, run the compiler-led repair.
- Data: A prompt body that reads the pin, installed version and stamp, runs the probe typecheck, fixes the body and probe, then moves the stamp and re-runs the version test.
- Seam: ctx.command.transform(editor.add) at packages/plugin/src/effect/command.ts:10-24; the procedure edits skills/definitions/effect-best-practices/verified.ts and its probe.
- Modules: commands/definitions/effect-align/index.ts, commands/definitions/effect-align/prompt.md, skills/definitions/effect-best-practices
- Rationale: The failure mode is a moved symbol, not a wrong sentence, so the compiler must lead the repair. The alternative that lost is a prose checklist, which cannot name the symbol the new build broke.
- Evidence: 688 model tokens; registration is asserted in test/commands/pr.test.ts and the version stamp is checked by test/skills/effect-watch.test.ts and test/skills/preload.test.ts; no behavior test for the command.

## command:pr

- Fit: keep
- Usage: Type /pr to stage the branch files, commit, push without force, and open one pull request. / Type /pr --no-review to skip the interrogate and code-hygiene review on a large diff.
- Data: A prompt body plus a preflight block (branch, base, signing and ripwire state), the attached playbook-opening-a-pr skill, and a direct tools.spectre.pr call with structured fields.
- Seam: ctx.command.transform(editor.add) at packages/plugin/src/effect/command.ts:10-24; the command attaches a Skill.ID and appends ctx.session.get-derived preflight via promptCommand.
- Modules: commands/definitions/pr/index.ts, commands/definitions/pr/prompt.md, commands/definitions/pr/preflight.ts, skills/definitions/playbook-opening-a-pr
- Rationale: It is the branch-to-PR on-ramp and replaces redundant git and ripwire discovery with one preflight block. The alternative that lost is a bare gh pr create prompt, which loses the review gate and the body contract.
- Evidence: 367 model tokens; 8 tests pass in test/commands/pr.test.ts.

## command:session-dag

- Fit: keep
- Usage: Type /session-dag to publish an interactive DAG of the current session's active context. / Type /session-dag ses_... to publish another session's DAG.
- Data: A prompt body that calls tools.spectre.canvas({ action: publish | update, content: { kind: session, sessionID? } }) and reports the artifact id and url.
- Seam: ctx.command.transform(editor.add) at packages/plugin/src/effect/command.ts:10-24; the DAG renderer is tools/definitions/canvas/session.ts and the artifact is the host artifact tool.
- Modules: commands/definitions/session-dag/index.ts, commands/definitions/session-dag/prompt.md, tools/definitions/canvas/session.ts, tools/definitions/canvas/session-graph.ts
- Rationale: It is the one-word entry to the session DAG and keeps the session id parsing out of the canvas tool. The alternative that lost is a skill that tells the model to build HTML, which duplicates the shared DAG renderer.
- Evidence: 142 model tokens, the lightest command; registration is asserted in test/commands/pr.test.ts and the canvas session renderer has test/canvas/session.test.ts, but no behavior test for the command.

## command:wt

- Fit: keep
- Usage: Type /wt fix-login to open the branch worktree and start work there. / Type /wt and describe the change when the caller wants the worktree named for it.
- Data: A prompt body that reads the name from the The user added: marker and calls tools.spectre.worktrees({ action: start, name }).
- Seam: ctx.command.transform(editor.add) via CommandDefinition at packages/plugin/src/effect/command.ts:10-24; promptCommand dispatches through ctx.session.prompt.
- Modules: commands/definitions/wt/index.ts, commands/definitions/wt/prompt.md
- Rationale: The command is the one-token entry point to the worktree tool and keeps the naming rule out of the tool schema. The alternative that lost is raw git worktree add, which creates the directory but leaves the session in the old tree.
- Evidence: 216 model tokens; 9 tests pass in test/commands/wt.test.ts.

## skill:architect

- Fit: keep
- Usage: We're about to add a second caller to this module and I don't want to lock in the wrong shape. / Sketch the types, signatures, and module boundaries before you write the parser.
- Data: A design sketch: types, signatures, module boundaries, and a per-phase todolist. Nothing persists; the sketch is thrown away when the implementation keeps fighting it.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts` at v2.4.5); the procedure drives the host `todowrite` tool and `tools.spectre.history`.
- Modules: skills/definitions/architect/index.ts, skills/definitions/architect/SKILL.md
- Rationale: Owns the moment before code exists, when a wrong shape costs nothing to discard. Alternative that lost: leave it to `principle-foundational-thinking`; that leaf states the check, not the sketch, agree, and scrap procedure.
- Evidence: 1,424 model tokens; its one judged row wins (1/1 bm25-desc); loaded in the 7-day usage window. No ablation proves the sketch changes an outcome.

## skill:arena

- Fit: redesign
- Usage: I want three different models to answer this design question and pick the strongest answer. / Give me a few takes on this layout from different models before we commit.
- Data: N candidate answers to one framed prompt, a three-to-six criterion rubric, the seat/model list from `tools.spectre.routing`, and the grafted base answer.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; the procedure drives the host `subagent` tool (`packages/core/src/tool/plugin/subagent.ts`) and `tools.spectre.routing`.
- Modules: skills/definitions/arena/index.ts, skills/definitions/arena/SKILL.md
- Rationale: Owns synthesis across models when one attempt would lock in the wrong shape. Alternative that lost: `interrogate`, which reviews an artifact that already exists; arena has no artifact yet and its output is a synthesis.
- Evidence: 1,294 model tokens; loses its one judged row to `interrogate` (0/1 bm25-desc) and fires on one negative prompt.

## skill:automate-me

- Fit: redesign
- Usage: I keep asking for the same commit message format, can we make that automatic? / Turn my review habits into a skill the agent applies without being asked.
- Data: One personal skill folder with a `SKILL.md`, mined from commit history, installed skills, and the reader's answers; a rule the evidence does not carry is dropped.
- Seam: `ctx.skill.transform` registers the body; its output lands in a host skill directory watched by `SkillScan.scan` (`packages/core/src/config/plugin/skill-scan.ts` at v2.4.5).
- Modules: skills/definitions/automate-me/index.ts, skills/definitions/automate-me/SKILL.md
- Rationale: Owns person-shaped conventions that no repository document states. Alternative that lost: `playbook-authoring-a-skill`, which owns voice and length once the rules are known; it does not mine history or interview the reader.
- Evidence: 1,301 model tokens; loses its one judged row to `ripwire-quality-bar` (0/1 bm25-desc). No judged row covers the mining output.

## skill:blast-radius

- Fit: redesign
- Usage: I changed the events schema and now half the dashboards are red; what else does this break? / What does changing this config value take with it somewhere I didn't touch?
- Data: A ranked breakage list beyond the caller graph, plus one safety fact proven by running the real code. The diff and `ripwire.impact` output are inputs, not the deliverable.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; the procedure drives `ripwire.impact`/`ripwire.edit_check` and the host `shell` tool (`packages/core/src/tool/plugin/shell.ts`).
- Modules: skills/definitions/blast-radius/index.ts, skills/definitions/blast-radius/SKILL.md
- Rationale: Owns breakage the symbol index cannot see: wire formats, columns, flags, other languages. Alternative that lost: `ripwire.impact` alone; that is the one-command caller list, not the proof.
- Evidence: 1,397 model tokens; loses its one judged row to `communication` (0/1 bm25-desc); no ablation or scenario covers it.

## skill:bro

- Fit: keep
- Usage: Explain that last paragraph like I'm not a compiler person. / Say that again without the jargon.
- Data: A plain restatement of the previous turn: every fact and caveat kept, every term the reader would have to look up removed.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts` at v2.4.5).
- Modules: skills/definitions/bro/index.ts, skills/definitions/bro/SKILL.md
- Rationale: Owns the single-turn rewrite, not the document or the message shape. Alternative that lost: fold it into `communication`; that skill owns the shape of a report and is loaded for every reply, while bro is a 204-token rewrite called once.
- Evidence: 204 model tokens, the cheapest in the set; its one judged row wins (1/1 bm25-desc) and it has no negative fire.

## skill:canvas

- Fit: redesign
- Usage: Make me a page that shows what this endpoint returns. / Turn this findings report into something I can open and come back to.
- Data: An OpenCode artifact of kind report, board, page, or diagram. Publish returns an `art_` id and relative URL; a later update replaces that same artifact.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; publishing goes through `tools.spectre.canvas` (`tools/definitions/canvas/index.ts`) and the host artifact store.
- Modules: skills/definitions/canvas/index.ts, skills/definitions/canvas/SKILL.md
- Rationale: Owns artifact identity and the report/page/board choice for a standalone visual. Alternative that lost: write an HTML file; the host artifact keeps the id and URL, a file has no handle the next turn can update.
- Evidence: 1,559 model tokens; wins 3 of 5 judged rows, loses 2 to `principle-prove-it-works` and `pr-canvas`, and fires on one negative prompt. `bun test test/canvas` measures 187 pass.

## skill:code-hygiene

- Fit: keep
- Usage: these comments only restate the function name, strip them and keep the ones that explain why / the diff has commented-out code and a stale lint suppression, clean it before I open the PR
- Data: The vetted comment inventory from `tools.spectre.comments` (`hits {file,line,kind,text}`, `total`, `suppressions`, `errors`) and Sicko's report; the skill owns the accept/reject list and the root-cause fix, not the inventory.
- Seam: `ctx.skill.transform` (`packages/plugin/src/effect/skill.ts`) for registration; it drives the host `subagent` tool (`packages/core/src/tool/plugin/subagent.ts`) and the Spectre `comments` tool through Code Mode `execute`.
- Modules: skills/definitions/code-hygiene/index.ts, skills/definitions/code-hygiene/SKILL.md, skills/catalog.ts, agents/definitions/sicko.ts, tools/definitions/comments/index.ts
- Rationale: Owns the pass that spawns Sicko, vetoes its wrong calls, fixes the survivors at the root, and offers to encode a claimed constraint. Alternative that lost: let `tools.spectre.comments` stand alone; it inventories hits but cannot judge or encode.
- Evidence: 1317 model tokens; description arm 2/3, trigger arm 2/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); `spectre.comments` was called 12 times in the 7-day window.

## skill:communication

- Fit: redesign
- Usage: that answer was three screens long, just give me the next command / we are stuck on the staging key, tell me what you need from me
- Data: The eleven stable rules and six reader facts in SKILL.md plus the catalog record `{ tier: "push", group: "communication", trigger }`; it owns the shape of the reply: next action first, numbered steps, and options with a recommendation. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/communication/index.ts, skills/definitions/communication/SKILL.md, skills/catalog.ts
- Rationale: Owns the message that crosses back when the work is done, blocked, or waiting, and stays on until the reader says stop. Alternative that lost: fold it into `grammar`; grammar fixes a sentence, this decides what the message leads with.
- Evidence: 2712 model tokens; description arm 6/6, trigger arm 0/6 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); loaded in the 7-day window.

## skill:create-verification-skill

- Fit: redesign
- Usage: The repo has tests but nobody has actually clicked the app; build a way to prove it works. / Write a skill that starts the service, drives the checkout flow, and tears it down.
- Data: A verification skill with launch, drive, capture, and teardown steps, plus a `features/` map, written for an agent reading cold.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; the produced skill is a host-discovered `SKILL.md` via `SkillScan.scan` (`packages/core/src/config/plugin/skill-scan.ts` at v2.4.5).
- Modules: skills/definitions/create-verification-skill/index.ts, skills/definitions/create-verification-skill/SKILL.md
- Rationale: Owns the app-level proof a unit suite cannot give. Alternative that lost: extend the test suite; a test asserts on internals, while this drives the surface a user touches.
- Evidence: 1,368 model tokens; loses its one judged row to `playbook-autopilot-stack` (0/1 bm25-desc). No verification skill exists in this repo to measure the output.

## skill:diagram

- Fit: keep
- Usage: Chart this data with d3. / Show me the distribution of the response sizes.
- Data: One Mermaid source for structure or a d3 page for statistics, plus the takeaway sentence; published as a canvas artifact with its id and relative URL.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; publishing goes through `tools.spectre.canvas`, which attaches `vendor/d3.min.js` and renders Mermaid at publish time.
- Modules: skills/definitions/diagram/index.ts, skills/definitions/diagram/SKILL.md
- Rationale: Owns mark choice and the single figure. Alternative that lost: `canvas`; that owns the standalone page and never picks a mark, while diagram exists to choose line, bar, scatter, or histogram before drawing.
- Evidence: 1,675 model tokens; wins all 5 judged rows (5/5 bm25-desc); `bun test test/canvas` measures 187 pass.

## skill:effect-best-practices

- Fit: redesign
- Usage: The effect pipeline refactor is failing typecheck and I can't figure out the layer composition. / Should this be a Schema.TaggedError caught with catchTag, or a plain error channel?
- Data: The Effect 4.1.0 spelling for Schema, branding, TaggedError/catchTag, Context.Service and Layer, provide/merge, forkScoped, and Config; plus `verified.ts` and the version watcher entry.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; `watch.ts` writes `ctx.session.instructions.entry` (`packages/plugin/src/effect/session.ts`) when the pin moves, and the preload attaches the body.
- Modules: skills/definitions/effect-best-practices/index.ts, skills/definitions/effect-best-practices/SKILL.md, skills/definitions/effect-best-practices/probe.ts, skills/definitions/effect-best-practices/verified.ts, skills/definitions/effect-best-practices/watch.ts
- Rationale: Owns the version-stamped spelling for the exact pin, so a near-miss is not rediscovered every session. Alternative that lost: the external `effectts-skills` repo; it is not pinned to 4.1.0 and cannot be drift-tested against this repo's exports.
- Evidence: 2,718 model tokens; wins its one judged row but captures 3 other skills' rows (hygiene, multi-phase plan, teach). `bun test test/skills/effect-version.test.ts test/skills/effect-watch.test.ts test/skills/preload.test.ts` measures 47 pass.

## skill:elysia-best-practices

- Fit: measure-first
- Usage: The Elysia service is throwing validation errors on the /orders route again. / Add JWT auth and an OpenAPI plugin to this Elysia server.
- Data: A 54-file reference corpus: route, validation, lifecycle, macro, plugin, testing, websocket, and deployment references; 16 examples; 15 integrations; 11 plugins; and the llms.txt source of truth.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts` at v2.4.5); the body points at `elysiajs.com/llms.txt` as the upstream source.
- Modules: skills/definitions/elysia-best-practices/index.ts, skills/definitions/elysia-best-practices/SKILL.md, skills/definitions/elysia-best-practices/references/, skills/definitions/elysia-best-practices/examples/, skills/definitions/elysia-best-practices/integrations/, skills/definitions/elysia-best-practices/plugins/, skills/definitions/elysia-best-practices/patterns/
- Rationale: Owns the Elysia map and its versionless upstream corpus. Alternative that lost: one SKILL.md restating the API; the reference set is 54 files and the skill's job is to route to the right one.
- Evidence: 3,239 model tokens for the body; its one judged row wins (1/1 bm25-desc). The folder is 161,976 bytes (~40.5k tokens) if the references are loaded, and no judged body-level row exists. First measurement: a present/stripped task on an Elysia route change.

## skill:figure-it-out

- Fit: measure-first
- Usage: There's no playbook for this migration; write the steps first. / This is a change nobody can review in one sitting, so lay out the units and checks.
- Data: A written workflow with phases, per-unit predicates, and a commit trail; no persistent record beyond the plan and the commits.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; it drives the host `todowrite` tool and the repository's commit trail.
- Modules: skills/definitions/figure-it-out/index.ts, skills/definitions/figure-it-out/SKILL.md
- Rationale: Owns the sequence when no bundled procedure fits. Alternative that lost: force the task into `playbook-feature`; that playbook assumes the shape is known, while this one writes the shape.
- Evidence: 1,352 model tokens; wins its one judged row (1/1 bm25-desc). No ablation proves a written workflow beats free-form execution. First measurement: a present/stripped scenario in `eval/ablation/`.

## skill:grammar

- Fit: redesign
- Usage: this paragraph makes me read it three times to find who validates what / the README is a wall of noun headings and semicolons, rewrite it
- Data: The ASD-STE100 rewrite rules plus the `tools.spectre.prose` finding categories (semicolon, phrasal verb, nominalization, marketing adjective, length, passive voice); the skill owns the rewrite, the tool owns the mechanical check.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/grammar/index.ts, skills/definitions/grammar/SKILL.md, skills/catalog.ts, tools/definitions/prose/index.ts
- Rationale: Owns the standard for how text reads and the tells the standard does not cover. Alternative that lost: delete the skill and keep `tools.spectre.prose`; the tool flags a pattern but does not state the rewrite.
- Evidence: 5371 model tokens; description arm 5/5, trigger arm 1/5 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); `spectre.prose` was called 4 times in 7 days.

## skill:how

- Fit: measure-first
- Usage: Walk me through how the billing service works end to end. / Explain this subsystem so I can change it without breaking it.
- Data: A subsystem walkthrough: trigger, flow, file map, and the traps a newcomer would hit. No artifact; the answer is the deliverable.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; it reads with `ripwire.explore` and `tools.spectre.history`.
- Modules: skills/definitions/how/index.ts, skills/definitions/how/SKILL.md
- Rationale: Owns the explanation for a reader who already has the code. Alternative that lost: `teach`; that starts one level earlier for a reader without the code, while how assumes the code is in front of them.
- Evidence: 1,476 model tokens; wins its one judged row (1/1 bm25-desc). No rubric or ablation covers explanation quality; `tools.spectre.history` is covered by 23 passing tests in `test/history`.

## skill:interrogate

- Fit: redesign
- Usage: Put this diff in front of a few reviewers and tell me what actually matters. / Tear apart this migration plan before we spend two weeks on it.
- Data: Reviewer verdicts on one fixed artifact, sorted into act-on, consider, and noise. The artifact is the input, not the output.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; it fans out through the host `subagent` tool (`packages/core/src/tool/plugin/subagent.ts`) and `tools.spectre.routing`.
- Modules: skills/definitions/interrogate/index.ts, skills/definitions/interrogate/SKILL.md
- Rationale: Owns adversarial review of an existing artifact. Alternative that lost: `arena`; arena synthesizes candidate answers, while interrogation already has the artifact and needs verdicts.
- Evidence: 1,474 model tokens; wins its one judged row but captures 2 other skills' rows (`arena`, `playbook-feature`) in the bm25-desc arm; loaded in the 7-day usage window.

## skill:look-first

- Fit: keep
- Usage: I have never opened this repo, which file should I read first / cold start in the billing subsystem, where is the current meaning
- Data: The `ripwire --rank-by=churn --top-k=15` ranking and the file it names; no stored state, and the ranking is a hypothesis until the file is read.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/look-first/index.ts, skills/definitions/look-first/SKILL.md, skills/catalog.ts
- Rationale: Starts at churn and reads the top file before asserting anything. Alternative that lost: start from `history ownership`; that answers who knows the file, not where to start.
- Evidence: 262 model tokens; description arm 1/1, trigger arm 1/1 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); the thinnest trigger row in the set, 1 permitted row.

## skill:maintain-verification-skill

- Fit: measure-first
- Usage: The verification skill for checkout is stale because the app changed. / Drive every feature again and tell me whether the map is clean, changed, or blocked.
- Data: A feature map reconciled against source plus a live drive of every feature, ending in one of `clean`, `changed`, or `blocked`.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; the live pass uses the host `shell` and browser tools, and edits the verification skill's `SKILL.md`.
- Modules: skills/definitions/maintain-verification-skill/index.ts, skills/definitions/maintain-verification-skill/SKILL.md
- Rationale: Owns upkeep of a verification skill, where create owns its birth. Alternative that lost: re-read the feature files; a read cannot prove the app still behaves that way, which is why every bullet gets a live drive.
- Evidence: 1,402 model tokens; wins its one judged row (1/1 bm25-desc). No verification skill or ablation exists in this repo to measure the upkeep loop. First measurement: build one verification skill and run the loop on it.

## skill:model-router

- Fit: redesign
- Usage: split this task: the search can run on the cheap model, the judgement on the strong one / before you spawn that reviewer, pick the model from the allowlist
- Data: The `tools.spectre.routing` answer `{ judge, profiles[].model.ref, models, crosscheck, problems }`, the chosen profile, and the child `sessionID`; four reference files load only on demand.
- Seam: `ctx.skill.transform` (`packages/plugin/src/effect/skill.ts`) for registration; it resolves models through the Spectre `routing` tool and spawns through the host `subagent` tool (`packages/core/src/tool/plugin/subagent.ts`).
- Modules: skills/definitions/model-router/index.ts, skills/definitions/model-router/SKILL.md, skills/definitions/model-router/references/answer-shape.md, skills/definitions/model-router/references/routing-flow.md, skills/definitions/model-router/references/subagent-call.md, skills/definitions/model-router/references/worked-example.md, skills/catalog.ts
- Rationale: Turns a task statement into a profile and a checked model ref, then keeps the child `sessionID` for corrections. Alternative that lost: let the agent recall a model id; the closed allowlist is enforced at the `subagent` boundary.
- Evidence: 3557 model tokens; description arm 3/3, trigger arm 1/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); `spectre.routing` was called 4 times in 7 days.

## skill:opencode-platform

- Fit: measure-first
- Usage: Does a plugin hook still get this ctx field in 2.4.5? / What is the Tool.Info registration shape at this tag?
- Data: The host contract at v2.4.5: plugin shape and scope, ctx domains, hooks, tool editor and code-mode default, session operations and delivery modes, HTTP route families, and the tag path for each fact.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; the body is read from `anomalyco/opencode` at tag `v2.4.5` and names the `packages/*` source path for each fact.
- Modules: skills/definitions/opencode-platform/index.ts, skills/definitions/opencode-platform/SKILL.md
- Rationale: Owns the tag-specific host contract that the host's docs index does not carry. Alternative that lost: the host's built-in `opencode` skill; it is a docs pointer with zero 5-gram overlap, so it cannot be merged or substituted.
- Evidence: 7,489 model tokens, 35% of domain-stack; wins its one judged row but captures `tdd`'s row. Drift tests pass; usefulness is unmeasured. First measurement: judged API rows plus one present/stripped task.

## skill:playbook

- Fit: redesign
- Usage: This request is big enough that the step order matters; which procedure fits? / A bare request has two honest answers; pick one and say why.
- Data: The selection rule: three forcing questions (wrong, slow, cheap local test), the 25-playbook index, the long-programme wake rule, and the one-line pick before the first step.
- Seam: ctx.skill.transform at v2.4.5; tools.spectre.skills({category:'playbook'}) lists the 25 and the body loads through the host skill tool.
- Modules: skills/definitions/playbook/SKILL.md, skills/definitions/playbook/index.ts
- Rationale: It exists to choose by task shape before any procedure starts. The alternative that lost is a host command per playbook: commands are user-invoked and cannot choose for the model.
- Evidence: 602 loaded tokens; 3/3 top-1 on the hub rows. Its 12-line wake contract cites tools.opencode.schedule_create (removed at v2.4.5) and repeats what orchestrate, autopilot-full and autopilot-stack already carry; the first build is to cut it to a pointer.

## skill:playbook-authoring-a-skill

- Fit: keep
- Usage: This skill has grown to four pages and I cannot tell which paragraph still earns its place. / We have run the release checklist three times by hand and it is written down nowhere.
- Data: The SKILL.md it edits: the shape pass, the deletion pass, the reason-next-to-rule move, the structure reference, the prose check and the handover. Also its pull catalog record {tier, category:'playbook', summary} and the Skill.Info {id, name, description, autoinvoke:false, path}.
- Seam: ctx.skill.transform with SkillEditor.add at packages/plugin/src/effect/skill.ts:7-18, read at v2.4.5; the body loads through the host skill tool.
- Modules: skills/definitions/playbook-authoring-a-skill/SKILL.md, skills/definitions/playbook-authoring-a-skill/index.ts
- Rationale: It exists so a skill edit ends in deletion, not accumulation, and the survivor passes tools.spectre.prose. The alternative that lost is a size lint: it can flag 2,500 tokens but cannot judge whether a sentence still informs the decision.
- Evidence: 1,321 loaded tokens; 0/1 top-1 on the 221-row corpus (not in the top four; playbook-visual-parity scored 16.0). It is covered by the 8-case structural hygiene suite in test/skills/playbook-hygiene.test.ts.

## skill:playbook-autonomous-run

- Fit: keep
- Usage: The flaky suite has to reach zero failures and I am not sure how many passes that takes. / Take this repro until it stops reproducing and leave the next command written down.
- Data: One run's state: the exit predicate, the check command, the .spectre/run.md ledger rows {round, unit, change, verdict} and the goal handle. It also owns the pull catalog record.
- Seam: ctx.skill.transform at v2.4.5; the procedure drives the host /goal loop and tools.spectre.goal({action:'arm'|'status'}).
- Modules: skills/definitions/playbook-autonomous-run/SKILL.md, skills/definitions/playbook-autonomous-run/index.ts
- Rationale: It exists so a multi-pass task carries one checkable exit condition between passes. The alternative that lost is a per-run prompt: it cannot leave the predicate where the next run reads it.
- Evidence: 2,251 loaded tokens, the second-largest playbook; 1/1 top-1. Two calls to tools.opencode.schedule_create are stale at v2.4.5, where automations replaced schedules.

## skill:playbook-autopilot-full

- Fit: keep
- Usage: Here are eighteen green PRs that keep losing to review latency; land them. / Fan these feature branches out and merge each one as it clears.
- Data: The queue file .spectre/autopilot.md: one row per item with owner sessionID, branch, state and verdict, plus each owner's decisions.tsv and children.tsv and the audit tick.
- Seam: ctx.skill.transform at v2.4.5; it drives subagent, tools.spectre.routing, host goals and the host automation tools.
- Modules: skills/definitions/playbook-autopilot-full/SKILL.md, skills/definitions/playbook-autopilot-full/index.ts
- Rationale: It exists to own the queue and the merge authority in one procedure. The alternative that lost is playbook-shipping: it assumes a ready stack and cannot assign owners or run an audit tick.
- Evidence: 1,720 loaded tokens; 0/1 top-1 (playbook-babysit scored 15.5 against its 14.2). Five tools.opencode.schedule_* calls are stale at v2.4.5.

## skill:playbook-autopilot-stack

- Fit: keep
- Usage: Build six PRs for this schema change and put them on one stacked branch for review. / The migration steps only compile in order; make the chain and do not merge it.
- Data: The chain file .spectre/autopilot-stack.md: ordered members with branch, base, head SHA and verdict, plus owner trails and the stacked base branch.
- Seam: ctx.skill.transform at v2.4.5; it drives subagent, tools.spectre.routing, host goals and tools.spectre.stack.
- Modules: skills/definitions/playbook-autopilot-stack/SKILL.md, skills/definitions/playbook-autopilot-stack/index.ts
- Rationale: It exists to build a queue and stop one step before merge, so a person lands it bottom-up. The alternative that lost is a no-merge flag on autopilot-full: a landing procedure with that switch is one accident from merging.
- Evidence: 1,671 loaded tokens; 1/1 top-1. Its opening line says it is autopilot-full except for the terminal phase, and five tools.opencode.schedule_* calls are stale.

## skill:playbook-babysit

- Fit: keep
- Usage: Babysit this stack, get it green, and do not land anything. / PR 412 has a conflict and two unanswered review threads; clear them.
- Data: The stack verdict per round: frontier PR, conflict, review-thread and check classification, blocker, and the merge-ready stop condition. It carries no merge action.
- Seam: ctx.skill.transform at v2.4.5; /babysit is the goal-shaped host command entry and tools.spectre.stack supplies the state.
- Modules: skills/definitions/playbook-babysit/SKILL.md, skills/definitions/playbook-babysit/index.ts
- Rationale: It exists so a stack stops at merge-ready without an accidental click. The alternative that lost is playbook-shipping: its first act after verification is a merge.
- Evidence: 2,445 loaded tokens, 55 under the 2,500 hygiene cap; 0/1 top-1 (playbook-visual-parity 20.2 against its 6.3). The babysit contract test pins the read-only operator handoff, the 15-line/200-character log limits and gh pr checks.

## skill:playbook-brain

- Fit: keep
- Usage: What do we already know about the retry policy, and is there a decision recorded? / Record this gotcha: the billing webhook timed out last Friday.
- Data: Neurons and synapses under .spectre/brain/: the recalled headline, the asserted claim with subject paths and git evidence, the relation with its reason, and the supersede or demote edge.
- Seam: ctx.skill.transform at v2.4.5; it drives tools.spectre.brain, whose notes live under ctx.storage.
- Modules: skills/definitions/playbook-brain/SKILL.md, skills/definitions/playbook-brain/index.ts
- Rationale: It exists to keep what the code cannot show and to stop a neuron that duplicates the code index. The alternative that lost is a paragraph in AGENTS.md: it has no recall, no evidence derivation and no supersede edge.
- Evidence: 950 loaded tokens; 2/3 top-1. The brain tool's description is 129 tokens but its full definition is 2,603, so the procedure adds discipline rather than schema.

## skill:playbook-bug-fix

- Fit: keep
- Usage: The billing service returns 500s and the runbook no longer matches the failure. / This test passed yesterday; find the mechanism instead of adding a guard.
- Data: The defect record: reproduction, ruled-out hypotheses, the surviving mechanism with its runtime evidence, the failing test, and the commit that carries both.
- Seam: ctx.skill.transform at v2.4.5; tdd owns the failing-test order and tools.spectre.pr opens the result.
- Modules: skills/definitions/playbook-bug-fix/SKILL.md, skills/definitions/playbook-bug-fix/index.ts
- Rationale: It exists to own the hunt from reproduction to proof. The alternative that lost is tdd alone: tdd owns the test cadence, not the hypothesis elimination that finds the mechanism.
- Evidence: 1,210 loaded tokens; 0/1 top-1. test/skills/playbook-contracts.test.ts pins tools.spectre.pr and ripwire . --from-trace in this body.

## skill:playbook-eval

- Fit: keep
- Usage: I rewrote this skill description; which of the two routes the prompt correctly? / Set up a blinded comparison of these two candidate skills and grade the chain.
- Data: The comparison: sanitized environments, the organic prompt, each candidate's read chain, the judge verdict, and the keep-or-rewrite decision.
- Seam: ctx.skill.transform at v2.4.5; it drives the repo's eval harness (eval/mirror.ts, eval/fixture.ts) and subagents.
- Modules: skills/definitions/playbook-eval/SKILL.md, skills/definitions/playbook-eval/index.ts
- Rationale: It exists because reading two descriptions side by side does not settle routing. The alternative that lost is one live prompt: a single sample cannot separate the candidate from the noise.
- Evidence: 1,203 loaded tokens; 2/3 top-1. It recorded zero loads in the 13-session, 7-day window, so its use is unmeasured.

## skill:playbook-feature

- Fit: keep
- Usage: We agreed on the new behavior; build it and prove the branch. / Add an export command: settle the shape first, then split and delegate the writing.
- Data: The feature record: subsystem map, types, signatures and module layout, the split units with scopes, verification per unit, and the branch.
- Seam: ctx.skill.transform at v2.4.5; it drives architect, subagent, tools.spectre.routing and tools.spectre.pr.
- Modules: skills/definitions/playbook-feature/SKILL.md, skills/definitions/playbook-feature/index.ts
- Rationale: It exists to settle the shape before code and then delegate the writing. The alternative that lost is architect alone: architect settles types, not the split, delegation or branch proof.
- Evidence: 1,154 loaded tokens; 0/1 top-1. test/skills/playbook-contracts.test.ts pins tools.spectre.pr, the routing profile fields and the absence of gh pr create.

## skill:playbook-hillclimb

- Fit: keep
- Usage: First paint is 400ms on a large document and we want it under 100. / Drive the cold start back down against a target without breaking the gate.
- Data: The run: metric, direction and target, the frozen harness command, baseline, decision.tsv rows {id, hypothesis, change, before, after, delta, gate, verdict}, and the kept fixes.
- Seam: ctx.skill.transform at v2.4.5; it drives the host shell and subagents, with tools.spectre.routing choosing models.
- Modules: skills/definitions/playbook-hillclimb/SKILL.md, skills/definitions/playbook-hillclimb/index.ts
- Rationale: It exists for a sequence of attempts against one frozen harness. The alternative that lost is playbook-perf-issue: it diagnoses one regression and carries no iteration log or plateau rule.
- Evidence: 1,350 loaded tokens; 2/3 top-1 on the scored corpus, with a fourth row in the blind slice. It is the destination playbook-perf-issue should name but currently points at figure-it-out.

## skill:playbook-investigation

- Fit: keep
- Usage: Answer this read-only question with cited code and history. / Are we sure the retry path is only reachable from the queue consumer?
- Data: The engagement: framed question, grounded code, git and PR evidence, the answer, the tradeoffs, and what the answer changes.
- Seam: ctx.skill.transform at v2.4.5; it drives tools.spectre.search, tools.spectre.history and read-only subagents.
- Modules: skills/definitions/playbook-investigation/SKILL.md, skills/definitions/playbook-investigation/index.ts
- Rationale: It exists to own the whole read-only engagement, not one subsystem walkthrough. The alternative that lost is how: it explains a subsystem but does not frame the question or weigh the evidence.
- Evidence: 1,149 loaded tokens; 1/1 top-1.

## skill:playbook-multi-phase-plan

- Fit: keep
- Usage: This migration spans six PRs and the order matters; write the plan and stop. / We need a checklist an owner can run box by box, with a verification block per PR.
- Data: The plan: phase list, landing order, open questions settled by prototypes, per-phase scope, verification and stop boundary, and the handover checklist.
- Seam: ctx.skill.transform at v2.4.5; it spawns explore subagents and may call tools.spectre.routing.
- Modules: skills/definitions/playbook-multi-phase-plan/SKILL.md, skills/definitions/playbook-multi-phase-plan/index.ts
- Rationale: It exists because the plan is the deliverable and must survive the session. The alternative that lost is planning inside the implementation run: the plan then changes to fit what was easy.
- Evidence: 1,429 loaded tokens; 0/1 top-1 (effect-best-practices scored 12.3; the plan was not in the top four).

## skill:playbook-opening-a-pr

- Fit: keep
- Usage: The work is done; turn it into PRs a reviewer can land. / This branch has three unrelated changes; split it and open a stack.
- Data: The PR set: worktree and branch per unit, ordered commits, a Conventional Commit title, a briefing-shaped body, the base branch, and the PR URL.
- Seam: ctx.skill.transform at v2.4.5; tools.spectre.pr composes and opens, tools.spectre.stack orders the chain.
- Modules: skills/definitions/playbook-opening-a-pr/SKILL.md, skills/definitions/playbook-opening-a-pr/index.ts
- Rationale: It exists to decide the split and the stack before the tool composes a body. The alternative that lost is tools.spectre.pr alone: the tool can open one PR, not split a branch or order a stack.
- Evidence: 1,933 loaded tokens; 0/1 top-1 (playbook-shipping scored 11.1). It was loaded once in the 13-session, 7-day window, one of only two playbooks with a recorded load.

## skill:playbook-orchestrate

- Fit: keep
- Usage: Run this two-hundred-call-site migration across sessions until it lands. / Hold this PR stack green from the bottom up for the next week.
- Data: The programme store: objective, queue, progress rows, decisions.tsv, the audit schedule id and the exit condition. Every run starts cold from these files.
- Seam: ctx.skill.transform at v2.4.5; it drives host automations, goals, subagents and tools.spectre.stack.
- Modules: skills/definitions/playbook-orchestrate/SKILL.md, skills/definitions/playbook-orchestrate/index.ts
- Rationale: It exists for a programme that outlives any session. The alternative that lost is playbook-autonomous-run: one task's exit predicate cannot hold a multi-week programme.
- Evidence: 1,967 loaded tokens; 0/1 top-1 (playbook-opening-a-pr scored 6.8). Six tools.opencode.schedule_* calls are stale at v2.4.5.

## skill:playbook-pause-safely

- Fit: keep
- Usage: I have to stop now; leave this where the next session can pick it up. / We are out of room; commit the WIP and write the resume note.
- Data: The handoff: one wip: commit, a resume note with intent, state and first action, the commit body, and any native wake paused or deleted.
- Seam: ctx.skill.transform at v2.4.5; it uses git and the host automation tools.
- Modules: skills/definitions/playbook-pause-safely/SKILL.md, skills/definitions/playbook-pause-safely/index.ts
- Rationale: It exists so a stop leaves disk state a cold session can read. The alternative that lost is a chat summary: the next session cannot read this transcript.
- Evidence: 1,436 loaded tokens; 0/1 top-1. Two tools.opencode.schedule_* calls name the pause and delete steps and are stale at v2.4.5.

## skill:playbook-perf-issue

- Fit: redesign
- Usage: The list takes 900ms past fifty items and we want it under 100. / This endpoint regressed after the last release; find the family and prove the delta.
- Data: The slowdown: a baseline number on a named surface, the hypothesis family, the fix, the re-measured delta, and the artifact paths.
- Seam: ctx.skill.transform at v2.4.5; it drives tools.spectre.ripwire and history, the host shell and playwright tools, and tools.spectre.pr.
- Modules: skills/definitions/playbook-perf-issue/SKILL.md, skills/definitions/playbook-perf-issue/index.ts
- Rationale: It exists to turn a complaint into a measured before and after. The alternative that lost is playbook-hillclimb: one regression needs one mechanism, not a frozen multi-iteration campaign, and the two should hand off to each other.
- Evidence: 1,255 loaded tokens; 0/1 top-1 (playbook-investigation scored 8.5). It sends sustained work to figure-it-out although playbook-hillclimb exists, and opens with gh pr create rather than tools.spectre.pr; the first build is to point at the hillclimb and the pr tool.

## skill:playbook-prototype

- Fit: keep
- Usage: Mock up the button states in Storybook before we wire them to the tokens. / Build the throwaway to decide which layout is actually faster.
- Data: The decision and its evidence: the question, the scratch path outside the tree, the competing builds, and the chosen direction.
- Seam: ctx.skill.transform at v2.4.5; it works in a scratch directory and uses no production seam.
- Modules: skills/definitions/playbook-prototype/SKILL.md, skills/definitions/playbook-prototype/index.ts
- Rationale: It exists to make one decision with code that is thrown away. The alternative that lost is building it in the tree: a prototype that ships becomes code nobody agreed to.
- Evidence: 1,066 loaded tokens; 0/1 top-1. test/skills/playbook-hygiene.test.ts enforces its Start list, phase verification and failure recovery.

## skill:playbook-refactoring

- Fit: keep
- Usage: This module is hard to read; reshape it and hold the behaviour. / The shape is nearly what the domain wants; move it in steps that keep the contract.
- Data: The refactor: pinned contract, target shape, subtraction list, ordered moves, equivalence proof, and the reader-load delta that decides keep or revert.
- Seam: ctx.skill.transform at v2.4.5; it drives tools.spectre.ripwire's quality delta and tools.spectre.stack.
- Modules: skills/definitions/playbook-refactoring/SKILL.md, skills/definitions/playbook-refactoring/index.ts
- Rationale: It exists to hold behaviour while lowering reader load. The alternative that lost is a style guide: it states a target shape, not a contract-preserving sequence with a revert rule.
- Evidence: 1,299 loaded tokens; 3/3 top-1, the strongest routing of any playbook. Its Phase F still says gh pr create, outside the tools.spectre.pr contract.

## skill:playbook-runtime-forensics

- Fit: keep
- Usage: The spark job pegs a core right now and reading the source has not explained it. / The server's RSS climbs every hour; instrument it and hand back a cited diagnosis.
- Data: The live capture: sample, stack or profile, the mechanism it supports, the source file and line, and the reproduction command against the same process.
- Seam: ctx.skill.transform at v2.4.5; it drives the host shell, tracing tools and read-only subagents.
- Modules: skills/definitions/playbook-runtime-forensics/SKILL.md, skills/definitions/playbook-runtime-forensics/index.ts
- Rationale: It exists because a live process holds the signal. The alternative that lost is trace-forensics: there is no artefact yet, so the first job is to capture one.
- Evidence: 1,084 loaded tokens; 0/1 top-1.

## skill:playbook-session-pickup

- Fit: keep
- Usage: I was handed this half-finished branch and a dirty worktree; name the resume point. / Continue a colleague's commit range without redoing what already landed.
- Data: The inherited state: branch and worktree, what landed, what is uncommitted, the resume point, and the claims that still need checking.
- Seam: ctx.skill.transform at v2.4.5; it reads git and disk through tools.spectre.worktrees and history and the host shell.
- Modules: skills/definitions/playbook-session-pickup/SKILL.md, skills/definitions/playbook-session-pickup/index.ts
- Rationale: It exists because a cold session must reconstruct state from git, not a transcript. The alternative that lost is git status: it shows dirty files, not which claims in the branch are true.
- Evidence: 1,501 loaded tokens; 0/1 top-1. One tools.opencode.schedule_list call in its inherited-claims phase is stale at v2.4.5.

## skill:playbook-shipping

- Fit: keep
- Usage: Ship the stack; it is already green. / Land PR 412 and report the result.
- Data: The landing run: per-PR verification, the merge ceiling, the verdict per patch, merge results, and the recomputed stack state.
- Seam: ctx.skill.transform at v2.4.5; tools.spectre.stack reads the order and the host forge merges.
- Modules: skills/definitions/playbook-shipping/SKILL.md, skills/definitions/playbook-shipping/index.ts
- Rationale: It exists for a ready stack the human authorized. The alternative that lost is babysit: it stops at merge-ready, so it cannot land the stack the user asked to ship.
- Evidence: 1,490 loaded tokens; 0/1 top-1 (playbook-authoring-a-skill scored 7.6; shipping was not in the top four). Its phases A-G restate autopilot-full's D-F for the ready-stack case.

## skill:playbook-trace-forensics

- Fit: keep
- Usage: The checkout trace dies at the payments-service span and CI saved the artefact. / Here is a .cpuprofile from the slow job; reduce it to a file and line.
- Data: The fixed artefact: format, queryable index, narrowed frame, source symbol and line, and a finding reproducible by re-reading the file.
- Seam: ctx.skill.transform at v2.4.5; it reads the artefact with the host shell and maps symbols with tools.spectre.ripwire.
- Modules: skills/definitions/playbook-trace-forensics/SKILL.md, skills/definitions/playbook-trace-forensics/index.ts
- Rationale: It exists because the artefact is a fixed dataset and a finding must be re-readable. The alternative that lost is runtime-forensics: there is no live process to sample.
- Evidence: 1,231 loaded tokens; 0/1 top-1 by 0.5 points (principle-fix-root-causes scored 6.0 against 5.5).

## skill:playbook-visual-parity

- Fit: keep
- Usage: Port this component library and prove the pixels did not move. / The dashboard no longer matches the captured baseline; diff each component.
- Data: The parity record: per-component baseline image, the new capture, the nonzero diff, and the per-component verdict.
- Seam: ctx.skill.transform at v2.4.5; it drives the host playwright tools and tools.spectre.canvas for reports.
- Modules: skills/definitions/playbook-visual-parity/SKILL.md, skills/definitions/playbook-visual-parity/index.ts
- Rationale: It exists because pixels are part of the contract. The alternative that lost is a visual review: an eye normalizes a two-pixel shift that a diff reports.
- Evidence: 1,163 loaded tokens; 1/1 top-1, but it also takes top-1 on four unrelated playbook rows (babysit, authoring, prototype, pause-safely), so its description over-triggers on component library.

## skill:playbook-worktree-init

- Fit: keep
- Usage: Open a fresh worktree for this change and move the session into it. / The worktree call refused; read the problems and get me into a branch.
- Data: The start result: name, directory, branch, cut ref, status (opened, unverified, rejected or failed), and the problems table.
- Seam: ctx.skill.transform at v2.4.5; tools.spectre.worktrees({action:'start'}) is the only call, and it moves the session.
- Modules: skills/definitions/playbook-worktree-init/SKILL.md, skills/definitions/playbook-worktree-init/index.ts
- Rationale: It exists to read a refusal instead of falling back to git worktree add. The alternative that lost is the spectre-mode rule alone: it states the invariant but not the refusal table.
- Evidence: 778 loaded tokens, the smallest playbook; 0/1 top-1. Its todolist line names a tool the host does not expose; the host tool is todowrite.

## skill:pr-canvas

- Fit: keep
- Usage: Review PR 42 visually. / I just opened a PR; walk me through the diff in a page.
- Data: A typed review where requirements carry source pointers, hunks, and a side-by-side diff; published as a canvas artifact with its id and relative URL and updated in place.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; evidence is read through `tools.spectre.canvas({ action: "diff" })` and published through the same tool.
- Modules: skills/definitions/pr-canvas/index.ts, skills/definitions/pr-canvas/SKILL.md
- Rationale: Owns PR identity, consent, and the review layout. Alternative that lost: `canvas`; canvas owns the standalone page and never names a PR number, while pr-canvas needs the PR's diff and requirement mapping.
- Evidence: 1,466 model tokens; wins all 3 judged rows (3/3 bm25-desc); `bun test test/canvas test/pr` measures 232 pass across 19 files.

## skill:principle-attack-the-premise

- Fit: keep
- Usage: I have tried three fixes and they all fail the same test / two of our patches broke for the same reason, should I write another
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the shared premise behind two failed fixes and the decision to negate or replace it before a third. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-attack-the-premise/index.ts, skills/definitions/principle-attack-the-premise/SKILL.md, skills/catalog.ts
- Rationale: Names the belief two fixes share and attacks it before a third attempt. Alternative that lost: treat each failure as a new bug; the third fix narrows a parameter of the same idea.
- Evidence: 1521 model tokens; description arm 3/3, trigger arm 2/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-boundary-discipline

- Fit: redesign
- Usage: the CLI already checks the flag, do we need the same check in the parser / this route handler parses the body three times, where should validation live
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns where raw input becomes a domain type at the edge, and the re-validation the edge makes unnecessary. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-boundary-discipline/index.ts, skills/definitions/principle-boundary-discipline/SKILL.md, skills/catalog.ts
- Rationale: Parses once at the entry point and keeps the core in pure functions. Alternative that lost: guard every internal call; that repeats the parse and leaves two sources of truth.
- Evidence: 732 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-build-the-lever

- Fit: redesign
- Usage: I am about to change the same call in thirty files, is there a better way / we run this migration by hand every quarter, script it
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the repeated edit and the rerunnable codemod, script, generator, or delegated skill that replaces it. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-build-the-lever/index.ts, skills/definitions/principle-build-the-lever/SKILL.md, skills/catalog.ts
- Rationale: Turns a repeated manual edit into a rerunnable thing kept in the diff. Alternative that lost: one more careful pass by hand; the next pass costs the same.
- Evidence: 1433 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire.

## skill:principle-encode-lessons-in-structure

- Fit: redesign
- Usage: this is the third time I have told a reviewer to add the null check / the same lint warning keeps coming back, can we make it impossible
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the repeated warning and the lint rule, check, metadata field, or script that enforces it. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-encode-lessons-in-structure/index.ts, skills/definitions/principle-encode-lessons-in-structure/SKILL.md, skills/catalog.ts
- Rationale: Moves a recurring prose warning into structure a tool reads every time. Alternative that lost: write the warning in the README again; prose is read once and forgotten.
- Evidence: 1515 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-evidence

- Fit: redesign
- Usage: this new test is green, how do I know it can actually fail / which of these two lookups is faster, measure them
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the check that must fail on purpose and the oracle that settles a comparison. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-evidence/index.ts, skills/definitions/principle-evidence/SKILL.md, skills/catalog.ts
- Rationale: Makes a check fail before trusting it and measures both designs instead of arguing. Alternative that lost: trust the green suite or the type; neither shows the check can fail.
- Evidence: 686 model tokens; description arm 6/7, trigger arm 1/7 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire on the description arm.

## skill:principle-exhaust-the-design-space

- Fit: redesign
- Usage: nobody here has built this before and the wrong choice costs a month / I have one design and no precedent, is that enough
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the competing prototypes, the evidence they are compared on, and the commitment that follows. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-exhaust-the-design-space/index.ts, skills/definitions/principle-exhaust-the-design-space/SKILL.md, skills/catalog.ts
- Rationale: Builds two or three competing versions before committing when there is no precedent. Alternative that lost: ship the first idea; one idea is not a choice.
- Evidence: 1524 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-experience-first

- Fit: redesign
- Usage: should this be a setting or should we just pick one / we can add a fifth mode or cut the flow to one path
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the one polished path and the flag, mode, or setting that is refused. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-experience-first/index.ts, skills/definitions/principle-experience-first/SKILL.md, skills/catalog.ts
- Rationale: Chooses delight over another knob when one part of the surface deserves the polish. Alternative that lost: expose the choice; every user carries it forever.
- Evidence: 1606 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-fix-root-causes

- Fit: redesign
- Usage: should I add a guard here or find the real bug / the test passes on the second run, is a retry enough
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the reproduction, the cause behind the symptom, and the fix at that layer. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-fix-root-causes/index.ts, skills/definitions/principle-fix-root-causes/SKILL.md, skills/catalog.ts
- Rationale: Traces a symptom to a defect and fixes it there. Alternative that lost: guard the crash site; the cause remains and the guard needs a comment to justify it.
- Evidence: 1714 model tokens; description arm 3/3, trigger arm 1/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-foundational-thinking

- Fit: redesign
- Usage: we are starting a four-phase migration, what do we settle first / the data shape is still moving, should we build the API now
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the data shapes, seams, and scaffold that later phases depend on. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-foundational-thinking/index.ts, skills/definitions/principle-foundational-thinking/SKILL.md, skills/catalog.ts
- Rationale: Settles data shapes and seams before downstream phases exist. Alternative that lost: build phase one and refactor later; every later phase pays the reshape.
- Evidence: 1833 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-guard-the-context-window

- Fit: redesign
- Usage: this log is 50,000 lines, read it and tell me what broke / I need every file under this path summarized without blowing the session
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns what stays in the main thread and what is handed to a subagent as a summary. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-guard-the-context-window/index.ts, skills/definitions/principle-guard-the-context-window/SKILL.md, skills/catalog.ts
- Rationale: Spends context on purpose by walking large payloads through a subagent and keeping the summary. Alternative that lost: read it all inline; the session loses the room to finish.
- Evidence: 252 model tokens; description arm 8/8, trigger arm 1/8 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-hygiene

- Fit: redesign
- Usage: this helper has no callers and the comment is stale, remove them while you are there / we are already in this file, should we clean the dead branch
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the callers-free code, stale docs, and safe dependency bump inside a file already being edited. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-hygiene/index.ts, skills/definitions/principle-hygiene/SKILL.md, skills/catalog.ts
- Rationale: Removes the unreachable code and stale docs while standing in the file. Alternative that lost: leave it for a separate cleanup; the dead weight stays in the diff.
- Evidence: 659 model tokens; description arm 4/6, trigger arm 0/6 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-laziness-protocol

- Fit: redesign
- Usage: this wrapper only forwards to one function, do we need it / before you refactor, what can we delete
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the layer that hides nothing, the state that can stay local, and the invariant that is named once. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-laziness-protocol/index.ts, skills/definitions/principle-laziness-protocol/SKILL.md, skills/catalog.ts
- Rationale: Cuts layers that hide nothing and starts a refactor by removing. Alternative that lost: extract a service for the single call site; it adds a hop without a decision.
- Evidence: 2525 model tokens; description arm 11/11, trigger arm 0/11 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire.

## skill:principle-make-operations-idempotent

- Fit: redesign
- Usage: the cleanup job deleted the wrong files when it ran twice / this worker can restart mid-migration, what happens on the second run
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the desired end state, the reconciliation step, and the staleness rule for a lock. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-make-operations-idempotent/index.ts, skills/definitions/principle-make-operations-idempotent/SKILL.md, skills/catalog.ts
- Rationale: Makes state mutations converge on the desired state after a retry or crash. Alternative that lost: add a lock and assume one run; a dead holder blocks forever.
- Evidence: 710 model tokens; description arm 4/4, trigger arm 1/4 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire.

## skill:principle-make-states-unrepresentable

- Fit: redesign
- Usage: we have isActive next to deletedAt and they keep drifting / this function takes three optionals and callers pass them in any order
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the fields that only make sense together and the union that replaces them. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-make-states-unrepresentable/index.ts, skills/definitions/principle-make-states-unrepresentable/SKILL.md, skills/catalog.ts
- Rationale: Merges fields that only make sense together into one value or union. Alternative that lost: add a runtime check for the invalid combination; the type still permits it.
- Evidence: 1548 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-migrate-callers-then-delete-legacy-apis

- Fit: redesign
- Usage: I renamed the client, should the old name keep working / we are moving every caller to the new config key, when do we delete the old one
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the caller list, the per-group commits, and the commit that deletes the old path. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-migrate-callers-then-delete-legacy-apis/index.ts, skills/definitions/principle-migrate-callers-then-delete-legacy-apis/SKILL.md, skills/catalog.ts
- Rationale: Migrates caller groups in commits and deletes the old path in the commit that empties it. Alternative that lost: keep an adapter indefinitely; nobody can say which path is live.
- Evidence: 1376 model tokens; description arm 4/4, trigger arm 1/4 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-minimize-reader-load

- Fit: redesign
- Usage: I cannot tell where this value is set or what can change it / this helper only forwards, does collapsing it help the next reader
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the hops a reader traces and the mutable state a reader holds, on two independent axes. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-minimize-reader-load/index.ts, skills/definitions/principle-minimize-reader-load/SKILL.md, skills/catalog.ts
- Rationale: Cuts hops to trace and state to hold, measured by a new reader's time. Alternative that lost: move the state behind a helper; that transfers the load rather than removing it.
- Evidence: 1760 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire.

## skill:principle-model-the-domain

- Fit: redesign
- Usage: every new order type adds another branch to this if/else / the same status flag is checked in three places
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the domain word that is missing and the state machine, map, or discriminated union that encodes it. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-model-the-domain/index.ts, skills/definitions/principle-model-the-domain/SKILL.md, skills/catalog.ts
- Rationale: Puts the domain shape into a structure and matches on it. Alternative that lost: add the next branch; the sixth case is where someone gets it wrong.
- Evidence: 1651 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire.

## skill:principle-never-block-on-the-human

- Fit: redesign
- Usage: this is a reversible edit, do I need to ask before making it / both readings are safe, should I stop and ask which one
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the reversible act, the diff that shows it, and the irreversible act that still needs a question. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-never-block-on-the-human/index.ts, skills/definitions/principle-never-block-on-the-human/SKILL.md, skills/catalog.ts
- Rationale: Proceeds on reversible work and shows the diff; asks only when the action cannot be undone. Alternative that lost: ask for approval on every safe option; the question costs more than the fix.
- Evidence: 1617 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-outcome-oriented-execution

- Fit: redesign
- Usage: this migration will take five commits, how do I know when it is done / half the callers are migrated, should we land the branch
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the named end state and the check that runs at each commit boundary. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-outcome-oriented-execution/index.ts, skills/definitions/principle-outcome-oriented-execution/SKILL.md, skills/catalog.ts
- Rationale: Names the finished state first and checks each commit against it. Alternative that lost: land each commit on its own merits; a partial state with no named end is the failure.
- Evidence: 1111 model tokens; description arm 6/6, trigger arm 0/6 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-prove-it-works

- Fit: redesign
- Usage: the build is green, is that enough to say it works / the tool says it wrote the page, how do I check the page
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the real artifact the user will open, not the tool that wrote it. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-prove-it-works/index.ts, skills/definitions/principle-prove-it-works/SKILL.md, skills/catalog.ts
- Rationale: Checks the rendered page, built binary, or file the user will actually open. Alternative that lost: trust the compile or the mock; it proves the stand-in, not the shipped surface.
- Evidence: 1499 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-redesign-from-first-principles

- Fit: redesign
- Usage: this requirement never fit the current model, should we bolt on a flag / if we started today with this case, what would we build
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the shape the code would have if the requirement had been foundational, and the old shape that dissolves. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-redesign-from-first-principles/index.ts, skills/definitions/principle-redesign-from-first-principles/SKILL.md, skills/catalog.ts
- Rationale: Moves the code toward the shape it would have if the requirement had been foundational. Alternative that lost: add a parallel path; the bolt-on charges rent on every later change.
- Evidence: 1615 model tokens; description arm 3/3, trigger arm 1/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-separate-before-serializing-shared-state

- Fit: redesign
- Usage: two jobs write the same file, should we add a lock / we keep adding retries around this shared record
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the shared target and the partition, copy, or output that gives each writer its own. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-separate-before-serializing-shared-state/index.ts, skills/definitions/principle-separate-before-serializing-shared-state/SKILL.md, skills/catalog.ts
- Rationale: Gives each writer its own copy or partition before adding a lock or queue. Alternative that lost: serialize the writers; coordination code that was never written has no races.
- Evidence: 1637 model tokens; description arm 3/3, trigger arm 1/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 1 negative-prompt fire on the description arm.

## skill:principle-sequence-verifiable-units

- Fit: redesign
- Usage: this refactor touches ten files, how do I cut it into safe steps / each piece needs a check, how do I order them
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the known-good bracket, one change, and the check that ends each unit. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-sequence-verifiable-units/index.ts, skills/definitions/principle-sequence-verifiable-units/SKILL.md, skills/catalog.ts
- Rationale: Cuts work into units that each end in a known-good check. Alternative that lost: one large change with a final check; a red at the end cannot tell which unit broke.
- Evidence: 1659 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-subtract-before-you-add

- Fit: redesign
- Usage: I am adding a flag to a module that still has three unused flags / before this feature, should we remove the old branch nobody takes
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the dead flags, branches, and wrappers removed before the new code lands. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-subtract-before-you-add/index.ts, skills/definitions/principle-subtract-before-you-add/SKILL.md, skills/catalog.ts
- Rationale: Deletes the dead weight in the module before building the addition. Alternative that lost: add beside the old options; the new code inherits the weight.
- Evidence: 1530 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-test-behavior-not-implementation

- Fit: redesign
- Usage: this test mocks the internal function, does it prove anything / every test would pass if the function returned undefined, what now
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the concrete input, the literal expected value, and the assertion that fails when the code is wrong. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-test-behavior-not-implementation/index.ts, skills/definitions/principle-test-behavior-not-implementation/SKILL.md, skills/catalog.ts
- Rationale: Writes the assertion against a concrete input and a literal expected value. Alternative that lost: assert the mock was called; it observes the wiring, not the behavior.
- Evidence: 1363 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-test-for-truth

- Fit: redesign
- Usage: the suite takes twenty minutes and nobody knows what it covers / a red test is failing, should we skip it to get the run green
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the defect each test catches, the suite's cost, and how a red nobody can fix is reported. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-test-for-truth/index.ts, skills/definitions/principle-test-for-truth/SKILL.md, skills/catalog.ts
- Rationale: Names what a test catches and prices the suite; never edits a test to reach green. Alternative that lost: keep every test and skip the red; cost and coverage stay unknown.
- Evidence: 1380 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-type-system-discipline

- Fit: redesign
- Usage: this string is a user id in one place and a name in another / a new variant compiles without touching every match
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the parse at the boundary, the branded id, and the exhaustive match that breaks the build. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-type-system-discipline/index.ts, skills/definitions/principle-type-system-discipline/SKILL.md, skills/catalog.ts
- Rationale: Parses once into a narrow type, brands ids, and matches exhaustively. Alternative that lost: document the convention; the checker cannot enforce it.
- Evidence: 2060 model tokens; description arm 3/3, trigger arm 0/3 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm).

## skill:principle-verification

- Fit: redesign
- Usage: can I push this yet, did the typecheck actually pass / I am about to say the release is ready, what did I run
- Data: The one-page rule and checklist in SKILL.md plus the catalog record `{ tier: "push", group: "leaf", trigger }`; it owns the command that was run and the plain statement of what was not checked. The trigger is one line of at most 120 characters and the body loads only through `skill({ id })`.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts`); the trigger is rendered into `Agent.Info.system` by `skills/catalog.ts` through `agents/definitions/spectre.ts`.
- Modules: skills/definitions/principle-verification/index.ts, skills/definitions/principle-verification/SKILL.md, skills/catalog.ts
- Rationale: Runs the command before making the claim and names what was not checked. Alternative that lost: trust the last green run; a claim nobody ran is a guess with punctuation.
- Evidence: 1126 model tokens; description arm 5/7, trigger arm 1/7 permitted rows on the 221-row corpus (BM25 over the rendered trigger, not a model arm); 2 negative-prompt fires on the description arm.

## skill:ripwire

- Fit: measure-first
- Usage: Prove nothing calls this before I delete it. / Before I claim the check passed, give me the verb that falsifies it.
- Data: The claim-to-verb map: each principle leaf against the ripwire verb that tests it, the nine leaves with no instrument, the tool blind spots, and the handoff to the moment-skills ripwire installs.
- Seam: ctx.skill.transform at v2.4.5 with autoinvoke:true, so the host lists its 149-token description in SkillInstructions; the 6,701-token body loads on demand.
- Modules: skills/definitions/ripwire/SKILL.md, skills/definitions/ripwire/index.ts
- Rationale: It exists to turn a principle into a command that can fail. The alternative that lost is a flat verb list: it would not say which verb falsifies which claim or where the instrument is blind.
- Evidence: 6,701 loaded tokens, the largest skill body after opencode-platform (7,489); 7/7 top-1. It recorded zero loads in the 7-day window while tools.spectre.ripwire ran five times; measure loads with tools.spectre.nocturna({action:'collect', days:30, limit:100}), and the causal test is an ablation scenario (bun run eval:ablation -- --live --trials=3 --model=<id>) that does not exist yet.

## skill:show-me-your-work

- Fit: measure-first
- Usage: Keep a decision ledger with reasons and evidence as we go. / I'm handing this migration over; leave a trail of what we rejected and why.
- Data: One TSV log, one row per decision, with the decision, reason, evidence pointer, and outcome.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; it reads git through `tools.spectre.history` and writes the TSV in the workspace.
- Modules: skills/definitions/show-me-your-work/index.ts, skills/definitions/show-me-your-work/SKILL.md
- Rationale: Owns the rejected options and pivots git cannot record. Alternative that lost: `why`; that recovers rationale from history after the fact, while this records the decision as it is made.
- Evidence: 1,122 model tokens; wins its one judged row (1/1 bm25-desc). No test or ablation covers the log format. First measurement: a judged handover row and a present/stripped run.

## skill:solidjs-best-practices

- Fit: redesign
- Usage: The profile page re-renders the whole list every time the search box changes. / We're migrating this Solid 1.9 app to the 2.0 RC; which APIs change?
- Data: A version-gated Solid reference: the detect report (`mode`, `solid.line`, `framework`, `incompatible`), the API for that line, the anti-patterns, and the check; plus 8 examples and 11 references.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; `tools.spectre.solidjs` (`detect`/`audit`) registers through `ctx.tool.transform` (`packages/plugin/src/effect/tool.ts`) and the preload attaches the detect report.
- Modules: skills/definitions/solidjs-best-practices/index.ts, skills/definitions/solidjs-best-practices/SKILL.md, skills/definitions/solidjs-best-practices/verified.ts, skills/definitions/solidjs-best-practices/examples/v1/, skills/definitions/solidjs-best-practices/examples/v2/, skills/definitions/solidjs-best-practices/references/, skills/definitions/solidjs-best-practices/scripts/typecheck-examples.ts
- Rationale: Owns the version gate between Solid 1.9 and 2.0 RC, which no generic framework skill can decide. Alternative that lost: one body covering both lines; the APIs disagree, so the skill must detect first and then speak.
- Evidence: 3,532 model tokens for the body; loses its one judged row to `diagram` (0/1 bm25-desc) on a re-render prompt. `bun test test/skills/solidjs-best-practices.test.ts test/skills/preload.test.ts` measures 27 pass; the 199 KB folder (~49.8k tokens) is unmeasured.

## skill:spectre-mode

- Fit: keep
- Usage: Turn Spectre mode on and work under its rules. / I want the short, assertive disposition with the honest-gap contract.
- Data: The disposition: ultra-focus, assertive and short, the two-arm honest-gap contract, the zero-comment rule, the worktree rule, decomposition and delegation, autonomy, and the trigger table.
- Seam: ctx.skill.transform at v2.4.5; the spectre agent system prompt (agents/definitions/spectre.ts:14) instructs the model to read it in full.
- Modules: skills/definitions/spectre-mode/SKILL.md, skills/definitions/spectre-mode/index.ts
- Rationale: It exists as the one place the mode's rules change, rather than in every agent prompt. The alternative that lost is copying the disposition into each agent: one edit would then have to find every copy.
- Evidence: 1,831 loaded tokens; 1/1 top-1. It was loaded twice in the 7-day window; the spectre agent names it and the operator agent is told not to load it.

## skill:swarm

- Fit: redesign
- Usage: Fan this work out to several agents and merge their reports. / Six packages, one review pass each; come back with one report.
- Data: Worker briefs (slices, race, or mixed), the declared selection rule, and one aggregate report; no artifact unless the brief asks for one.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; it spawns through the host `subagent` tool (`packages/core/src/tool/plugin/subagent.ts`) and uses `tools.spectre.routing` for seats.
- Modules: skills/definitions/swarm/index.ts, skills/definitions/swarm/SKILL.md
- Rationale: Owns decomposition, selection rule, and aggregation. Alternative that lost: the host `subagent` tool alone; it spawns children but does not decide the slices, the race rule, or the merged report.
- Evidence: 1,068 model tokens; wins its one judged row but fires on one negative prompt (the explicit `swarm this` invocation). No ablation covers the aggregate.

## skill:tdd

- Fit: redesign
- Usage: I'm writing the tests for the ingestion validator before touching the transform code. / This bug has a cheap local test; make it fail first, then fix it.
- Data: A failing test witnessed red before the production edit, then the green fix. The test file and the run output are the evidence.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; it runs the check through the host `shell` tool (`packages/core/src/tool/plugin/shell.ts`) and the repo's `eval/ablation/scenarios/tdd-bugfix.json`.
- Modules: skills/definitions/tdd/index.ts, skills/definitions/tdd/SKILL.md
- Rationale: Owns the red-before-edit order, which the SDLC gate names but does not enforce. Alternative that lost: rely on `playbook-bug-fix`; that playbook owns the whole fix loop, while tdd owns the one property that the test can fail.
- Evidence: 1,260 model tokens; loses its one judged row to `opencode-platform` (0/1 bm25-desc) on a test-first prompt; loaded in the 7-day usage window. The ablation harness self-test passes but has no live result.

## skill:teach

- Fit: redesign
- Usage: I'm walking through the color token schema with the new hire. / Explain this change until I could have reasoned my way to it.
- Data: A layered lesson: what the thing is, then how it works here, built to the reader's reason for asking. It changes nothing.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts` at v2.4.5).
- Modules: skills/definitions/teach/index.ts, skills/definitions/teach/SKILL.md
- Rationale: Owns the reader who does not have the code in their head. Alternative that lost: `how`; how assumes the code is in front of the reader, while teach starts one level earlier.
- Evidence: 985 model tokens; loses its one judged row to `effect-best-practices` (0/1 bm25-desc) and fires on one negative prompt.

## skill:technical-writing

- Fit: redesign
- Usage: The auth service README still says v1 but we shipped v2 last week. / This RFC is correct and still unclear; take it to a tired engineer on the first read.
- Data: A document shaped by mode (learning or work), reader address, one idea per sentence, and a disambiguation pass; the document is the deliverable.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts` at v2.4.5).
- Modules: skills/definitions/technical-writing/index.ts, skills/definitions/technical-writing/SKILL.md
- Rationale: Owns document structure and the reader's layer. Alternative that lost: `grammar`; grammar owns the tells inside a sentence and cannot pick the document's mode or order.
- Evidence: 1,513 model tokens; loses its one judged row to `worktree-cleanup` (0/1 bm25-desc) and fires on one negative prompt.

## skill:typescript-best-practices

- Fit: redesign
- Usage: This type has three optional fields and a cast; how do I make the states impossible? / Should this be a discriminated union, a branded primitive, or a schema?
- Data: The TypeScript forms: discriminated unions, branded primitives, `unknown` at the edge, a schema over hand-rolled guards, narrowing order, `satisfies`, `as const`, the `never` default, and the four reasons an `as` exists.
- Seam: `ctx.skill.transform` with `SkillEditor.add` (`packages/plugin/src/effect/skill.ts` at v2.4.5).
- Modules: skills/definitions/typescript-best-practices/index.ts, skills/definitions/typescript-best-practices/SKILL.md
- Rationale: Owns the syntax layer under the type-discipline principle. Alternative that lost: leave it to `principle-type-system-discipline`; that leaf decides whether to strengthen a type, while this shows the form while typing.
- Evidence: 1,820 model tokens; loses its one judged row to `principle-make-states-unrepresentable` (0/1 bm25-desc). No test compiles the examples.

## skill:why

- Fit: redesign
- Usage: Why is this function shaped this way? Check the git history. / This guard looks impossible; find out what forced it.
- Data: Rationale from git: commit subjects and bodies, blame on the line, and the introducing commit. `bodies: 0` is a valid answer.
- Seam: `ctx.skill.transform` with `SkillEditor.add`; evidence comes from `tools.spectre.history` (`tools/definitions/history/index.ts`).
- Modules: skills/definitions/why/index.ts, skills/definitions/why/SKILL.md
- Rationale: Owns recurrence from history and admits when git is silent. Alternative that lost: `how`; how explains what the code does, which is silent on what forced it.
- Evidence: 1,449 model tokens; wins its one judged row but fires on 2 negative prompts; `tools.spectre.history` is covered by 23 passing tests in `test/history`.

## skill:worktree-cleanup

- Fit: keep
- Usage: Reclaim disk from the merged worktrees but do not lose the unpushed one. / git worktree list is longer than the work in it; tell me what is safe.
- Data: The bucket report: one row per worktree with hold-wip, hold-unpushed, safe or review, the evidence, problems, and what was deliberately left.
- Seam: ctx.skill.transform at v2.4.5; tools.spectre.worktrees({}) computes the buckets and tools.spectre.worktrees({action:'remove'}) does the removal.
- Modules: skills/definitions/worktree-cleanup/SKILL.md, skills/definitions/worktree-cleanup/index.ts
- Rationale: It exists to act on a pure-function classification rather than an eyeball. The alternative that lost is git worktree list plus judgement: the branch with one unpushed commit is exactly the one that looks unused.
- Evidence: 1,413 loaded tokens; 1/1 top-1. It was loaded twice in the 13-session, 7-day window, the most-loaded skill in this group.

## tool:brain

- Fit: keep
- Usage: Before answering a question about this project's history, recall the claims that mention the file. / After learning a gotcha, assert it with git co-change evidence so the next session sees it.
- Data: Immutable neuron Markdown {id, kind, claim, subject[], at} under .spectre/brain/neurons; append-only synapses {kind, from, to?, why, at, until?}; recall, assert, relate, supersede, demote and status outputs.
- Seam: ctx.session.hook(prompt) at packages/plugin/src/effect/session.ts:210 and ctx.session.instructions.entry.put at :245 for the cortex block; writes go to plain files, not host storage.
- Modules: tools/definitions/brain/index.ts, tools/definitions/brain/ledger.ts, tools/definitions/brain/neuron.ts, tools/definitions/brain/standing.ts, tools/definitions/brain/recall.ts, tools/definitions/brain/evidence.ts, tools/definitions/brain/inject.ts, skills/definitions/playbook-brain, agents/definitions/mnemonic.ts
- Rationale: The problem is a fact the checkout cannot show, and the host has no memory store. The alternative that lost is a static AGENTS.md block, which cannot rank against a prompt, supersede a claim, or carry per-claim evidence.
- Evidence: 2,603 model tokens; 96 tests pass in test/brain; the injected cortex block was measured at 593 tokens for a root session and 246 for a subagent on this worktree's brain.

## tool:canvas

- Fit: keep
- Usage: Turn a pull request or local diff into a review page with per-file evidence and citation points. / Publish a session DAG, a brain connectome, or a Nocturna dashboard as one artifact URL.
- Data: Content union page, report, diagram, pr, board, brain, session, nocturna; diff evidence {subject, totals, cross, files, warnings}; publish {id, url, provider, title}; patch operations on saved canvas state.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24; publish.ts resolves the host opencode.artifact_create/update/read tools from ctx.tool.list() and does not write its own artifact store.
- Modules: tools/definitions/canvas/index.ts, tools/definitions/canvas/content.ts, tools/definitions/canvas/compose.ts, tools/definitions/canvas/pr.ts, tools/definitions/canvas/publish.ts, tools/definitions/canvas/board.ts, tools/definitions/canvas/brain.ts, tools/definitions/canvas/session.ts, tools/definitions/canvas/nocturna.ts
- Rationale: The host stores and serves an artifact, but it does not compose a review, a dashboard, or a connectome. The alternative that lost is asking the model to write custom HTML per request, which loses the shared renderers and the d3 bundle.
- Evidence: 7,916 model tokens, the heaviest tool definition; 187 tests pass across 16 files in test/canvas; publish.ts reports the artifact flag-off path as unavailable rather than failing the session.

## tool:comments

- Fit: keep
- Usage: Before a cleanup, inventory every lint and type suppression in the changed directories. / While reviewing a file, list its docblocks and comment lines with the file and line that carry them.
- Data: Hits {file, line, kind: comment | doc | suppression, text}, plus errors, empty targets, total, suppressions, scanned, and truncated on a page of 400 by default.
- Seam: ctx.tool.transform(editor.add) at packages/plugin/src/effect/tool.ts:11-24; Tool.Info at packages/schema/src/tool.ts:69-90, registered idempotent on permission read.
- Modules: tools/definitions/comments/index.ts
- Rationale: It exists so a suppression inventory is one lexical pass that survives mid-edit syntax. The alternative that lost is shell rg, which cannot tell eslint-disable from a prose comment or page file and line hits.
- Evidence: 504 model tokens; 30 tests pass in test/comments; the 7-day nocturna window recorded 12 tools.spectre.comments calls, the most-used Spectre tool after shell, read and execute.

## tool:goal

- Fit: keep
- Usage: Arm the built-in /goal loop with an objective, a falsifiable predicate, and one check command. / On resume, read the live goal rounds and the ledger path before taking the next unit.
- Data: Contract {objective, predicate, check, evidence?, playbook?}; host GoalView {id, objective, status, reason?, rounds, maxRounds, stalls?, updatedAt}; armed/read/rejected/failed outputs plus the .spectre/run.md ledger path.
- Seam: ctx.session.command dispatches the host goal command at packages/client/src/effect/api/api.ts:227-237; ctx.rpc(Goal.Definition).get reads the state back at packages/schema/src/goal.ts; ctx.session.get checks parent and directory.
- Modules: tools/definitions/goal/index.ts, tools/definitions/goal/contract.ts, tools/definitions/goal/ledger.ts, tools/definitions/goal/read.ts
- Rationale: The host loop judges free-text and cannot require a checkable predicate, refuse a goal on main, or prove the command was not shadowed. The alternative that lost is a skill telling the user to type /goal, which loses the contract and the readback.
- Evidence: 1,028 model tokens; 33 tests pass in test/goal; the 4,000-character and &, <, > refusals match the host goal escaping rules.

## tool:history

- Fit: keep
- Usage: Blame the line that keeps breaking to learn who last changed it and when. / Find the commit that introduced a string nobody documented, through a pickaxe search.
- Data: Report {path, found, introducedBy?, commits [{sha, short, date, author, subject, body, reverts}], blame?, ownership?, reverts, authors, first?, last?, bodies, problems?}.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24, codemode idempotent and permission read; there is no host history API, so read.ts spawns git in the project directory.
- Modules: tools/definitions/history/index.ts, tools/definitions/history/read.ts, tools/definitions/history/parse.ts, skills/definitions/why
- Rationale: A line's reason is not in the tree, and the host VCS surface stops at info, base, branches, status and diff. The alternative that lost is shell git log, which spends turns on unstructured text and has no ownership math.
- Evidence: 991 model tokens; 26 tests pass across test/history (23) and test/tools/history.test.ts (3).

## tool:nocturna

- Fit: keep
- Usage: After a costly week, collect the sessions that wasted tokens and name the tool errors and compactions. / Inspect the turn-by-turn traces of the two worst sessions and watermark them as audited.
- Data: SessionDigest {id, parentID?, agent?, model?, cost, tokens, compacted, userTurns, assistantSteps, compactions, retries, subagentsSpawned, shellFailed, skillsLoaded[], tools[], anomalyScore, telemetryCoverage}; per-project updatedAt watermarks in ctx.storage.
- Seam: ctx.session.list/context at packages/plugin/src/effect/session.ts:228-248, ctx.event.subscribe for live skill telemetry, and ctx.storage at packages/plugin/src/effect/storage.ts:1-12.
- Modules: tools/definitions/nocturna/index.ts, tools/definitions/nocturna/digest.ts, tools/definitions/nocturna/telemetry.ts, tools/definitions/nocturna/telemetry-store.ts, tools/definitions/nocturna/ledger.ts, agents/definitions/nocturna.ts
- Rationale: The host supplies the session window and totals, but not the per-message tally that names the waste. The alternative that lost is reporting only Session.Info, which cannot say which tool failed or which skill loaded.
- Evidence: 3,406 model tokens; 27 tests pass across test/tools/nocturna.test.ts (15) and test/tools/nocturna-telemetry.test.ts (12); the 7-day collect produced 13 sessions, 644 tool calls, 2 tool errors and 1 compaction.

## tool:papercuts

- Fit: keep
- Usage: Before retrying a broken Spectre surface, query the known workarounds from other repositories. / File a structured tried, expected, actual report after a tool or skill misbehaves.
- Data: Occurrence {v, id, groupId, targetKind, target, tried, expected, actual, suggestedFix?, workaround?, projectId, repo, sessionID?, agent?, opencodeVersion, at}; state events fold into groups; query returns totals and grouped items.
- Seam: ctx.storage get/set/scan at packages/plugin/src/effect/storage.ts:1-12, a plugin-global namespace; ctx.location.project.id and canonical stamp the project on every record.
- Modules: tools/definitions/papercuts/index.ts, tools/definitions/papercuts/fold.ts, tools/definitions/papercuts/normalize.ts, tools/definitions/papercuts/redact.ts, tools/definitions/papercuts/store.ts
- Rationale: A workaround found in one repository is invisible in the next, and the host storage is the one place outside the project. The alternative that lost is per-project notes, which defeats the cross-repository outcome.
- Evidence: 2,384 model tokens; 18 tests pass in test/tools/papercuts.test.ts; the store caps 2,000 state rows and 4,000 occurrence rows with a single write permit.

## tool:pr

- Fit: keep
- Usage: Compose a Conventional Commit title and a briefing-shaped PR body from structured fields without touching git. / Commit the named files, push without force, and open or update one pull request.
- Data: Fields {action, cwd?, commit?, type, scope, subject, summary, review, scopeItems, validation, risk, tradeoffs?, breaking?, base?}; output {status, number?, url?, branch?, base?, title?, body?, committed?, pushed, changed?, problems?}.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24 with permission pr; ctx.location.directory and ctx.session.get resolve the working directory at tools/definitions/pr/index.ts:70-90.
- Modules: tools/definitions/pr/index.ts, tools/definitions/pr/fields.ts, tools/definitions/pr/read.ts, tools/definitions/pr/render.ts, tools/definitions/pr/lint.ts
- Rationale: The host has no PR composer and gh alone does not enforce the repository body contract or idempotent update. The alternative that lost is a skill that runs gh pr create, which loses lint, the validation section and the update path.
- Evidence: 1,585 model tokens; 45 tests pass in test/pr; the 7-day window recorded 2 tools.spectre.pr calls.

## tool:prose

- Fit: keep
- Usage: Check a Markdown report against ASD-STE100 hard rules before publishing it. / Rule on whether a word is approved for a part of speech against the configured dictionary.
- Data: Findings {file, line, rule, level: hard | advisory, text, why}; rulings {word, verdict, pos?, headword, approvedFor, alternatives, meaning, page}; hard, advisory, total, scanned, truncated, dictionary issue.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24, permission read; it reads the dictionary path configured in spectre.json through the routing load path.
- Modules: tools/definitions/prose/index.ts, tools/definitions/prose/rules.ts, tools/definitions/prose/dictionary.ts, tools/definitions/prose/DICTIONARY.md
- Rationale: Simplified Technical English needs rule and dictionary checks that a generic spellcheck or shell lint does not provide. The alternative that lost is a style skill, which gives advice but cannot page exact file and line findings.
- Evidence: 1,054 model tokens; 43 tests pass in test/tools/prose.test.ts; the 7-day window recorded 4 tools.spectre.prose calls.

## tool:ripwire

- Fit: keep
- Usage: Before a commit, run the quality delta and the affected-test check on the edited paths. / Audit which sessions edited code without ever running a ripwire measurement.
- Data: Check {status, sha, gating, regressions, newSymbols, newSymbolRows, testsToRun, paths, commands, summary} or report {project, sessions, findings {session, parent?, count, missing}, summary}.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24, codemode idempotent; ctx.storage records per-project usage at tools/definitions/search/measure.ts:207.
- Modules: tools/definitions/search/ripwire.ts, tools/definitions/search/measure.ts, tools/definitions/search/contract.ts, tools/definitions/search/probe.ts
- Rationale: It turns the ripwire CLI into a landing gate and a usage audit rather than a command the model may forget. The alternative that lost is a skill that says run ripwire, which cannot refuse the commit or push that follows.
- Evidence: 663 model tokens; the test/search suite passes 348 tests; the 7-day window recorded 5 tools.spectre.ripwire calls.

## tool:routing

- Fit: redesign
- Usage: Pick the cheapest model that fits a subagent task before spawning it. / Validate spectre.json and report every profile that resolves before a delegation starts.
- Data: Tables {models, priority, crosscheck, profiles, judge, dictionary}; Resolution {agent, primary, crosscheck?, crosscheckProblem?, excluded[]}; output resolved, setup, declined, or problems.
- Seam: ctx.model.list/default at packages/plugin/src/effect/model.ts:25-28; ctx.session.get for the calling directory; the guard hooks at packages/plugin/src/effect/tool.ts:26-62.
- Modules: tools/definitions/routing/index.ts, tools/definitions/routing/resolve.ts, tools/definitions/routing/policy.ts, tools/definitions/routing/judge.ts, tools/definitions/routing/jev.ts, tools/definitions/routing/guard.ts, tools/definitions/routing/host.ts, tools/definitions/routing/types.ts
- Rationale: The resolver and the JEV judge own model choice; the lexical fallback and all-or-nothing table validation do not. The alternative that lost is a pure experimental.model.resolve plugin, which cannot cross providers or choose an agent.
- Evidence: 2,353 model tokens; 319 tests pass in test/routing; the lexical arm scores 18/42 (42.9%) with 7 of 8 negative fires while the JEV arm scores 39/42 (92.9%), so judge.ts rank/lexicalJudge should be deleted.

## tool:search

- Fit: keep
- Usage: Find the symbol and call graph behind a code question instead of matching a line. / Expand a symbol body after the answer names it.
- Data: Input query, pattern, expand, kind, path, budget, page, fresh; output {tool, verb, status, command, answer, rerouted?, reason, note}; per-session memory and reroute maps keyed by session and call ID.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24 with codemode false; attachSearch registers ctx.tool.hook(execute.before) at tools/definitions/search/apply.ts:719 and ctx.session.hook(context) at :732.
- Modules: tools/definitions/search/index.ts, tools/definitions/search/run.ts, tools/definitions/search/policy.ts, tools/definitions/search/apply.ts, tools/definitions/search/state.ts, tools/definitions/search/signals.ts, tools/definitions/search/contract.ts
- Rationale: It is the discovery surface, so it stays direct rather than behind a Code Mode search call. The alternative that lost is pinning it into the Code Mode catalog, which spends its schema tokens in every session and is asserted absent by test/tools/reachable.test.ts.
- Evidence: 852 model tokens; 348 tests pass across 18 files in test/search; the tool guards the root path and permission before spawning the index.

## tool:skills

- Fit: keep
- Usage: Rank the skill catalog against a task before choosing an exact id for the native skill tool. / Preview one skill's headings, opening lines and reference files without loading its full body.
- Data: Rows {id, tier, group?, category?, score?, summary, description?, bodyTokens}; inspect adds headings, preview, references, autoinvoke and loadWith; not-found adds suggested ids.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24; the tool reads the plugin's own definitions through skills/definitions, not the host skill registry.
- Modules: tools/definitions/skills/index.ts, tools/definitions/skills/rank.ts, skills/definitions/index.ts
- Rationale: All but ripwire register with autoinvoke false, so the host available_skills block does not list the 85 bodies; this is the searchable catalog in front of the exact-id skill tool. The alternative that lost is registering every skill for the host list, measured at 13,882 always-on tokens.
- Evidence: 1,508 model tokens; 5 tests pass in test/tools/skills.test.ts; the ranker was measured at 88.1% hit@1 on the tuned corpus and 81.3% held-out in the challenge report, while blind description routing remains 22.2% hit@1.

## tool:solidjs

- Fit: keep
- Usage: Before adding a component, find whether this project runs Solid 1, Solid 2, or a mix. / After a dependency bump, audit Solid source for version-mixing and broken reactivity.
- Data: Detect report {directory, mode, compatible, framework, solid, start, router, meta, jsxImportSource, config, evidence, warnings, incompatible}; audit adds findings {rule, severity, file, line, message, fix}, files, errors, warnings, total, truncated.
- Seam: ctx.tool.transform(editor.add) at packages/plugin/src/effect/tool.ts:11-24; the tool declares permission read and computes from package manifests, lockfiles, Vite config, and source files.
- Modules: tools/definitions/solidjs/index.ts, tools/definitions/solidjs/detect.ts, tools/definitions/solidjs/audit.ts, skills/definitions/solidjs-best-practices
- Rationale: Solid 1 and the 2.0 release candidate look alike and do not mix, and a wrong guess fails at compile or hydration. The alternative that lost is the solidjs-best-practices skill alone, which teaches rules but cannot read the installed version.
- Evidence: 1,889 model tokens; 25 tests pass in test/tools/solidjs.test.ts; the 1,473-token output schema is 78% of the loaded cost.

## tool:stack

- Fit: redesign
- Usage: Read the open PR stack and learn which PR to fix first. / Use the stack verdict as the predicate of a babysit goal.
- Data: Snapshot {number, kind, mergeable, mergeStateStatus, isDraft, reviewDecision, ci, threads, mergedAt}; Row adds decision and blocker; output {stack: blocker | waiting | clear, blocker?, ready, rows, problems?}.
- Seam: ctx.tool.transform at packages/plugin/src/effect/tool.ts:11-24, codemode idempotent and permission read; read.ts spawns gh pr list/view and one GraphQL reviewThreads query per PR.
- Modules: tools/definitions/stack/index.ts, tools/definitions/stack/classify.ts, tools/definitions/stack/read.ts
- Rationale: The host has no PR stack and gh alone does not rank conflicts ahead of threads ahead of checks ahead of gates. The alternative that lost is parsing gh pr list in a skill, which loses the tiered blocker and the whole-stack clear verdict.
- Evidence: 637 model tokens; 31 tests pass in test/stack; decide() returns ready when gh answers mergeable UNKNOWN, and a real open PR read clear on the first call while gh reported CONFLICTING minutes later.

## tool:worktrees

- Fit: redesign
- Usage: Open a worktree for a named unit of work and move this session into it. / Before cleanup, classify every worktree as safe, review, hold-wip, or hold-unpushed.
- Data: Rows {path, branch, head, ageDays, merged, dirty, remote, pr, bucket}, counts; outputs opened, unverified, rejected, failed, removed, already-gone, with the moved directory on the outcomes that moved the session.
- Seam: ctx.worktree.create/remove at packages/plugin/src/effect/worktree.ts, ctx.session.move at packages/client/src/effect/api/api.ts:205-211, and ctx.rpc(Goal.Definition).get at packages/schema/src/goal.ts.
- Modules: tools/definitions/worktrees/index.ts, tools/definitions/worktrees/classify.ts, tools/definitions/worktrees/read.ts, tools/definitions/worktrees/survey.ts, tools/definitions/worktrees/return/index.ts
- Rationale: The host creates and removes a directory; it does not decide whether removal is safe or move the caller out first. The alternative that lost is a skill calling opencode.worktree_create and opencode.session.move, which loses the bucket, the readback and the goal guard.
- Evidence: 1,383 model tokens; 93 tests pass in test/worktrees; read.ts:91 mainOf matches only branch === "main" and survey.ts:72 compares origin/main, so a repository on master returns "git reported no worktree on main".

## tui:artifacts

- Fit: keep
- Usage: Open the artifacts gallery for this project. / Review the HTML report I generated in this session.
- Data: ArtifactSummary and ArtifactReadResult records from client.experimental.artifacts, a Bun.serve gallery over artifact files, and browser-open state; 0 model tokens.
- Seam: TUI plugin context (context.ui.dialog, ui.toast, ui.router, client.experimental.artifacts) at packages/plugin/src/tui/context.ts; the host artifact store and file serving live at packages/core/src/tool/plugin/artifact.ts and packages/protocol/src/groups/artifact.ts.
- Modules: tui/artifacts/index.ts, tui/artifacts/open.ts, tui/artifacts/server.ts, tui/artifacts/store.ts, test/tui/artifacts.test.ts
- Rationale: The host stores and serves artifacts but ships no TUI surface that lists or opens them at 2.4.5, so this adds the picker, gallery server, and browser opener. Alternative that lost: rely on the URL the canvas tool prints, which loses project scope, listing, and reopening. It duplicates host storage and serving by design; it does not duplicate the terminal browser.
- Evidence: 11 artifacts tests pass; git grep -c -i artifact v2.4.5 -- packages/tui/src returns 0; 26,127 source tokens and 0 model tokens; artifacts are off in release builds unless the flag is set.

## tui:routing

- Fit: keep
- Usage: Edit the model allowlist and routing profiles from the terminal. / Open /routing to see what each profile resolves to and why.
- Data: The spectre.json tables (models, priority, crosscheck, profiles, judge), an editable Draft with validation problems, and routing history derived from spectre_routing and execute parts.
- Seam: ui.router.register, ui.slot, ui.panel, ui.model.current, and ui.dialog at packages/plugin/src/tui/context.ts:170-212 and 495-547; config reads and writes go through tools/definitions/routing load and writeConfig.
- Modules: tui/routing/blade.tsx, tui/routing/controller.tsx, tui/routing/controls.tsx, tui/routing/data.ts, tui/routing/history.ts, tui/routing/page.tsx
- Rationale: It is the only editor and explanation surface for spectre.json: the routing tool spends a decision but never shows the table, and the host has no routing page. Alternative that lost: hand-edit spectre.json, which gives no validation feedback, resolved-cost preview, or history of why a profile was chosen.
- Evidence: 97 routing tests pass (page 35, data 31, history 16, preview 5, blade 4, judge 6); 46,732 source tokens and 0 model tokens; worker-1 architecture keeps the page as the only editor for the file.

## tui:savings

- Fit: keep
- Usage: How many tokens did the read shunt save this session? / Show which optimization tools saved bytes and which escalated.
- Data: SavingsReport buckets for read-shunt, spectre_search, biome, and python, each with hits, summarized and escalated counts, raw/served/saved bytes, and per-event detail.
- Seam: registerTranscriptSidebarPanel in tui/sidebar.tsx onto ui.slot, parsing completed tool-part payloads from context.data.session.message.list at packages/plugin/src/tui/context.ts:170-212.
- Modules: tui/savings/blade.tsx, tui/savings/index.tsx, tui/savings/sidebar.tsx, tui/savings/usage.ts
- Rationale: The measured savings payload exists only in the transcript tool part, so the only honest surface is a fold over those parts. Alternative that lost: report savings in the tool output alone, which disappears once the transcript scrolls and cannot total a session.
- Evidence: 16 tests pass (9 usage, 3 blade, 4 sidebar); 5,662 source tokens and 0 model tokens; the bytes-to-tokens ratio is the repo's own bytes / 4 estimator, not a provider tokenizer count.

## tui:subagents

- Fit: keep
- Usage: Which subagent profile spent the most in this session? / Show each child run matched to its routing profile.
- Data: SessionUsage rows partitioned into routing profiles, main-agent runs, and compaction, each run carrying tokens, cost, model refs, timestamps, and outcome; profiles resolved through tools/definitions/routing.
- Seam: ui.slot sidebar.content and session.panel plus data.session root/family/status/message.list and data.location.model.list/sync at packages/plugin/src/tui/context.ts:170-212.
- Modules: tui/subagents/blade.tsx, tui/subagents/index.tsx, tui/subagents/routing.ts, tui/subagents/sidebar.tsx, tui/subagents/usage.ts
- Rationale: It partitions one root session's spend by routing profile and child run, which the host stats only counts as a subagent total with no per-profile rows or session scope. Alternative that lost: extend the host /stats page, which takes no sessionID and carries no profile identity.
- Evidence: 5 tests pass in test/tui/subagents-blade.test.ts; 7,595 source tokens and 0 model tokens; the challenge gap records that no live session has fed the panel.

## tui:tools

- Fit: keep
- Usage: Which tools spent the tokens in this session? / Show per-tool call counts and token shares in the sidebar.
- Data: Per-tool calls, shared-call counts, and pro-rated TokenTotals from assistant messages, plus one persisted open/closed flag in context.storage.
- Seam: context.ui.slot append to sidebar.content and session.panel, context.data.session.message.list, and context.storage.store at packages/plugin/src/tui/context.ts:170-212.
- Modules: tui/tools/blade.tsx, tui/tools/index.tsx, tui/tools/sidebar.tsx, tui/tools/usage.ts, tui/sidebar.tsx
- Rationale: The panel answers per-tool token attribution for one session, which the host cannot: ExperimentalSessionStatsInput has no sessionID and ToolUsage has no token field. Alternative that lost: read the host /stats page, which aggregates by time or project and reports calls only. Host overlap is partial, not duplicate.
- Evidence: 16 tests pass (9 usage, 2 blade, 5 sidebar); 2,439 source tokens and 0 model tokens; host stats schema cited in worker-5 decisions.json; no live session has fed the panel (evidence.md gap).

## Gaps

- None.
