# Research: OpenCode v2.0.0 → v2.4.5 and the Spectre harness

This directory persists the evidence behind the harness review. A later run should read the JSON, not re-crawl the web page.

## What is here

| Path | What it holds | How to regenerate |
| --- | --- | --- |
| `opencode-changelog/` | Every release from v2.0.0 to v2.4.5, split into one file per version, plus the merged catalog. | `bun run opencode-changelog/extract.ts && bun run opencode-changelog/merge.ts` |
| `opencode-changelog/catalog.json` | 967 changes: new, updated, API, removed, breaking, upgrade. Each has version, date, area, PRs, Spectre impact, and a one-line reason. | `merge.ts` |
| `opencode-changelog/api-diff.json` | 100 plugin/SDK API changes between v2.0.0 and v2.4.5, read with `git show` at both tags. 15 are breaking. | copied from the API-diff worker · re-run the commands in `opencode-changelog/api-diff.md` |
| `spectre-catalog/catalog.json` | 118 Spectre features: 85 skills, 16 tools, 7 commands, 5 agents, 5 TUI features. `spectre-lean` is a sixth agent, added after the audit. Each feature has files, description, token cost, imports, and `ctx` domains. | `bun run spectre-catalog/build.ts` |
| `spectre-catalog/catalog.enriched.json` | The same catalog with model-facing tokens separated from source size. A TUI feature costs 0 model tokens · its source size is not a prompt cost. | `bun run evaluation/enrich.ts` |
| `spectre-catalog/tool-cost.json` | Exact description + JSON Schema token estimate for all 16 tools, produced by importing the live definitions and `Schema.toJsonSchemaDocument`. | `bun run spectre-catalog/measure-tools.ts` |
| `evaluation/capabilities.json` | The 24 capabilities that group the 118 features, with model tokens, source tokens, `ctx` domains, and feature lists. | `bun run evaluation/capabilities.ts` |
| `evaluation/evidence.md` | The baseline: typecheck, 1,955 tests before the routing fix and 1,956 after, API audit, token economy, skill-routing numbers, and what is still unmeasured. | update when a measurement is re-run |
| `evaluation/skill-routing.txt` | Raw `ripwire --eval-skills` output: 221 rows, 85.7% hit@1 for BM25 descriptions after the description rewrite. The original 178 rows scored 96.9%. | `bun run evaluation/measure-skill-routing.ts` |
| `evaluation/skill-routing-blind.txt` | Frozen 32-row blind skill slice: 22.2% hit@1, AUC 0.704. | `bun run evaluation/measure-skill-blind.ts` |
| `evaluation/skill-routing-blind2.txt` | Fresh 55-row batch after the rewrite: 16.4% hit@1, AUC 0.873. The batch is now tuned. | `bun run evaluation/measure-skill-blind2.ts` |
| `evaluation/routing-eval/` | Blind profile eval: 50 rows, lexical 42.9%, JEV 92.9%, live model 95.2%, plus the scratch config. | `bun run eval:routing -- --blind` |
| `evaluation/skill-model-blind.json` | Live skill arms: 71.9% on the tuned frozen slice, 53.5% acceptable on 43 fresh blind6 rows, 57.9% on 57 fresh blind7 rows, tier splits, variance, and the review. | `bun run eval -- --agent=spectre` |
| `evaluation/outcome-7tasks.json` | Seven task outcomes under bare, Spectre, and skill arms. All pass. Single-session tasks cost 2.3-3.4× more; a two-session handoff costs 3.6-3.7× less; a three-session chain costs 7.9-8.5× less. | `bun run eval/outcome.ts` |
| `evaluation/outcome-lean-ab.json` | Paired five single-session tasks, agent against lean: both 5/5. Agent 510,043, lean 389,310 (24% less). Lean wins 3 of 5. | `SPECTRE_OUTCOME_ARMS=agent,lean bun run eval/outcome.ts <ids>` |
| `evaluation/outcome-lean-single.json` | A second lean-only sample of the same five tasks: 5/5, 339,007 tokens. | `SPECTRE_OUTCOME_ARMS=lean bun run eval/outcome.ts <ids>` |
| `evaluation/outcome-lean-chain.json` | The lean agent, three-session chain: pass, 314,243 tokens, 12.3× less than bare. | `SPECTRE_OUTCOME_ARMS=lean bun run eval/outcome.ts brain-chain` |
| `evaluation/gate-blind6.json` | Model fit gate on blind6. v1 precision 0.74 / recall 0.47. v2 precision 0.67 / recall 0.86. Not integrated: the blind review loses no valid rows. | `SPECTRE_GATE_BATCH=eval/blind6.json SPECTRE_GATE_REVIEW=eval/blind6.review.json bun eval/gate.ts` |
| `evaluation/reask-blind6.json` | One re-ask round: 10 of 41 drops recovered. The batch moves from 43/84 to 53/84 fair. | `SPECTRE_WRITER_ONLY=<ids> SPECTRE_WRITER_AVOID=eval/blind6-avoid.json bun eval/writer.ts` |
| `evaluation/reask-blind7.json` | Batch 7 recipe: 46/84 first pass, 11/38 re-ask, 57/84 final fair. Live 57.9% acceptable. | same recipe with the blind7 files |
| `evaluation/usage-30d.json` | 30-day usage: 225 sessions in the window, 100 analyzed, 13,774 tool calls. | `tools.spectre.nocturna({ action: "collect", days: 30, limit: 250 })` |
| `evaluation/live-registration.txt` | Live OpenCode 2.4.5 registration: 5 agents at the capture, 85 skills, 16 tools, 7 commands, model replied `ok`. `spectre-lean` is the sixth and ran in the outcome eval. | rerun the command in the file |
| `features/` | One architecture sketch per feature, merged from five workers. | `bun run features/merge.ts` |
| `challenge/implemented.json` | Status of every redesign verdict: the commit and evidence for the implemented ones, and why the others stopped or stay open. | update when a redesign lands |
| `dashboard/index.html` | Self-contained evidence dashboard. Open it in a browser · no build step, no CDN. | `bun run dashboard/build.ts` |
| `dashboard/screenshot.png` | Full-page render captured with Playwright. | Playwright against a local static server |

