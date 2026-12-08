---
feature: eval-harness
title: Eval harness
description: Boot a real OpenCode server to score skill routing, profile routing, delegation, and ablation.
status: built
owner: eval/run.ts, eval/routing/run.ts, eval/delegation/run.ts, eval/ablation/run.ts, eval/fixture.ts, eval/score.ts, eval/reporter.ts, eval/README.md
opencode: 2.4.5
verified: 2026-12-08
issues: 200, 201, 202
---

# Eval harness

> Scores what the agent does, not what it says: which skill it loads, which profile it routes to, whether it delegates, and what a skill is worth.

**What you get**

- A hit rate per arm, split by how the model answered, so a stated answer cannot pass as an action.
- The price of each wrong profile beside the hit rate, because a wrong route spends the wrong budget.
- A command that exits non-zero on a regression, with the artifacts needed to audit the run.

## At a glance

| | |
| --- | --- |
| Status | built. Four runners exist and pass a self-test or a corpus test. The routing in-sample slice holds no rows (see Gaps). |
| OpenCode surface | none in the plugin. Each runner drives a child `opencode serve` through `@opencode/client`. The child loads Spectre, which registers through `ctx.skill.transform`. |
| Entry points | `bun run eval`, `bun run eval:routing`, `bun run eval:delegation`, `bun run eval:ablation` |
| Configuration | environment variables and CLI flags only, no config key. See Contract. |
| Tests | `eval/tests/` (15 suites), `eval/routing/tests/` (3), `eval/delegation/tests/` (1), `eval/ablation/tests/` (9), plus `eval/resume/tests/` (6) and `eval/container/tests/` (3) |

## 1. Problem

A maintainer changes one skill description, or one line of the routing table, and needs to know what moved. The old evidence is a demo prompt and a feeling. A model can write "I would load code-hygiene" and never call the skill, and a reader cannot tell the two apart. With more than eighty skills, a plausible answer hides which leaf actually won. A profile table reads well and can still route a task to a model ten times more expensive. A skill can feel useful and add nothing over the same run without it. The harness gives each of those a corpus, a number, and a refusal when the number would lie.

## 2. Mental model

| Term | Meaning |
| --- | --- |
| Runner | One command that boots a host, sends a fixed corpus, and prints a table. |
| Corpus | Rows of `{ prompt, label, provenance }`. A `judged` row names the permitted answers, a `neg` row asks for `none`. |
| Slice | A named subset with a stated honesty: `tuned`, `heldOut`, `blind`, or a scenario slice. |
| Arm | One answerer under test: a model, a lexical matcher, a judge, or a plugin copy. |
| Observation | What the transcript shows the model did, graded as `skill`, `tool`, `text`, or `silent`. |
| Gate | The condition that makes a runner exit non-zero. |

```mermaid Architecture
flowchart LR
  subgraph W["Spectre worktree"]
    C["corpus<br/>fixture.ts"]
    R["runner<br/>eval/*/run.ts"]
    S["score"]
    F["last-run.json<br/>report.md"]
  end
  subgraph H["child opencode serve"]
    P["plugin<br/>ctx.skill.transform"]
    L["session loop"]
    M["model"]
  end
  R -- "preparePlugin(root)" --> P
  R -- "session.prompt(row)" --> L
  L -- "generate" --> M
  P -- "Registered skills" --> R
  L -- "transcript" --> R
  C --> R
  R -- "score(corpus, predictions)" --> S
  S --> F
```

The worktree owns the corpus, the scoring, and the report. The runner stages the published plugin surface into a temporary directory and spawns a child `opencode serve` on it. The child loads that copy, and Spectre calls `ctx.skill.transform` to add each skill. The plugin logs the registered ids, and `startHost` returns a client plus a `registered()` reader for those ids. The runner sends one prompt per row, waits for the turn to settle, and reads the transcript. `observe` grades the answer, and `score` compares it with the row label. The reporter writes the log and the status file. The routing runner asks for a profile instead of a skill and prices each miss. Delegation and ablation run two plugin copies over the same scenario.

