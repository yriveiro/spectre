# Report: challenge worker 2

Scope: `skills-system`, `agent-system`, `search`. Read-only against the
repository. Three files written here: `decisions.json`, `architecture.md`,
`report.md`, plus the measurement script `measure-skills-tool.ts` that this
report cites.

Baseline for every source read: OpenCode tag `v2.4.5` in
`/Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev`.
Repository under audit: `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive`.

## Verdict table

| Capability | Verdict | Model tokens | Features | Deciding measurement |
| --- | --- | ---: | ---: | --- |
| skills-system | keep | 2,110 | 2 | 2,780 tokens for catalog + tool vs 13,882 for the host index; ranker hit@1 88.1% (81.3% held-out) |
| agent-system | keep | 1,193 | 3 | 7 permission tests pass; 1,193 tokens; subagent isolation confirmed in host source |
| search | keep | 8,478 | 4 | 348 unit tests pass; live ripwire 0.7.0 answer at coverage 71%; host has no code index |

All three are `keep`. No capability was deleted, merged or rebuilt, because each
one either beats the host path on a measured number (skills-system), sits on a
single host seam with its invariants pinned (agent-system), or answers a question
the host cannot (search). The unproven parts are named as gaps, not scored as
passes.

## Measurement detail

### Token cost comes from the catalog, not from the eye

`capabilities.json` values were checked against the per-feature sums in
`catalog.enriched.json`:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const c=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json(); const idx=new Map(); for (const [kind,key] of [["skill","skills"],["tool","tools"],["agent","agents"],["command","commands"]]) for (const x of c[key]) idx.set(kind+":"+x.id,x); const caps={"skills-system":["skill:playbook","tool:skills"],"agent-system":["agent:spectre","agent:sicko","agent:operator"],"search":["skill:ripwire","skill:look-first","tool:search","tool:ripwire"]}; for (const [cap,feats] of Object.entries(caps)) { let t=0; const rows=[]; for (const f of feats){const x=idx.get(f); rows.push(`${f}=${x.modelTokens}`); t+=x.modelTokens;} console.log(cap, t, "|", rows.join(" ")); }'
```

```text
skills-system 2110 | skill:playbook=602 tool:skills=1508
agent-system 1193 | agent:spectre=173 agent:sicko=583 agent:operator=437
search 8478 | skill:ripwire=6701 skill:look-first=262 tool:search=852 tool:ripwire=663
```

`sourceTokens` is 0 for all three, which matches the token model: only TUI source
is priced, and none of these capabilities has TUI source.

### skills-system: the host index is the expensive path

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const {definitions}=await import("./skills/definitions/index.ts"); const {renderCatalog,catalogTokens,CATALOG_TOKEN_CAP}=await import("./skills/catalog.ts"); const descBytes=definitions.reduce((n,d)=>n+Buffer.byteLength(d.description),0); console.log(JSON.stringify({skills:definitions.length,descriptionBytes:descBytes,descriptionTokens:Math.ceil(descBytes/4),catalogText:renderCatalog(definitions).length,catalogTokens:catalogTokens(renderCatalog(definitions)),cap:CATALOG_TOKEN_CAP},null,2))'
```

```json
{
  "skills": 85,
  "descriptionBytes": 55525,
  "descriptionTokens": 13882,
  "catalogText": 5087,
  "catalogTokens": 1272,
  "cap": 1500
}
```

13,882 (host index over 85 descriptions) against 1,272 (pushed catalog) + 1,508
(the Code Mode tool, paid only when loaded). The host index costs 11,102 more
always-on tokens and offers no tier, rank, inspect or body price.

`SkillInstructions.load` at v2.4.5 excludes any skill with `autoinvoke === false`
(`packages/core/src/skill/instructions.ts`), and registration sets that on 84 of
85 definitions; `test/skills/ripwire-autoinvoke.test.ts` (3 pass) pins that only
`ripwire` stays autoinvoked.

### skills-system: ranker quality

The tool's own `rankSkills` was run against the same corpus the routing eval
uses. Script: `measure-skills-tool.ts` (imports the repo read-only).

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun run /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-2/measure-skills-tool.ts
```

```json
{
  "skills": 85,
  "positiveRows": 160,
  "negativeRows": 18,
  "hit1": "141/160 = 88.1%",
  "hit2": "158/160 = 98.8%",
  "mrr": "0.934",
  "negativesAboveMedianTopScore": "1/18 = 5.6%",
  "medianPositiveTopScore": "12.460",
  "skillsWithNoPositiveRow": 43,
  "splits": [
    { "arm": "tuned prompts", "positives": 128, "hit1": "115/128 = 89.8%", "hit2": "127/128 = 99.2%", "mrr": "0.945" },
    { "arm": "held-out prompts", "positives": 32, "hit1": "26/32 = 81.3%", "hit2": "31/32 = 96.9%", "mrr": "0.891" }
  ]
}
```

Two numbers matter: 88.1% overall (the fixture was written against many of these
prompts) and 81.3% on the 32 held-out rows (a cleaner estimate with a wide
interval). The routing eval's BM25-description arm reaches 96.9% hit@1 on the
same corpus, cited from `skill-routing.txt`; the tool's 88.1% is its own
implementation, not that arm.

### agent-system

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/agents/permissions.test.ts
```

```text
7 pass
0 fail
72 expect() calls
Ran 7 tests across 1 file. [116.00ms]
```

