# Worker 4 report: memory, audit, friction, history, evals

Audited against OpenCode `v2.4.5` and this worktree at
`/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive`.
No repository file was edited. The three deliverables are in this directory.

## Verdict table

| Capability | Verdict | Loaded tokens | Features | Deciding measurement |
| --- | --- | ---: | ---: | --- |
| brain-memory | keep | 4,308 | 4 | 96 tests pass; 593 root / 246 worker injected tokens on a 56-claim brain |
| nocturna-audit | keep | 5,115 | 2 | 27 tests pass; host `Session.Info` already carries cost/tokens/outcome/time |
| papercuts-friction | keep | 2,384 | 1 | 18 tests pass; `ctx.storage` is namespaced by plugin id, not project |
| history | keep | 2,440 | 2 | 26 tests pass; real file returns 9 commits, 8 bodies, blame, 0 problems |
| evals | redesign | 1,203 (skill only) | 1 | Phase F's "no transcript store" premise is false; harness is 225 pass / 1 fail |

The measured baseline in `evaluation/evidence.md` is not the state of this
worktree at audit time: `bun test` now prints **1,954 pass, 1 fail** across 152
files, not 1,955 pass / 0 fail. The delta is the live loopback test in
`eval/ablation/tests/loopback.test.ts:241`.

## Measurements

All token counts use the repository's estimator, UTF-8 bytes / 4. They are
estimates, not provider tokenizer counts.

### Cost, recomputed per capability

Command:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive
bun -e '
const c=await Bun.file(".spectre/research/spectre-catalog/catalog.enriched.json").json();
const pick=(kind,id)=>c[kind].find(x=>x.id===id);
const groups={
  "brain-memory":[["skills","playbook-brain"],["tools","brain"],["commands","brain"],["agents","mnemonic"]],
  "nocturna-audit":[["tools","nocturna"],["agents","nocturna"]],
  "papercuts-friction":[["tools","papercuts"]],
  "history":[["skills","why"],["tools","history"]],
  "evals":[["skills","playbook-eval"]]
};
for(const [id,refs] of Object.entries(groups)){
  let t=0; const parts=[];
  for(const [k,n] of refs){ const x=pick(k,n); parts.push(`${k}:${n}=${x.modelTokens}`); t+=x.modelTokens; }
  console.log(`${id}\t${t}\t${parts.join(" ")}`);
}'
```

Output:

```text
brain-memory	4308	skills:playbook-brain=950 tools:brain=2603 commands:brain=248 agents:mnemonic=507
nocturna-audit	5115	tools:nocturna=3406 agents:nocturna=1709
papercuts-friction	2384	tools:papercuts=2384
history	2440	skills:why=1449 tools:history=991
evals	1203	skills:playbook-eval=1203
```

These match `capabilities.json` exactly.

### brain-memory

Tests:

```sh
bun test test/brain
```

```text
96 pass
0 fail
235 expect() calls
Ran 96 tests across 8 files. [1.83s]
```

Always-on injection on this worktree's brain (`.spectre/brain`, 56 neurons):

```sh
bun -e '
import {Effect} from "effect";
import {AbsolutePath} from "@opencode/schema/schema";
import {ledger,live} from "./tools/definitions/brain/ledger.ts";
import {standing} from "./tools/definitions/brain/standing.ts";
import {cortexWindow,headline} from "./tools/definitions/brain/inject.ts";
const b=await Effect.runPromise(ledger(AbsolutePath.make(process.cwd())).read());
const a=standing(b.claims,live(b.edges)).active;
const h=a.toSorted((x,y)=>x.at<y.at?1:x.at>y.at?-1:0).map(headline);
const r=cortexWindow(h,600);
const w=cortexWindow(a.filter(x=>x.kind==="gotcha"||x.kind==="constraint").map(headline),250);
console.log(JSON.stringify({claimsOnDisk:b.claims.length,active:a.length,rootShown:r.shown.length,rootTokens:r.usedTokens,rootCap:600,workerShown:w.shown.length,workerTokens:w.usedTokens,workerCap:250}))'
```

```json
{"claimsOnDisk":56,"active":38,"rootShown":7,"rootTokens":593,"rootCap":600,"workerShown":3,"workerTokens":246,"workerCap":250}
```

Recall on the real brain:

```sh
bun -e '
import {Effect} from "effect";
import {AbsolutePath} from "@opencode/schema/schema";
import {ledger,live} from "./tools/definitions/brain/ledger.ts";
import {recall} from "./tools/definitions/brain/recall.ts";
const b=await Effect.runPromise(ledger(AbsolutePath.make(process.cwd())).read());
for(const q of ["plugin storage","worktree","skill routing"]){
  const a=await Effect.runPromise(recall({claims:b.claims,edges:live(b.edges),query:q,budget:400}));
  console.log(JSON.stringify({q,claims:a.claims.length,edges:a.edges.length,sources:a.sources.length,clipped:a.clipped}));
}'
```

```text
{"q":"plugin storage","claims":3,"edges":0,"sources":3,"clipped":true}
{"q":"worktree","claims":2,"edges":0,"sources":2,"clipped":true}
{"q":"skill routing","claims":3,"edges":2,"sources":3,"clipped":true}
```

### nocturna-audit

Tests:

```sh
bun test test/tools/nocturna.test.ts test/tools/nocturna-telemetry.test.ts
```

```text
27 pass
0 fail
153 expect() calls
Ran 27 tests across 2 files. [1470.00ms]
```

Host fields already available to rank with:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/schema/src/session.ts | sed -n '42,54p'
```