## 3. How it integrates with OpenCode

The harness adds no `ctx.*` call of its own. It measures the call Spectre already makes inside a child server. The child loads the package entrypoint, so the whole effect runs. It registers 16 tools and 19 hooks, and the search, brain, and preload paths mutate the prompt the scored model sees. `ctx.skill.transform` is one of them, not the only one.

| OpenCode contract | What Spectre supplies | Source |
| --- | --- | --- |
| `Plugin.Context` effect scope | the plugin instance the child loads from the staged copy | `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/plugin.ts` line 28 |
| `ctx.skill.transform` | the skill catalogue the child registers and the harness scores | `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/skill.ts` line 14 |
| `serve` command and global `--log-level` | the child server and the info-level log the harness reads | `@opencode/cli` `v2.4.5` `packages/cli/src/commands/commands.ts` line 633, `opencode-cli` `packages/cli-rs/crates/cli/src/args.rs` line 616 |
| `POST /api/session/:sessionID/prompt` | the row prompt | `@opencode/protocol` `v2.4.5` `packages/protocol/src/groups/session.ts` line 382 |
| `POST /api/experimental/session/:sessionID/wait` | the end of the assistant turn | `@opencode/protocol` `v2.4.5` `packages/protocol/src/groups/session.ts` line 530 |
| `POST /api/experimental/generate/text` | the routing model arm, one call per row | `@opencode/protocol` `v2.4.5` `packages/protocol/src/groups/generate.ts` line 39 |
| `GET /api/skill` | the weaker catalogue fallback | `@opencode/protocol` `v2.4.5` `packages/protocol/src/groups/skill.ts` line 10 |
| config `plugins` | the staged plugin path the child loads | `@opencode/core` `v2.4.5` `packages/core/src/config/normalize.ts` line 206 |

Spectre owns the `Registered skills` line. `skills/index.ts:28` emits it with `Effect.logInfo`, and the child server prints it because the harness passes `--log-level info`. The harness reads it as the only statement of what the plugin contributed, then falls back to `GET /api/skill` and names the source it used. The plugin path goes through `preparePlugin`, which copies the `package.json` `files` allowlist, so `eval/` and `.git` never reach the host (`eval/container/plugin.ts:40`). `startLive` refuses a CLI below `engines.opencode` and throws `LiveVersionError` (`eval/resume/live.ts:556`). The harness deliberately skips a direct provider call for the skill arms, because that would measure a reconstruction of the prompt instead of the prompt.

## 4. Using it

### Score a skill description change

```sh
bun run eval -- --held-out
SPECTRE_EVAL_BASELINE=eval/baseline.json bun run eval -- --held-out
bun run eval -- --blind --rows=12
```

The first run prints a table and writes `eval/last-run.log` and `eval/last-run.json`. With a baseline set, the next run prints a signed delta per arm, lists every answer that flipped, then rewrites the baseline (`eval/run.ts:280-296`). `--fast` sends the first 12 rows at concurrency 1 with a 1500 ms gap, which suits a model that answers 429 under load.

### Score a routing table change

```sh
bun run eval:routing -- --blind
bun run eval:routing -- --no-model
```

The table prints the hit rate and the price of the misses, priced by the tool's own resolver. `--no-model` drops the chat arm only. The `jev` arm still calls the judge model when the config names one (`eval/routing/run.ts:248-259`). `--tuned` selects the in-sample slice, which holds zero rows at HEAD (`eval/routing/fixture.ts:30`).

### Run the delegation A/B

```sh
bun run eval:delegation -- --self-test
bun run eval:delegation -- --live --trials=3 --model=opencode-go/kimi-k3
```