## Reading the numbers

- `modelTokens` is what a model pays when a feature is loaded. Skills: the `SKILL.md` body. Tools: description plus input/output JSON Schema. Commands: the prompt. Agents: the system prompt. TUI: 0.
- `sourceTokens` is source size / 4. It is never a model cost.
- The push skill catalog is **1,447 tokens** always present in the `spectre` agent prompt, including 138 tokens for the 25 playbook ids. The push skill bodies are paid only when a skill is chosen.
- The Code Mode catalog is **200 tokens**. The 30,756 tool-definition tokens are paid only when a tool is loaded.
- The estimator is UTF-8 bytes / 4, the same convention as `skills/catalog.ts`. It is not a provider tokenizer count.
- `impact` on a changelog entry is a Spectre capability id from `swarms/changelog/taxonomy.json`. Empty means the change has no grounded link to Spectre.

## Known gaps

- v2.0.0 is the V2 baseline. v2.0.16 and v2.1.1 have no catalogued items · v2.0.18 had no in-scope items. Each is recorded in `catalog.json.gaps`.
- v2.0.0–v2.0.25 are reconstructed from git commits, not reviewed release notes. They are less precise than v2.0.26+.
- All 85 skills have a row. Blind coverage is partial: blind6 has 43 fair rows, and a 60-row batch moved about 5 points between runs. The tuned corpus is not a blind number.
- Live registration is measured at 2.4.5. No live execution of each tool.
- The blind profile eval has a live model arm at 95.2%. The skill eval has live arms: 71.9% on the tuned frozen slice, and 53.5% acceptable on 43 fresh blind6 rows. A 60-row batch moved about 5 points between runs, so single runs are noisy.

## Updating for a new OpenCode release

1. Copy the new `CHANGELOG.md` into `opencode-changelog/` and add the new version to the page source if it is not there.
2. Run `extract.ts` and `merge.ts`. The merge reads the worker directories under `~/.local/share/spectre/opencode-v2-deep-dive/swarms/changelog/` · a fresh run needs the briefs and workers again.
3. Diff the plugin API at the old and new tags. The target files are listed in `opencode-changelog/api-diff.md`.
4. Re-run `spectre-catalog/build.ts`, `measure-tools.ts`, `evaluation/enrich.ts`, and `evaluation/capabilities.ts`.
5. Re-run `evaluation/measure-skill-routing.ts` after any skill description change.
6. Rebuild the dashboard and re-check the screenshot.