```text
  cost: Money.USD,
  tokens: TokenUsage.Info,
  /** Outcome of the last completed execution, recorded at `time.idle`. Absent until a run reaches a terminal transition. */
  outcome: Schema.Literals(["succeeded", "failed", "interrupted"]).pipe(optional),
  time: Schema.Struct({
    created: DateTimeUtcFromMillis,
    updated: DateTimeUtcFromMillis,
    /** Start of the most recent execution. While it runs, `idle` still holds the previous execution's end. Resuming after a restart starts a new execution. */
    busy: DateTimeUtcFromMillis.pipe(optional),
    /** End of the most recent completed execution. */
    idle: DateTimeUtcFromMillis.pipe(optional),
    viewed: DateTimeUtcFromMillis.pipe(optional),
    archived: DateTimeUtcFromMillis.pipe(optional),
  }),
```

`session.list` accepts `limit`, `order`, `search`, `parentID`, `archived`,
`directory`, `project`, `subpath`, `cursor`
(`packages/client/src/effect/api/api.ts:135-153`). Nocturna uses the project
filter, desc order, limit 100 and cursor paging at
`tools/definitions/nocturna/index.ts:429`.

### papercuts-friction

Tests:

```sh
bun test test/tools/papercuts.test.ts
```

```text
18 pass
0 fail
227 expect() calls
Ran 18 tests across 1 file. [368.00ms]
```