The self-test is offline and deterministic. The live run compares the plugin built from `main` with the plugin built from the working tree, over eight scenarios. It writes `report.json` and a per-trial `observation.json` under `eval/delegation/.runs/<stamp>/` (`eval/delegation/run.ts:244`).

### Run the ablation

```sh
bun run eval:ablation -- --self-test
bun run eval:ablation -- --live --trials=3 --model=opencode-go/kimi-k3
```

The self-test needs no credential and no server. The live run stages three arms and rotates their order per trial. It writes `report.md` and `report.json` under `eval/ablation/.runs/<stamp>/` (`eval/ablation/report.ts:101-102`).

## 5. Contract

### `bun run eval`

- **Kind:** command (`package.json:27`)
- **Signature:** flag and environment reads, copied from `eval/run.ts:18-35`

```ts
const FAST = Bun.argv.includes("--fast")
const ROWS = Number(Bun.argv.find((a) => a.startsWith("--rows="))?.slice("--rows=".length) ?? (FAST ? 12 : 0))
const CONCURRENCY = Number(Bun.env.SPECTRE_EVAL_CONCURRENCY ?? (FAST ? 1 : 6))
const DELAY = Number(Bun.env.SPECTRE_EVAL_DELAY ?? (FAST ? 1500 : 0))
const ABORT_AFTER = Number(Bun.env.SPECTRE_EVAL_ABORT_AFTER ?? 3)
const SLICE = Bun.env.SPECTRE_EVAL_SLICE ?? Bun.argv.find((a) => a.startsWith("--slice="))?.slice("--slice=".length)
const ONLY = Bun.argv.find((a) => a.startsWith("--model="))?.slice("--model=".length)
const AGENT = Bun.argv.find((a) => a.startsWith("--agent="))?.slice("--agent=".length)
const SKIP_LEXICAL = Bun.argv.includes("--no-ripwire")
```

| Setting | Type | Default | Meaning |
| --- | --- | --- | --- |
| `--blind`, `--held-out` | flag, flag | off | Score only the `blind` or the `heldOut` slice. |
| `--slice=<path>`, `SPECTRE_EVAL_SLICE` | path | none | Score a JSON slice of `{ rows, negatives }`. Conflicts with `--blind` and `--held-out`. |
| `--rows=<n>` | number | 0, else 12 with `--fast` | Score the head of the corpus. |
| `--model=<provider/id>` | string | pinned `opencode-go/minimax-m3.1-flash-free` | Keep one model, one arm per variant (`eval/models.ts:47`). |
| `--agent=<id>` | string | none | Create each session under that agent. |
| `--no-ripwire`, `--fast` | flag, flag | off | Skip the lexical arms, or set rows 12, concurrency 1, delay 1500. |
| `SPECTRE_EVAL_PLUGIN` | path | this checkout | Plugin root the child stages and loads. |
| `SPECTRE_EVAL_CONCURRENCY`, `SPECTRE_EVAL_DELAY` | number, ms | 6, 0 | In-flight requests per model, and the gap between them. |
| `SPECTRE_EVAL_ABORT_AFTER` | number | 3 | Identical failure reasons that halt a model. |
| `SPECTRE_EVAL_BASELINE` | path | none | Snapshot to read, diff, then rewrite. |
| `SPECTRE_EVAL_MODELS`, `SPECTRE_EVAL_VARIANT`, `SPECTRE_EVAL_SKIP` | strings | none | Override, pin, or drop a model. |
| `SPECTRE_EVAL_LOG`, `SPECTRE_EVAL_STATUS` | paths | `eval/last-run.log`, `eval/last-run.json` | Reporter destinations (`eval/reporter.ts:30-31`). |

- **Returns:** a table per arm plus a miss list. Writes the log and the status JSON. No exit-code gate on the score.
- **Errors:** `--slice` with `--blind` or `--held-out` throws (`eval/run.ts:110-111`). An unverified catalogue prints `REFUSING` lines and throws (`eval/run.ts:181-185`). An empty model set throws `every free model was excluded` (`eval/run.ts:147`).

