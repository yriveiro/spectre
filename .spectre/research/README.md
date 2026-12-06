# Research: OpenCode v2.0.0 → v2.4.5 and the Spectre harness

This directory persists the evidence behind the harness review. A later run should read the JSON, not re-crawl the web page.

## What is here

| Path | What it holds | How to regenerate |
| --- | --- | --- |
| `opencode-changelog/` | Every release from v2.0.0 to v2.4.5, split into one file per version, plus the merged catalog. | `bun run opencode-changelog/extract.ts && bun run opencode-changelog/merge.ts` |
| `opencode-changelog/catalog.json` | 967 changes: new, updated, API, removed, breaking, upgrade. Each has version, date, area, PRs, Spectre impact, and a one-line reason. | `merge.ts` |
| `opencode-changelog/api-diff.json` | 100 plugin/SDK API changes between v2.0.0 and v2.4.5, read with `git show` at both tags. 15 are breaking. | copied from the API-diff worker · re-run the commands in `opencode-changelog/api-diff.md` |
| `spectre-catalog/catalog.json` | 118 Spectre features: 85 skills, 16 tools, 7 commands, 5 agents, 5 TUI features. Each has files, description, token cost, imports, and `ctx` domains. | `bun run spectre-catalog/build.ts` |
| `spectre-catalog/catalog.enriched.json` | The same catalog with model-facing tokens separated from source size. A TUI feature costs 0 model tokens · its source size is not a prompt cost. | `bun run evaluation/enrich.ts` |
| `spectre-catalog/tool-cost.json` | Exact description + JSON Schema token estimate for all 16 tools, produced by importing the live definitions and `Schema.toJsonSchemaDocument`. | `bun run spectre-catalog/measure-tools.ts` |
| `evaluation/capabilities.json` | The 24 capabilities that group the 118 features, with model tokens, source tokens, `ctx` domains, and feature lists. | `bun run evaluation/capabilities.ts` |
| `evaluation/evidence.md` | The baseline: typecheck, 1,955 tests before the routing fix and 1,956 after, API audit, token economy, skill-routing numbers, and what is still unmeasured. | update when a measurement is re-run |
| `evaluation/skill-routing.txt` | Raw `ripwire --eval-skills` output: 221 rows, 84.2% hit@1 for BM25 descriptions, per-skill coverage. The original 178 rows scored 96.9%. | `bun run evaluation/measure-skill-routing.ts` |
| `dashboard/index.html` | Self-contained evidence dashboard. Open it in a browser · no build step, no CDN. | `bun run dashboard/build.ts` |
| `dashboard/screenshot.png` | Full-page render captured with Playwright. | Playwright against a local static server |

## Reading the numbers

- `modelTokens` is what a model pays when a feature is loaded. Skills: the `SKILL.md` body. Tools: description plus input/output JSON Schema. Commands: the prompt. Agents: the system prompt. TUI: 0.
- `sourceTokens` is source size / 4. It is never a model cost.
- The push skill catalog is **1,272 tokens** always present in the `spectre` agent prompt. The 52,861 push skill bodies are paid only when a skill is chosen.
- The Code Mode catalog is **200 tokens**. The 30,756 tool-definition tokens are paid only when a tool is loaded.
- The estimator is UTF-8 bytes / 4, the same convention as `skills/catalog.ts`. It is not a provider tokenizer count.
- `impact` on a changelog entry is a Spectre capability id from `swarms/changelog/taxonomy.json`. Empty means the change has no grounded link to Spectre.

## Known gaps

- v2.0.0 is the V2 baseline. v2.0.16 and v2.1.1 have no catalogued items · v2.0.18 had no in-scope items. Each is recorded in `catalog.json.gaps`.
- v2.0.0–v2.0.25 are reconstructed from git commits, not reviewed release notes. They are less precise than v2.0.26+.
- The skill-routing eval covers 42 of 85 Spectre skills. 43 have no row, so their routing quality is unmeasured.
- No live registration test ran in this worktree. Typecheck and tests prove compilation and unit contracts, not live host registration.
- No live-model routing eval ran. The skill eval used the lexical `ripwire --eval-skills` arm.

## Updating for a new OpenCode release

1. Copy the new `CHANGELOG.md` into `opencode-changelog/` and add the new version to the page source if it is not there.
2. Run `extract.ts` and `merge.ts`. The merge reads the worker directories under `~/.local/share/spectre/opencode-v2-deep-dive/swarms/changelog/` · a fresh run needs the briefs and workers again.
3. Diff the plugin API at the old and new tags. The target files are listed in `opencode-changelog/api-diff.md`.
4. Re-run `spectre-catalog/build.ts`, `measure-tools.ts`, `evaluation/enrich.ts`, and `evaluation/capabilities.ts`.
5. Re-run `evaluation/measure-skill-routing.ts` after any skill description change.
6. Rebuild the dashboard and re-check the screenshot.
