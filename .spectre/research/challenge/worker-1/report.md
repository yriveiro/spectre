# Worker 1 report: routing, mode, tool-system

Status: **ISSUES**. The three deliverables are complete and the verification
command passes. The audit found three defects in the routing path and one stale
path in the brief's read list; they are listed under Findings.

Repository: `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive`
at commit `0c5fce43340a91ecd73851c937fe882a2c90e86d`. OpenCode source was read at
`v2.4.5` with `git show` in
`/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev`.
No repository file was edited. `git status --porcelain` shows only the
pre-existing untracked `.spectre/research/` and `.playwright-mcp/` directories.

## Verdict table

| capability | verdict | loaded model tokens | source tokens | features | decisive measurement |
| --- | --- | ---: | ---: | ---: | --- |
| routing | redesign | 6,083 | 46,732 | 4 | JEV judge 39/42 (92.9%) on 50 blind rows; lexical fallback 18/42 (42.9%) with 7/8 negatives fired; branch config fails decode and one stale alias aborts the whole table |
| mode | keep | 4,543 | 0 | 2 | communication 6/6 and spectre-mode 1/1 lexical skill routing; 23 always-on trigger tokens |
| tool-system | keep | 30,756 | 0 | 16 | 16 tools, 15 Code Mode, 0 pinned, 200 always-on namespace tokens; 39 catalog/reachability tests pass |

## Environment

```text
$ git rev-parse HEAD
0c5fce43340a91ecd73851c937fe882a2c90e86d
$ bun --version
1.4.5
$ opencode --version
opencode v2.4.5
$ bun -e 'console.log((await Bun.file("package.json").json()).engines.opencode)'
>=2.4.5
```

## Measurements

### Routing

**R1. Cost.** The four features sum to 6,083 loaded model tokens.

```text
$ bun -e 'const e=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json(); console.log("routing model tokens", e.skills.find(s=>s.id==="model-router").modelTokens + e.tools.find(t=>t.id==="routing").modelTokens + e.agents.find(a=>a.id==="spectre").modelTokens + e.tui.find(t=>t.id==="routing").modelTokens)'
routing model tokens 6083
```

The `tui/routing` folder is 5,889 lines and 186,925 bytes; the catalog prices it
at 46,732 source tokens, the largest single source surface in the capability.

**R2. Unit contracts.** All routing-specific tests pass.

```text
$ bun test test/routing test/skills/model-router.test.ts test/skills/routing.test.ts test/tools/catalog-routing.test.ts test/tui/routing-blade.test.ts test/tui/routing-history.test.ts
386 pass
0 fail
1018 expect() calls
Ran 386 tests across 17 files. [2.05s]
```

**R3. The shipped branch config does not decode.** The `Judge` schema has no
`endpoint` or `key`, and the loader decodes with `onExcessProperty: "error"`.

```text
$ bun -e 'import { decode } from "./tools/definitions/routing/load.ts"; const p=process.cwd()+"/spectre.json"; console.log(JSON.stringify(decode(p, await Bun.file(p).text()).problem))'
"/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/spectre.json: judge.endpoint: Expected no excess property"
```

The same file also sets `judge.key`. The tool returns `status: "problems"` for
this decode failure, and `guard.ts:169-175` returns early whenever
`configured.problems.length > 0`, so the allowlist stops enforcing.

**R4. One stale alias aborts the whole table.** Probe script (temp directory,
outside the repository):

```ts
import { Effect } from "effect";
import { routing } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/routing/index.ts";
const root = "/private/var/folders/ny/lzqssbhj17q6qkhfft0gsw9w0000gn/T/spectre-routing-probe/probe-project";
await Bun.$`mkdir -p ${root}`.quiet();
await Bun.write(`${root}/spectre.json`, JSON.stringify({
  models: { here: "acme/here", gone: "acme/gone" },
  priority: ["here", "gone"],
  profiles: {
    one: { effort: "low", match: "use for one" },
    two: { effort: "low", model: "gone", match: "use for two" },
  },
}, null, 2));
Bun.env.OPENCODE_CONFIG_DIR = "/private/var/folders/ny/lzqssbhj17q6qkhfft0gsw9w0000gn/T/spectre-routing-probe/empty-global";
await Bun.$`mkdir -p ${Bun.env.OPENCODE_CONFIG_DIR}`.quiet();
const ctx = {
  location: { directory: root },
  session: {
    get: () => Effect.succeed({ location: { directory: root } }),
    instructions: { entry: { put: () => Effect.void, remove: () => Effect.void } },
  },
  model: { list: () => Effect.succeed({ location: {}, data: [
    { providerID: "acme", id: "here", variants: [{ id: "low" }, { id: "high" }] },
  ] }) },
} as never;
const tool = routing(ctx as never);
const result = await Effect.runPromise(
  (tool.execute as unknown as (input: unknown, c: { sessionID: string }) => Effect.Effect<{ output: unknown }>)({}, { sessionID: "ses_probe" }),
);
console.log(JSON.stringify(result.output, null, 2));
```

