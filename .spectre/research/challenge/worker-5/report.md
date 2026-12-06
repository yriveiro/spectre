# Worker 5 report: presentation

Scope: `canvas-artifacts`, `dashboard`, `visual`. No repository file was edited. The channel decision for the metrics dashboard is **TUI for live metrics, artifact only for the session graph, RPC rejected**.

## Verdict table

| Capability | Verdict | Chosen channel | Features | Loaded model tokens | Source tokens | Evidence |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `canvas-artifacts` | keep | artifact for the page, TUI for the gallery | 5 | 12,616 | 26,127 | 198 tests pass; host TUI has no artifact UI; host provider covers storage but not composition |
| `dashboard` | keep | TUI | 4 | 142 | 15,696 | 37 tests pass; host `/stats` has no per-session or per-tool-token field; no RPC consumer |
| `visual` | merge into `canvas-artifacts` | n/a (skill bodies) | 3 | 4,700 | 0 | the 3 features are a strict subset; 4,700 + 7,916 = 12,616 |

Channel decision in one line: the host `/stats` page and sidebar cover aggregate stats for a time range (optionally one project) and one context/cost line; the TUI panels cover live per-session, per-tool, per-profile, and savings attribution at 0 model tokens. An artifact dashboard is a static snapshot behind a flag that is off in release builds. RPC is a contract with no renderer and no consumer in this repository.

| Channel | Model cost to view | Availability | Liveness | Consumer | Decision |
| --- | --- | --- | --- | --- | --- |
| TUI panel | 0 tokens (source-only feature) | always, no flag | live on every transcript change | the session user | chosen for live metrics |
| Artifact | canvas tool 7,916 tokens when loaded + a model turn | `experimental.artifacts`; off in release builds by default | static snapshot, updated only by another publish | a browser | chosen only for the session graph (`session-dag`) |
| RPC | 0 render cost, but needs a client | plugin RPC API | streaming possible | no consumer: no GUI export and no RPC registration | rejected |

## Measurements

### canvas-artifacts

1. Test suite: canvas composition/publishing/reading plus the artifact TUI.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/canvas test/tui/artifacts.test.ts
```

```text
 198 pass
 0 fail
 737 expect() calls
Ran 198 tests across 17 files. [750.00ms]
```

Two `WARN ... Nocturna telemetry collection failed` lines appear during `test/canvas/tool.test.ts`; they are the fixture's injected failures, not test failures.

2. Cost split from the enriched catalog.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const c=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json(); for (const s of c.skills) if (["canvas","diagram","pr-canvas"].includes(s.id)) console.log(s.id,s.modelTokens); const t=c.tools.find(x=>x.id==="canvas"); console.log("canvas tool",t.modelTokens,"input",t.inputSchemaTokens,"output",t.outputSchemaTokens); const a=c.tui.find(x=>x.id==="artifacts"); console.log("artifacts tui",a.sourceTokens); const skills=c.skills.filter(s=>["canvas","diagram","pr-canvas"].includes(s.id)).reduce((n,s)=>n+s.modelTokens,0); console.log("skills total",skills); console.log("capability total",skills+t.modelTokens);'
```

```text
canvas 1559
diagram 1675
pr-canvas 1466
canvas tool 7916 input 6272 output 1511
artifacts tui 26127
skills total 4700
capability total 12616
```

3. The host TUI has no artifact surface at v2.4.5.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev grep -c -i artifact v2.4.5 -- packages/tui/src | wc -l
```

```text
0
```

4. Artifact availability by build.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/schema/src/config/flag.ts | sed -n '5,9p'
```

```text
/**
 * Flags default to on in local and dev builds and off in releases, except for `optInOnly` flags, which must be
 * named explicitly in `experimental.<key>` or `OPENCODE_FLAGS`. Read a flag with Core's `Flag.enabled("<key>")`.
 */
```

`artifacts` is not in `optInOnly` (only `todo` is), so release builds need `experimental.artifacts: true` or `OPENCODE_FLAGS=artifacts`.

### dashboard

1. Test suite: tools, savings, and subagents accounting and blades.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/tui/tools-usage.test.ts test/tui/tools-blade.test.ts test/tui/tools-sidebar.test.ts test/tui/savings-usage.test.ts test/tui/savings-blade.test.ts test/tui/savings-sidebar.test.ts test/tui/subagents-blade.test.ts
```

```text
 37 pass
 0 fail
 218 expect() calls
Ran 37 tests across 7 files. [602.00ms]
```

2. The host stats API has no session scope.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/client/src/effect/api/api.ts | sed -n '490,497p'
```

```text
export type ExperimentalSessionStatsInput = {
  readonly from?: number | undefined
  readonly to?: number | undefined
  readonly project?: Project.ID | undefined
  readonly timezone?: string | undefined
  readonly tools?: "none" | "summary" | "detail" | undefined
}
```

No `sessionID`. The TUI `/stats` page calls it with `from` = January 1 and `tools: "none"` (`packages/tui/src/feature-plugins/system/stats.tsx:143-146`).