The subagent boundary is quoted from host source, not exercised:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/permission.ts | sed -n 229,232p
```

```text
    const configured = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, agentID?: Agent.ID) {
      const session = yield* sessions.get(sessionID)
      if (!session) return yield* new SessionErrors.NotFoundError({ sessionID })
      const agent = yield* agents.resolve(agentID ?? session.agent)
```

and `fromRules(agent?.permissions ?? missingAgentPermissions, session.permissions ?? [])`.
Only the session's own agent contributes, never the parent's, which is why
`agents/index.ts` pushes the data-root allow onto every definition.

`agent.system` replaces the base prompt rather than appending:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/session/model-request.ts | sed -n 111,122p
```

```text
      SystemPart.make(
        input.agent.system
          ? input.agent.system
          : SessionSystemPrompt.make(input.tools.definitions.map((tool) => tool.name)),
      ),
```

### search

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/search
```

```text
348 pass
0 fail
1088 expect() calls
Ran 348 tests across 18 files. [9.68s]
```

The instrument answers a live task query:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && ripwire --version && ripwire . --for="where is the skill catalog rendered into the agent prompt" --limit=3
```

```text
ripwire 0.7.0 (Release, AppleClang 21.0.0.21000101, emit=std::print, act=on, rows=lines, built_from=5a3df049e)
<files task="where is the skill catalog rendered into the agent prompt" route="subtoken+body" root="." coverage="71" shown="3" capped="1" total="573" has_more="1" ...>
<f p=".spectre/research/spectre-catalog/catalog.enriched.json" score="100" n="25" sym="note,tokenModel,skills"/>
<f p="features/ripwire-search.md" score="100" n="16" sym="The problem,Alternatives,One contract, four surfaces"/>
<f p=".spectre/research/spectre-catalog/catalog.json" score="100" n="22" sym="skills,commands,agents"/>
</files>
```

The host has no equivalent index:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev ls-tree -r --name-only v2.4.5 packages/core/src/tool/plugin | grep -Ei "grep|glob|search|read\.ts"
```

```text
packages/core/src/tool/plugin/glob.ts
packages/core/src/tool/plugin/grep.ts
packages/core/src/tool/plugin/read.ts
packages/core/src/tool/plugin/session-search.ts
packages/core/src/tool/plugin/websearch.ts
```

`session-search.ts` searches sessions. No index or embedding module exists under
`packages/core/src`, so the symbol-aware answer has no host path to absorb.

The reroute resolves because a namespaced tool's registry key is
`<namespace>_<name>`:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/tool/runtime.ts | sed -n 349,352p
```

```text
export const effectiveName = (tool: Pick<Tool.Info, "name" | "options">) =>
  tool.options?.namespace === undefined
    ? normalizedName(tool)
    : `${tool.options.namespace.replaceAll(".", "_")}_${normalizedName(tool)}`
```

so `spectre_search` is the key `tools.get(event.tool)` looks up at
`packages/core/src/tool.ts:390`.

## Gaps (not passes)

1. No live end-to-end run of the plugin at 2.4.5 anywhere in this worktree. Every
   registration claim (85 skills, 5 agents, 16 tools) rests on unit tests with a
   fake `ctx`. This is inherited from `evidence.md` and still true.
2. 43 of 85 skills have no positive routing row, including `look-first` and 20 of
   25 playbooks. Command that would produce a number: add rows to
   `eval/fixture.ts`, rerun `measure-skills-tool.ts`.
3. The `search` reroute depends on two host internals (`event.tool` mutation
   re-resolved by `tools.get`, and identity-matched renamed definitions in the
   request draft). Both are read from source; neither is exercised in a live
   host.
4. Whether `spectre_search` beats the host `grep` is unmeasured. Command: for 20
   code questions, compare the top file from `ripwire . --for=<q>` with
   `rg -l <q>` and score both by human label.
5. The ripwire skill body is 6,701 tokens — 79% of the `search` capability — and
   no measurement shows it is chosen over a bare `ripwire --help`.
6. `agent.system` versus `Agent.Info.instructions`: unmeasured whether replacing
   the host base prompt costs tool-use quality.
7. The four declared-but-ignored `search` input fields (`include`, `literal`,
   `caseSensitive`, `limit`) have no test proving the reroute fails without them.

## Source-accuracy notes

- The brief's path `.spectre/research/opencode-changelog/worker-5/api-diff.json`
  does not exist. The file is at
  `.spectre/research/opencode-changelog/api-diff.json` (100 changes, 15
  breaking). All `apiRisk.source` entries cite it by array index.
- `api-diff.json` changes[70] labels the symbol `Agent.Info.default (permissions)`
  and marks it removed. At v2.4.5 `Agent.Info.default` still exists; what was
  removed is the default `{ action: "external_directory", resource: "*",
  effect: "ask" }` rule. The before/after payload is correct, the symbol label is
  not.
- `agents/index.ts` cites `packages/core/src/permission.ts` at `v2.1.1` for the
  `findLast` matcher. At v2.4.5 the matcher lives in
  `packages/core/src/permission/policy.ts` (`matchLast`). The behavior is the
  same; the citation is stale.

## Verification

Command from the brief, run in this worker directory:

```sh
cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-2 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
```

```text
capabilities 3
verdicts {
  keep: 3,
}
noMeasurement 0
noOverlap []
```

`noMeasurement 0` passes. `noOverlap` is empty, so every capability has at least
one named host overlap.