```text
$ bun /private/var/folders/ny/lzqssbhj17q6qkhfft0gsw9w0000gn/T/spectre-routing-probe/probe.ts
{
  "status": "problems",
  "problems": "models.gone: acme/gone is not a model this session can see. Allowed: here (acme/here)"
}
```

The `one` profile had a resolvable model and is not returned. At the call site
this also means no profile table and no guard enforcement.

**R5. The branch config's models are not all live.** `opencode models` lists 42
models on this machine; `opencode-go/beam-free` is not one of them.

```text
$ opencode models | grep -c '^opencode-go/beam-free$'
0
$ opencode models | grep -c '^opencode-go/beam-contributor$'
1
```

**R6. The eval cannot run the branch config as checked in.** This command used a
temp copy of `spectre.json` (same models) because the eval's `load` refuses the
same decode error.

```text
$ SPECTRE_ROUTING_PROJECT=/private/var/folders/ny/lzqssbhj17q6qkhfft0gsw9w0000gn/T/spectre-routing-probe/ SPECTRE_ROUTING_PORT=4490 bun run eval/routing/run.ts --no-model
  50 rows (all), 7 profiles, allowlist 4 models
  starting opencode   1/1    0m00s   4.7/s  eta   0m00s  listening
  REFUSING  models.beam: opencode-go/beam-free — opencode-go/beam-free is not a model this session can see
```

**R7. The config the tool actually reads in this worktree has no match lines.**
`resolveProjectFile` (`locate.ts:102-116`) returns the main worktree's
`spectre.json` when the linked worktree's own file is clean. Main's file has
seven profiles and zero `match` lines.

```text
$ bun -e 'const b=await Bun.file("spectre.json").json(); const m=await Bun.file("/Users/yriveiro/Development/github/spectre-worktrees/main/spectre.json").json(); const n=o=>Object.values(o.profiles||{}).filter(p=>p&&p.match!==undefined).length; console.log("branch", Object.keys(b.profiles).length, n(b)); console.log("main", Object.keys(m.profiles).length, n(m))'
branch 7 7
main 7 0
$ SPECTRE_ROUTING_PROJECT=/Users/yriveiro/Development/github/spectre-worktrees/main/ SPECTRE_ROUTING_PORT=4493 bun run eval/routing/run.ts --no-model
  REFUSING  no profile carries a match line, so there is no surface to rank
```

**R8. The two judge arms on the branch profile surface.** Temp config: the
branch `match` lines and profiles, `beam-free` replaced by `beam-contributor`,
`judge` reduced to the fields the schema accepts (`kind`, `model`, `timeout`).

```text
$ SPECTRE_ROUTING_PROJECT=/private/var/folders/ny/lzqssbhj17q6qkhfft0gsw9w0000gn/T/spectre-routing-probe/ SPECTRE_ROUTING_PORT=4495 bun run eval/routing/run.ts --no-model

arm              hit    rate    regret  regret/row  abstain  fired
---------  ---------  ------  --------  ----------  -------  -----
lex:match      18/42   42.9%     4.282       0.102        0      7
jev            39/42   92.9%     0.000       0.000        1      0
```

`42` is the 50-row blind corpus minus the 8 negative rows. `fired` counts
negative rows the arm answered. JEV fired on none; the lexical arm fired on 7 of
8. `regret` is price-weighted and reads 0.000 for JEV because the three misses
were `worker` to `refactor` at the same substituted price; it is not a cost win.

The JEV arm is the shipped primary path and is strong. The lexical fallback is
the measured failure. The design decision that follows is to delete the lexical
arm, not the judge.

### Mode

**M1. Cost.**

```text
$ bun -e 'const e=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json(); console.log("mode model tokens", e.skills.find(s=>s.id==="spectre-mode").modelTokens + e.skills.find(s=>s.id==="communication").modelTokens)'
mode model tokens 4543
```

**M2. Skill routing.**

```text
$ grep -n "communication\|model-router\|spectre-mode" .spectre/research/evaluation/skill-routing.txt
20:    communication                6     6     6     0     0
31:    model-router                 3     3     3     0     0
106:    spectre-mode                 1     1     1     0     1
```

Columns are name / permitted rows / won / positive fires / false fires /
negative fires. `spectre-mode` wins its one row and fires on one negative.