Storage scope, which is what makes a cross-project log possible:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/core/src/plugin/host.ts | sed -n '771,775p'
```

```text
export function storage(kv: KV.Interface, pluginID: string): Plugin.Context["storage"] {
  const namespace = `plugin:${pluginID
    .split("")
    .map((value) => value.charCodeAt(0).toString(16).padStart(4, "0"))
    .join("")}:`
```

The namespace is the plugin id encoded as hex, not a project path, so one
papercuts store spans repositories. Papercuts reads and writes
`papercut:v1:s:` / `papercut:v1:o:` through this namespace
(`tools/definitions/papercuts/store.ts:7-8`).

### history

Tests:

```sh
bun test test/history test/tools/history.test.ts
```

```text
26 pass
0 fail
55 expect() calls
Ran 26 tests across 2 files. [4.04s]
```

Real-file run through the production reader, not a test double:

```sh
bun -e '
import {history} from "./tools/definitions/history/read.ts";
const r=await history(process.cwd(),{path:"tools/definitions/brain/index.ts",line:1,limit:10,maxBodyChars:2000});
console.log(JSON.stringify({found:r.found,commits:r.commits.length,introducedBy:r.introducedBy?.short??null,blameSha:r.blame?.sha??null,bodies:r.bodies,authors:r.authors.length,ownershipCommits:r.ownership?.commits??null,problems:r.problems}))'
```

```json
{"found":true,"commits":9,"introducedBy":"bf033ca","blameSha":"e0b4937a6e43b1c4be5d080a54a91dabb3393acc","bodies":8,"authors":1,"ownershipCommits":9,"problems":[]}
```

### evals

Corpus coverage for the playbook itself:

```sh
bun -e 'const t=await Bun.file("eval/fixture.ts").text();console.log([...t.matchAll(/label: "playbook-eval"/g)].length)'
grep -n 'playbook-eval' .spectre/research/evaluation/skill-routing.txt | head -3
```

```text
3
39:    playbook-brain               3     3     3     0     0
41:    playbook-eval                3     3     3     0     0
134:    line 99  want=principle-fix-root-causes got=playbook-eval "should i add a guard for this case or find the real bug"
```

The routing arm over 178 rows reports bm25-desc hit@1 96.9%, hit@2 99.4%, MRR
0.983, separation AUC 0.944
(`.spectre/research/evaluation/skill-routing.txt:5`). The per-skill row is
`playbook-eval 3 3 3 0 0`: 3 permitted rows, 3 won, 0 false fires, 0 negative
fires. Line 134 is a miss table row from a different arm, not a negative fire.

Harness suite:

```sh
bun test eval
```

```text
225 pass
1 fail
639 expect() calls
Ran 226 tests across 30 files. [57.29s]
(fail) live OpenCode loopback smoke (zero LLM, no Docker) >
  verifies present and stripped arms, real host wire decoding,
  and plugin-less judge session.generate
  at eval/ablation/tests/loopback.test.ts:241
  expect(presentReg.ok).toBe(true)  ->  Received: false
```

Full suite:

```sh
bun test
```

```text
1954 pass
1 fail
14050 expect() calls
Ran 1955 tests across 152 files. [103.20s]
```

Stale premise in the playbook, measured in host source:

```sh
git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev \
  show v2.4.5:packages/client/src/effect/api/api.ts | sed -n '291,293p'
```

```text
export type SessionContextInput = { readonly sessionID: Session.ID }
export type SessionContextOutput = ReadonlyArray<SessionMessage.Info>
export type SessionContextOperation<E = never> = (input: SessionContextInput) => Effect.Effect<SessionContextOutput, E>
```

`skills/definitions/playbook-eval/SKILL.md` Phase F says "There is no transcript
store here" and has candidates self-report the paths they read. The host returns
the full transcript, and nocturna already consumes it
(`tools/definitions/nocturna/index.ts:810`). This is why the verdict is
`redesign` rather than `keep`.

## Cross-cutting findings

1. **The evidence baseline is stale.** `evidence.md` records 1,955 pass / 0 fail;
   this worktree prints 1,954 / 1. The failing test is the live loopback smoke,
   which is the only test that proves the harness registers with a real host.
   Cause not diagnosed; it can be environmental (host binary, config, or port)
   rather than a code regression.
2. **The `evals` capability undercounts its own surface.** `capabilities.json`
   maps `evals` to `skill:playbook-eval` only. The repository also ships a
   96-file `eval/` harness (`bun run eval*`), which has no model-token count in
   the catalog. The 1,203-token figure is the skill body alone.
3. **Host instruction and artifact surfaces are unused.** `Agent.Info.instructions`
   is static and cannot replace brain's per-prompt index, but
   `ctx.experimental.artifact` could absorb the brain command's canvas publisher
   and the eval report writer. Both remain custom code.
4. **Three tools store under colon-bearing keys** (`nocturna:`, `papercut:v1:`,
   `usage:`). The TypeScript `ctx.storage` path accepts them because it uses an
   opaque KV namespace (`packages/core/src/plugin/host.ts:771`). The Rust plugin
   ABI's storage keys allow only letters, digits, `.`, `_`, `-` and cap a plugin
   at 128 keys and 256 KiB per value
   (`packages/cli-rs/crates/plugin/src/storage.rs:14-29`). Spectre is a
   TypeScript plugin, so this is not a live failure; it is a portability risk if
   the host ever loads this plugin through the Rust carrier. Unmeasured.

## Gaps

- No live host run of the plugin at 2.4.5 in this worktree. Tests and typecheck
  do not prove registration or runtime behaviour; the loopback test is currently
  red.
- No labeled recall corpus for brain, no live papercut corpus for papercuts, and
  no live session corpus for nocturna. Their ranking and dedup quality are
  unmeasured.
- No measurement of one `history` call against the equivalent shell calls, so the
  turn saving is asserted, not measured.
- The loopback failure cause is undiagnosed.
- Token counts are bytes/4, not provider tokenizer counts.
- `evals` measured only the skill body, not the 96-file harness.

## Verification

Command run in this worker directory:

```sh
cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-4 && \
bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
```

Output:

```text
capabilities 5
verdicts {
  keep: 4,
  redesign: 1,
}
noMeasurement 0
noOverlap []
```

`noMeasurement 0` holds. `noOverlap` is empty because every capability has at
least one named host surface.