3. The host stats per-tool record has no tokens.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/schema/src/session-stats.ts | sed -n '24,31p'
```

```text
export const ToolUsage = Schema.Struct({
  name: Schema.String,
  calls: NonNegativeInt,
  succeeded: NonNegativeInt,
  failed: NonNegativeInt,
  unfinished: NonNegativeInt,
  durationP50: Schema.Finite.pipe(optional),
}).annotate({ identifier: "SessionStats.ToolUsage" })
```

4. The host already provides family cost.

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/client/src/solid/data.ts | sed -n '1806,1817p'
```

```text
      cost(sessionID: string) {
        const session = store.session.info[sessionID]
        if (!session) return 0
        if (session.parentID) return session.cost
        return (store.session.family[sessionID] ?? [sessionID]).reduce(
          (total, id) => total + (store.session.info[id]?.cost ?? 0),
          0,
        )
      },
```

The built-in sidebar context panel uses it: `packages/tui/src/feature-plugins/sidebar/context.tsx:14`.

5. No RPC registration exists, so an RPC metrics channel would have no consumer.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && grep -rn "ctx.rpc.register" tools tui commands agents index.ts | wc -l
```

```text
1
```

The one match is the documentation sentence at `agents/definitions/nocturna.ts:28`; there is no call site. `package.json` exports only `.` and `./tui`, so there is no GUI half either. The two real `ctx.rpc` calls (goal, worktrees) read the host's Goal definition; neither registers.

6. Cost split.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const caps=await Bun.file(".spectre/research/evaluation/capabilities.json").json(); const d=caps.capabilities.find(x=>x.id==="dashboard"); console.log(d.featureCount,d.modelTokens,d.sourceTokens); const c=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json(); const t=Object.fromEntries(c.tui.map(x=>[x.id,x.sourceTokens])); console.log(t.tools,t.subagents,t.savings,t.tools+t.subagents+t.savings);'
```

```text
4 142 15696
2439 7595 5662 15696
```

The 142 model tokens are the `session-dag` prompt; the three TUI panels are 0 model tokens.

7. The `session-dag` command's own prompt is untested.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && grep -rln "session-dag" test
```

```text
test/canvas/session.test.ts
test/commands/pr.test.ts
```

`test/commands/pr.test.ts:151` only asserts the command is registered; `test/canvas/session.test.ts` tests the canvas renderer, not the command prompt.

### visual

1. The three features are a strict subset of canvas-artifacts, and the arithmetic double-counts.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const c=await Bun.file(".spectre/research/evaluation/capabilities.json").json(); const by=Object.fromEntries(c.capabilities.map(x=>[x.id,x])); const v=by.visual, a=by["canvas-artifacts"]; console.log([...v.features].every(x=>a.features.includes(x)), v.modelTokens, a.modelTokens, a.modelTokens-v.modelTokens);'
```

```text
true 4700 12616 7916
```

`4,700` (skill bodies) + `7,916` (canvas tool) = `12,616`.

2. Skill suite and coverage.

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/skills && grep -rln "canvas\|diagram\|pr-canvas" test/skills | wc -l
```

```text
 113 pass
 0 fail
 611 expect() calls
Ran 113 tests across 14 files. [803.00ms]
0
```

No file in `test/skills` names `canvas`, `diagram`, or `pr-canvas`; the suite is green but does not cover these bodies.

## Gaps

- **No live run at 2.4.5.** `evidence.md` records no live end-to-end plugin run in this worktree. The command that would close part of it is the local-checkout runbook in `VERSIONING.md` (steps 1-5), then a real session: open each dashboard panel, run `/session-dag` with `OPENCODE_FLAGS=artifacts`, and confirm the returned `art_...` id and URL. `unmeasured`.
- **No per-tool-token ground truth.** The Tools panel pro-rates one assistant message's tokens across its tool parts (`tui/tools/usage.ts`). Accuracy against provider-reported per-tool usage is `unmeasured`; the host stats API has no per-tool token field to compare against.
- **No cost cross-check.** The subagents panel sums `message.cost`; the host exposes `data.session.cost`. No test compares them, so a footer that disagrees with the host context line would be `unmeasured`.
- **Sidebar crowding is unmeasured.** Each `compactSidebar` renders a header, up to `COMPACT_ROWS = 5` rows, a spacer, and an action line; three open panels can occupy up to 24 sidebar rows before the host's own Context, todo, and MCP panels. No use measurement exists.
- **No visual skill eval.** `evidence.md` records no routing-eval rows for `canvas`, `diagram`, or `pr-canvas`. Add three prompts to the 178-row corpus and run `bun run .spectre/research/evaluation/measure-skill-routing.ts`; `unmeasured`.
- **No canvas schema split measurement.** The canvas tool costs 6,272 input-schema tokens when loaded; whether a split or a smaller schema would save tokens is `unmeasured`.
- **No use instrumentation for the artifact gallery.** Whether users open the TUI dialog or the browser URL is `unmeasured`.

## Verification

```sh
cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-5 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
```

```text
capabilities 3
verdicts {
  keep: 2,
  merge: 1,
}
noMeasurement 0
noOverlap []
```