**M3. Always-on cost.**

```text
$ bun -e 'const e=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json(); const s=e.skills.find(s=>s.id==="spectre-mode"), c=e.skills.find(s=>s.id==="communication"); console.log(s.triggerTokens, c.triggerTokens)'
0 23
```

### Tool-system

**T1. Registry and cost.**

```text
$ bun -e 'const c=await Bun.file(".spectre/research/spectre-catalog/tool-cost.json").json(); console.log("tools", c.tools.length, "sum", c.tools.reduce((n,t)=>n+t.totalTokens,0), "namespace", c.namespaceDescriptionTokens); console.log("codemode", c.tools.filter(t=>t.codemode).length, "direct", c.tools.filter(t=>!t.codemode).map(t=>t.name))'
tools 16 sum 30756 namespace 200
codemode 15 direct [search]
```

**T2. No pin, six idempotent tools.**

```text
$ bun -e 'const c=await Bun.file(".spectre/research/spectre-catalog/tool-cost.json").json(); console.log(c.tools.filter(t=>typeof t.codemode==="object").map(t=>t.name).join(",")); console.log("pinned", c.tools.filter(t=>t.codemode && typeof t.codemode==="object" && t.codemode.pinned).length)'
comments,history,prose,skills,solidjs,stack
pinned 0
```

**T3. Reachability and catalog tests.**

```text
$ bun test test/tools/reachable.test.ts test/tools/catalog-routing.test.ts
39 pass
0 fail
131 expect() calls
Ran 39 tests across 2 files. [275.00ms]
```

**T4. Whole suite, from the evidence pack (cited, not re-run here).**

```text
bun test -> 1,955 pass, 0 fail, 14,074 expect() calls, 152 files, 90.89 s
```

## Gaps

- No JEV measurement from the checked-in file. R8 used a temp copy because R3
  and R5 block the real one. Exact command after removing `judge.endpoint` and
  `judge.key` and replacing `opencode-go/beam-free` with an available model:
  `SPECTRE_ROUTING_PROJECT=$PWD/ SPECTRE_ROUTING_PORT=4495 bun run eval/routing/run.ts --no-model`.
- No live session at 2.4.5 in this worktree. The tool, guard, hooks, skills and
  tools are unit-tested, not observed registering in a host. The brain note says
  live `tools.spectre.*` calls can execute the cached install rather than this
  worktree, so a live run here would need the plugin config removal described in
  `VERSIONING.md`.
- `experimental.model.resolve` was read at v2.4.5, not exercised. Its
  same-provider limit is from `packages/core/src/session/runner/model.ts:124-135`.
- No measurement of the routing TUI's 46,732 source tokens by screen or use.
- Mode has one positive blind row for `spectre-mode` and one fire on a negative
  row; the body's quality on live tasks is unmeasured.
- Tool-system has no live Code Mode session and no measurement of the host's
  unused `codemode.input/output/description` override.
- The brief's read list names
  `.spectre/research/opencode-changelog/worker-5/api-diff.json`; that file does
  not exist there. It is at
  `/Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/changelog/worker-5/api-diff.json`.

## Findings

1. **`spectre.json` on this branch does not decode.** `judge.endpoint` and
   `judge.key` are excess properties under `Config`'s strict decode
   (`tools/definitions/routing/types.ts:47-70` for `Judge`, `:75-99` for
   `Config`, and `tools/definitions/routing/load.ts:36` for the strict decode).
   A fresh clone with no sibling
   main worktree reads this file; the routing tool then returns `problems` and
   the guard stops enforcing. Fix the file or the schema. A `$schema` field is
   already reserved in `Config`.
2. **One stale alias disables the whole table and the guard.** `modelsValid`
   requires `kept.missing.length === 0` (`index.ts:734-740`), and the guard
   returns early on any `problems` (`guard.ts:169-175`). `beam-free` is absent
   from the live catalogue on this machine. This is the failure that turns a
   renamed provider model into unguarded subagent spawning.
3. **The lexical fallback judge is weak.** 18/42 (42.9%) and 7 of 8 negatives
   fired, against JEV's 39/42 (92.9%) and 0 negatives fired. Delete the lexical
   arm or demote it to a ranking hint; do not keep it as a selectable judge with
   the same contract as JEV.
4. **The active config has no routing surface.** Main's `spectre.json` has seven
   profiles and zero `match` lines, so the JEV question has no criteria and the
   lexical ranker has no documents. In this worktree the routing decision falls
   back to the model reading profile names.

## Verification

```text
$ cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-1 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
capabilities 3
verdicts {
  redesign: 1,
  keep: 2,
}
noMeasurement 0
noOverlap []
```