### `bun run eval:routing`

- **Kind:** command (`package.json:30`)
- **Signature:** reads, copied from `eval/routing/run.ts:39-65`

```ts
const PROJECT = Bun.env.SPECTRE_ROUTING_PROJECT ?? PLUGIN
const ARM_MODEL = Bun.env.SPECTRE_ROUTING_MODEL ?? "opencode-go/minimax-m3.1-flash-free"
const CONCURRENCY = Math.max(1, Number(Bun.env.SPECTRE_ROUTING_CONCURRENCY ?? 3))
const DELAY = Number(Bun.env.SPECTRE_ROUTING_DELAY ?? 0)
const TIMEOUT_MS = Number(Bun.env.SPECTRE_ROUTING_TIMEOUT ?? 120_000)
const ABORT_AFTER = Number(Bun.env.SPECTRE_ROUTING_ABORT_AFTER ?? 3)
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `SPECTRE_ROUTING_PROJECT` | this checkout | Project whose config the tool's loader reads. |
| `SPECTRE_ROUTING_MODEL` | `opencode-go/minimax-m3.1-flash-free` | Chat arm model. |
| `SPECTRE_ROUTING_CONCURRENCY` | 3 | In-flight calls in the chat arm. |
| `SPECTRE_ROUTING_DELAY`, `SPECTRE_ROUTING_TIMEOUT` | 0, 120000 | Gap and per-call timeout in ms. |
| `SPECTRE_ROUTING_ABORT_AFTER` | 3 | Identical failures that halt the arm. |
| `--blind`, `--tuned`, `--rows=<n>` | off, off, 0 | Select a slice, or score the head of the corpus. Default is `tuned` plus `blind`. |
| `--no-model` | off | Skip the chat arm. The `jev` arm still runs. |

- **Returns:** one table with `hit/scored`, hit rate, regret, regret per row, abstentions, and fired negative rows (`eval/routing/run.ts:91-113`). Prints the priced profile list and the miss list. Writes no file.
- **Errors:** a config problem, an empty allowlist, a missing model, an unpriced judged row, or no `match` line sets `exitCode = 1` (`eval/routing/run.ts:122-135`, `:155-212`, `:367`).

### `bun run eval:delegation`

- **Kind:** command (`package.json:31`)
- **Signature:** the usage block, copied from `eval/delegation/run.ts:6-19`

```text
Usage: bun run eval:delegation -- (--live | --self-test) [options]

Modes (one required):
  --live                 Run live A/B delegation evaluation against OpenCode
  --self-test            Run deterministic synthetic harness self-test

Options:
  --trials=<n>           Trials per scenario (default: 3 in --live, 1 in --self-test)
  --baseline-ref=<ref>   Git ref for baseline arm (default: main)
  --model=<provider/id>  Orchestrator model ref
  --scenarios=<a,b,...>  Comma-separated scenario IDs to run
  --use-repo-config      Override scenario.spectreConfig with repo spectre.json
  --config=<path>        Override scenario.spectreConfig with explicit JSON file
  --keep                 Keep live server processes and trial workspaces
```

- **Returns:** the comparison table and `eval/delegation/.runs/<stamp>/report.json` plus one `observation.json` and `server.log` per trial (`eval/delegation/ab.ts:303-307`, `:368`).
- **Errors:** exactly one mode is required, else exit 1 (`eval/delegation/run.ts:32-35`). A failed release gate exits 1 (`eval/delegation/run.ts:258`).

```ts
export interface ReleaseGateCheck {
  readonly name: string
  readonly passed: boolean
  readonly actual: string
  readonly threshold: string
}
```

The gates are `correctness_non_regression`, `no_task_regressions`, and one rate gate at 0.8 per slice present. The slice gates are `bounded_delegation_recall`, `inline_negative_precision`, `structured_escalation_rate`, and `escalation_session_reuse_rate`. A cost gate joins them when the baseline cost is above zero (`eval/delegation/score.ts:427-475`).

### `bun run eval:ablation`

- **Kind:** command (`package.json:32`)
- **Signature:** the usage block, copied from `eval/ablation/run.ts:20-23`

```text
Usage:
  bun run eval:ablation -- --self-test [--trials=2]
  bun run eval:ablation -- --live [--trials=3] [--model=provider/id#variant] [--judge-model=provider/id] [--no-judge] [--allow-same-family] [--use-repo-config] [--config=path] [--keep]
```

| Setting | Default | Meaning |
| --- | --- | --- |
| `--trials=<n>` | 2 for self-test, 3 for live | Trials per arm. |
| `--model` | `priority[0]` in `spectre.json` | Actor model. |
| `--judge-model`, `--no-judge`, `--allow-same-family` | resolver default, judge on, family check on | Blind judge, and the override that permits a same-family judge. |
| `--use-repo-config`, `--config=<path>` | none | Scenario config override. |
| `--keep` | off | Keep servers and trial workspaces. |

- **Returns:** the markdown report, `report.md`, and `report.json` under `eval/ablation/.runs/<stamp>/` (`eval/ablation/report.ts:101-102`).
- **Errors:** a bad flag exits 2, both or neither mode exits 2, and a failed validity gate exits 1 (`eval/ablation/run.ts:70`, `:81`, `:111`).

```ts
export interface ValidityGates {
  readonly stagedAuditPassed: boolean
  readonly hostRegistrationVerified: boolean
  readonly blindingVerified: boolean
  readonly crossFamilyJudgeVerified: boolean
  readonly zeroSystemicFailures: boolean
  readonly allPassed: boolean
}
```

`allPassed` requires the staged audit, host registration, cross-family judge, and zero systemic failures (`eval/ablation/runner.ts:871-875`). The three arms are `present`, `stripped`, and `replicate`, scheduled in rotated blocks (`eval/ablation/score.ts:138-150`).

### Corpora

- **Kind:** source exports
- **Signature:** the row shape, copied from `eval/fixture.ts:1-3`

```ts
export type Provenance = "judged" | "desc" | "neg"
export type Row = { prompt: string; label: string; provenance: Provenance }
```

| Corpus | Slice | Rows | Judged | Export |
| --- | --- | --- | --- | --- |
| skill | `tuned` | 186 | 171 | `eval/fixture.ts:5` |
| skill | `heldOut` | 35 | 32 | `eval/fixture.ts:908` |
| skill | `blind` | 32 | 27 | `eval/fixture.ts:1049` |
| skill | `rows` (`tuned` + `heldOut`) | 221 | 203 | `eval/fixture.ts:1255` |
| routing | `blind` | 50 | 42 | `eval/routing/fixture.ts:33` |
| routing | `tuned` | 0 | 0 | `eval/routing/fixture.ts:30` |
| delegation | 3 slices | 8 scenarios | n/a | `eval/delegation/scenario.ts:3` |
| ablation | one scenario | 3 arms | n/a | `eval/ablation/scenarios/tdd-bugfix.json` |

The skill `blind` slice is held to a four-word bar by `eval/tests/fixture.test.ts:25`. The routing `blind` slice is held to the same bar against the `match` lines by `eval/routing/tests/fixture.test.ts:23`.

## 6. Lifecycle

```mermaid Lifecycle
sequenceDiagram
  participant R as runner
  participant H as opencode serve
  participant P as Spectre plugin
  participant M as model
  participant D as disk
  R->>R: read flags, env, corpus
  R->>H: startHost(copy of plugin, scratch dir)
  H->>P: load plugin
  P->>H: ctx.skill.transform(add), Effect.logInfo
  H-->>R: "Registered skills" line, client
  R->>R: verify(registered, ours)
  loop each row
    R->>H: session.prompt(ASK + row)
    H->>M: prompt
    M-->>H: skill call or prose
    R->>H: experimental.session.wait
    R->>H: transcript
    H-->>R: messages, usage
    R->>R: observe, then score at the end
  end
  R->>D: last-run.log, last-run.json
  R->>H: stop()
  R->>D: remove scratch dir
```

A run owns one child server and one scratch directory. The `finally` block stops the server, closes the reporter, and removes the scratch directory (`eval/run.ts:300-303`). The reporter writes each line synchronously, so a killed run keeps its tail. The durable state is the log, the status JSON, and the baseline file. A baseline run rewrites that file, so keep a copy before a comparison you need to repeat. The ablation runner installs `SIGINT` and `SIGTERM` handlers that stop every active server (`eval/ablation/runner.ts:765-769`). No other runner retries a row. A retry lives in the routing chat arm only, at three attempts (`eval/routing/run.ts:303-320`).

## 7. Failure modes

| Failure | Surfaces as | Recovery | Probe |
| --- | --- | --- | --- |
| Catalogue not verified | `REFUSING` lines, then a throw and exit 1 | remove the global plugin line, rerun | `eval/run.ts:181-185` |
| Systemic upstream failure | the arm is skipped after 3 identical reasons | rerun when the quota resets | `eval/run.ts:239-247` |
| `ripwire` absent from PATH | a message, and the lexical arms are skipped | install `ripwire` | `eval/run.ts:196-197` |
| `ripwire` output format changes | every lexical arm reads 0 percent, with no refusal | inspect the output and fix the parser | `eval/score.ts:137-138` |
| Routing config absent or empty | `REFUSING`, exit 1 | write `models` into `spectre.json` | `eval/routing/run.ts:122-135` |
| Judged row with no price | `REFUSING`, exit 1 | add the profile or fix the alias | `eval/routing/run.ts:203-211` |
| Delegation gate fails | `Release Gates: FAIL`, exit 1 | read `report.json` and the trial observations | `eval/delegation/run.ts:258` |
| Ablation validity fails | `Validity Gates: FAIL`, exit 1 | read `report.md` and the arm table | `eval/ablation/run.ts:111` |
| Host below the pin | `LiveVersionError`, no score | install the pinned CLI or use the container | `eval/resume/live.ts:556` |

## 8. Evidence

```sh
bun run eval:delegation -- --self-test
# Release Gates: PASS
# - [PASS] correctness_non_regression: 100.0% vs 100.0% (threshold: >= baseline)
# - [PASS] bounded_delegation_recall: 100.0% (threshold: >= 80.0%)
# - [PASS] regret_adjusted_cost_non_regression: 0.0362 vs 0.0525 (threshold: <= baseline)

bun run eval:ablation -- --self-test
# ## Validity Gates: PASS
# - [PASS] staged_audit_passed
# - [PASS] host_registration_verified
# - [PASS] blinding_verified
# - [PASS] cross_family_judge_verified
# - [PASS] zero_systemic_failures
```

```sh
bun -e 'import {tuned,heldOut,blind,rows} from "./eval/fixture.ts"
import {tuned as rt, blind as rb} from "./eval/routing/fixture.ts"
const j = (a) => a.filter((r) => r.provenance !== "neg").length
console.log("skill", tuned.length, j(tuned), heldOut.length, j(heldOut), blind.length, j(blind), rows.length, j(rows))
console.log("routing", rt.length, rb.length)'
# skill 186 171 35 32 32 27 221 203
# routing 0 50
```

```sh
find eval -name '*.test.ts' | wc -l
# 37
```

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/plugin/src/effect/skill.ts | grep -n 'readonly transform'
# 15:  readonly transform: Transform<SkillEditor>
```

```sh
bun run docs.check -- docs/features/eval-harness.md && opencode --version
# docs check: 1 page(s) pass frontmatter, structure, mermaid, and references
# opencode v2.4.6

bun -e 'import { render } from "pele"; console.log(String(render(`flowchart LR\n  R[runner] --> S[score]`)).length > 0)'
# true
```

The host citations use `v2.4.5`, the pin in `package.json`. The installed CLI answers `v2.4.6`, one patch above the pin, and `startLive` accepts it because `engines.opencode` names `>=2.4.5`. The live delegation and ablation paths were not run, because they spend model calls, so those claims read source at HEAD. `docs.check` renders both Mermaid fences through `pele`, so its pass line is also the diagram probe.

## 9. Gaps and friction

Checks 1 to 6 from the gap lens pass or do not apply. The harness adds no registry, no hook, no timer, and no permission rule. It owns no durable state outside the run directory. Check 7 finds four claims that disagree with source.

| Gap | Evidence | Issue |
| --- | --- | --- |
| The routing `tuned` slice holds zero rows, so `--tuned` and the default corpus score no in-sample row, while `eval/README.md:77` advertises it as the in-sample slice. | `eval/routing/fixture.ts:30`, and the fixture probe reports `routing 0 50`. | #200 |
| `--no-model` still runs the `jev` arm, so the documented "lexical arm only" spends one judge call per row whenever the config names a judge. | `eval/routing/run.ts:248-259`, `eval/README.md:79`, and `spectre.json` sets `"kind": "jev"`. | #201 |
| `blindingVerified` is a constant `true`, printed as a validity gate and left out of `allPassed`, so the gate cannot fail and reports no measurement. | `eval/ablation/runner.ts:868` and `eval/ablation/runner.ts:871-875`, `eval/ablation/report.ts:78`, `eval/ablation/selftest.ts:487`. | #202 |
| The skill run defaults to one pinned model with its variants, not "every free model" as `eval/README.md:15` says. | `eval/models.ts:20` and `eval/models.ts:47`. | #201 |

## 10. References

- **Entry points:** `package.json:27`, `eval/run.ts:131`, `eval/routing/run.ts:148`, `eval/delegation/run.ts:234`, `eval/ablation/run.ts:63`
- **Internals:** `eval/fixture.ts:5`, `eval/fixture.ts:908`, `eval/fixture.ts:1049`, `eval/fixture.ts:1255`, `eval/score.ts:56`, `eval/observe.ts:38`, `eval/reporter.ts:30`, `eval/subject.ts:11`, `eval/container/plugin.ts:40`, `eval/catalogue.ts:54`, `eval/routing/fixture.ts:30`, `eval/routing/score.ts:81`, `eval/delegation/score.ts:427`, `eval/ablation/runner.ts:865`, `eval/ablation/report.ts:101`
- **Tests:** `eval/tests/score.test.ts`, `eval/tests/guard.test.ts`, `eval/tests/fixture.test.ts`, `eval/routing/tests/fixture.test.ts`, `eval/delegation/tests/score.test.ts`, `eval/ablation/tests/self-test.test.ts`
- **Upstream:** `@opencode/plugin` `v2.4.5` `packages/plugin/src/effect/plugin.ts` line 59 and `packages/plugin/src/effect/skill.ts` line 14, `@opencode/protocol` `v2.4.5` `packages/protocol/src/groups/session.ts` line 382 and line 530, `packages/protocol/src/groups/generate.ts` line 39, `packages/protocol/src/groups/skill.ts` line 10, `@opencode/cli` `v2.4.5` `packages/cli/src/commands/commands.ts` line 633, `opencode-cli` `packages/cli-rs/crates/cli/src/args.rs` line 616, `@opencode/core` `v2.4.5` `packages/core/src/config/normalize.ts` line 206
- **Related:** [ARCHITECTURE.md](../ARCHITECTURE.md), [eval README](../../eval/README.md), [TEMPLATE.md](../TEMPLATE.md)
