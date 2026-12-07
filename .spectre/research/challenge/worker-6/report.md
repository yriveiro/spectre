# Report: skills quality (worker 6)

Scope: six capabilities — principles, playbooks, design, verification,
domain-stack, writing. Repository commit `0c5fce4` (`chore(platform): upgrade
OpenCode to 2.4.5`). OpenCode source read at tag `v2.4.5`. The repository was not
edited; all scratch output went to `/tmp`.

Note on inputs: the brief's path
`.spectre/research/opencode-changelog/worker-5/api-diff.json` does not exist in
this worktree. The file is at
`/Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/changelog/worker-5/api-diff.json`;
that copy was used.

## Verdict table

| Capability | Verdict | Loaded tokens | Features | Always-on | Quality measurement |
| --- | --- | ---: | ---: | ---: | --- |
| principles | redesign | 50,149 | 32 | 1,272 | 118/124 rows on descriptions; 10/124 on rendered triggers; 22 leaves never win |
| playbooks | keep | 36,308 | 26 | 0 | 15 rows, 15 won (hub + 4 of 25 leaves); 21 leaves unmeasured |
| design | measure-first | 7,734 | 6 | 0 | 0 positive rows; 2 negative-prompt fires (arena, swarm) |
| verification | measure-first | 5,427 | 4 | 0 | 0 positive rows; tdd ablation self-test passes, no live trial |
| domain-stack | measure-first | 21,375 | 7 | 0 | 0 positive rows; 40 drift tests pass; host text overlap 0 |
| writing | measure-first | 6,928 | 6 | 0 | 0 positive rows; 4 negative-prompt fires (teach, technical-writing, why×2) |

Totals: 127,921 loaded model tokens across 81 features with 0 source tokens. Four
of six capabilities — 41,464 tokens, 32% of the slice — have no positive routing
row.

## What was measured

### 1. Cost and the always-on surface

Cost per capability, from `capabilities.json`:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e '
const d=await Bun.file(".spectre/research/evaluation/capabilities.json").json();
for(const c of d.capabilities.filter(x=>["principles","playbooks","design","verification","domain-stack","writing"].includes(x.id)))
  console.log(c.id,c.featureCount,c.modelTokens,c.sourceTokens,c.triggerTokens)'
```

```text
principles 32 50149 0 837
playbooks 26 36308 0 0
design 6 7734 0 0
verification 4 5427 0 0
domain-stack 7 21375 0 0
writing 6 6928 0 0
```

The always-on push catalog:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e '
import {Effect} from "effect"; import {load} from "./skills/definitions";
import {renderCatalog,catalogTokens,CATALOG_TOKEN_CAP} from "./skills/catalog";
const s=await Effect.runPromise(load()); const t=renderCatalog(s);
console.log(JSON.stringify({bytes:Buffer.byteLength(t),tokens:catalogTokens(t),cap:CATALOG_TOKEN_CAP,skills:s.length,push:s.filter(x=>x.catalog.tier==="push").length}))'
```

```text
{"bytes":5105,"tokens":1272,"cap":1500,"skills":85,"push":33}
```

The catalog is 1,272 tokens including the 837 tokens of trigger lines, inside the
1,500 cap. This matches `evidence.md`.

### 2. The routing surface mismatch (main finding)

The eval in `skill-routing.txt` scores `description` from `index.ts`. In a live
session the host does not render that description: 84 of the 85 skills register
with `autoinvoke: false` (`skills/index.ts`, `skills/definitions/definition.ts`),
and `packages/core/src/skill/instructions.ts` drops every skill with
`autoinvoke === false` from the system-prompt list. `ripwire` is the exception
(`autoinvoke: true`, 149 description tokens); it is the only skill the host lists
here. The `spectre` agent prompt instead renders `catalog.trigger`
(`skills/catalog.ts`, `renderCatalog`).

Baseline, reproduced byte for byte from the stored file:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun /tmp/reroute-worker6.ts
# same corpus and mirror as .spectre/research/evaluation/measure-skill-routing.ts,
# writing to /tmp instead of the repo. Then:
#   diff <(tail -n +2 .spectre/research/evaluation/skill-routing.txt) <(tail -n +2 /tmp/reroute-worker6.txt)
#   -> 0 lines
```

```text
bm25-desc     96.9%   99.4%   0.983     0.944
judged-only hit@1 per arm: ... bm25-desc 155/160
```

Same 178 rows, same 101 candidates, but push skills carry their rendered 120-char
trigger as the description (pull skills keep their real description, so only the
push surface changes). Script in Appendix A.

```text
bm25-desc     25.0%   30.0%   0.308     0.838
judged-only hit@1 per arm: ... bm25-desc 40/160
```

Per-capability, from the per-skill table (comments stripped before parsing):

| Surface | principles permitted / won | leaves that never win |
| --- | ---: | ---: |
| descriptions (what the eval scores) | 124 / 118 | 0 of 31 |
| triggers (what the model reads) | 124 / 10 | 22 of 31 |

Caveat: BM25 over a 120-char line is a lexical proxy, not a model choosing. The
claim it supports is the mismatch — the 96.9% figure is not a measurement of the
surface a live session renders — not a claim that a model routes at 25%.

### 3. Per-capability eval coverage

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e '
const f=await import("./eval/fixture.ts");
const cap={design:["architect","arena","figure-it-out","interrogate","show-me-your-work","swarm"],
verification:["blast-radius","create-verification-skill","maintain-verification-skill","tdd"],
writing:["automate-me","bro","how","teach","technical-writing","why"],
stack:["effect-best-practices","elysia-best-practices","opencode-platform","solidjs-best-practices","typescript-best-practices"]};
for(const [k,ids] of Object.entries(cap)){let n=0;for(const r of f.rows)for(const l of r.label.split(","))if(ids.includes(l))n++;console.log(k,n)}'
```

```text
design 0
verification 0
writing 0
stack 0
```

From the per-skill table (`skill-routing.txt`), with the `<-` comment stripped:

```text
principles:   skills=32 withRows=31 permitted=124 won=118 negFires=4
playbooks:    skills=26 withRows=5  permitted=15  won=15  negFires=3
design:       skills=6  withRows=0  permitted=0   won=0   negFires=2
verification: skills=4  withRows=0  permitted=0   won=0   negFires=0
writing:      skills=6  withRows=0  permitted=0   won=0   negFires=4
stack:        skills=5  withRows=0  permitted=0   won=0   negFires=0
```

No leaf never wins its own row on the description surface (0 of 31 with a row);
22 of 31 do on the trigger surface.

### 4. Tests and harnesses that do exist

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && \
bun test test/skills/catalog.test.ts test/skills/playbook-contracts.test.ts test/skills/routing.test.ts
```

```text
test/skills/catalog.test.ts:            8 pass, 0 fail, 35 expect()
test/skills/playbook-contracts.test.ts: 6 pass, 0 fail, 68 expect()
test/skills/routing.test.ts:            6 pass, 0 fail, 22 expect()
```

The catalog test enforces the partition (85 = 33 push + 3 hub + 49 pull), the
120-char trigger/summary limit, the 1,500-token cap and the blind-slice leak
rule. These are structure checks, not routing quality.

Drift tests for the stack:

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && \
bun test test/skills/effect-version.test.ts test/skills/solidjs-best-practices.test.ts test/tools/solidjs.test.ts
```

```text
40 pass, 0 fail, 225 expect() calls
```

The `tdd` ablation harness (verification capability):

```sh
cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun run eval:ablation -- --self-test
```

```text
## Validity Gates: PASS
- [PASS] staged_audit_passed
- [PASS] host_registration_verified
- [PASS] blinding_verified
- [PASS] cross_family_judge_verified
- [PASS] zero_systemic_failures
```

No live result is recorded in `eval/ablation/`; the harness has been built and
self-tested, not run against a model.

### 5. Host and API checks

- `Skill.Info.path` replaced `Skill.Info.location` (breaking). `toSkillInfo` sets
  `path`; a grep of the tree (excluding `node_modules` and `.spectre`) finds
  `Skill.Info.location`, `Skill.Info.slash`, `Context.catalog` and
  `providerState` only in `.playwright-mcp/` research snapshots, never in source.
- Host listing alternative for the 32 leaves: 6,244 description tokens (measured
  from each `index.ts` description), 4.9× the 1,272-token catalog and 4.2× the
  1,500 cap.
- `opencode-platform` (7,489 tokens) against the host's built-in `opencode`
  skill (6,937 bytes): 5-word runs shared = 0 of 4,187. They are not copies.
- `tools/definitions/solidjs/index.ts` imports `Tool` from
  `@opencode/plugin/effect` (added at 2.4.5).
  `skills/definitions/effect-best-practices/watch.ts` writes
  `ctx.session.instructions.entry` (`SessionDomain.instructions`, added).

## Discrepancies in the evidence pack

- `evidence.md` (§ Skill routing quality) says "no rows for many Spectre skills:
  25 playbooks". The per-skill table shows 5 playbook entries with 3 rows each
  (the hub plus brain, eval, hillclimb, refactoring); 21 of 25 leaves have none.
  The point stands; the count is off by four.
- `evidence.md` (§ Token economy) says `skills/catalog.ts` holds "the
  120-character line limit". That limit is enforced in
  `test/skills/catalog.test.ts:136`, not in `catalog.ts`. The rendered catalog's
  static guide lines run up to 204 chars; the tested trigger and summary lines do
  not exceed 120.

## Gaps

- No model-arm measurement of the rendered trigger surface. The 25.0% and 10/124
  figures are BM25; the model arm in `eval/` was not run.
- No behavioural ablation for 84 of 85 skills. Only `tdd` has a scenario, and it
  has no live result.
- No judged rows for design (6), verification (4), domain-stack (5), writing (6),
  or `look-first`.
- No live end-to-end run of the plugin at 2.4.5 in this worktree, so registration
  is proven by unit tests and source reading only.
- TUI, tool-system and mode capabilities are outside this worker's slice; their
  interaction with skill routing was not assessed.

## Verification

```text
$ cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-6 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
capabilities 6
verdicts {
  redesign: 1,
  keep: 1,
  "measure-first": 4
}
noMeasurement 0
noOverlap []
```

## Appendix A: trigger-surface measurement script

Saves to `/tmp/push-surface-worker6.ts`; run from the repo root. It writes a
mirror where each push skill's description is its `catalog.trigger`, keeps pull
descriptions, copies ripwire's rival skills, and runs the same 178-row corpus.

```ts
const repo = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive";
const { Effect } = await import(`${repo}/node_modules/effect/dist/esm/index.js`).catch(() => import("effect"));
const { load } = await import(`${repo}/skills/definitions/index.ts`);
const { rows, tsv } = await import(`${repo}/eval/fixture.ts`);
const { rivalsRoot, rivalIds } = await import(`${repo}/eval/mirror.ts`);

const ripwire = Bun.which("ripwire");
if (!ripwire) { console.error("ripwire not on PATH"); process.exit(2); }

const frontmatter = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n`;

const skills = await Effect.runPromise(load());
const root = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-push-surface-eval-${process.pid}`;
const mirror = `${root}/skills`;
const file = `${root}/eval.tsv`;

const surface = (s: (typeof skills)[number]) =>
  s.catalog.tier === "push" ? s.catalog.trigger : s.description;

for (const s of skills) {
  await Bun.write(`${mirror}/${s.id}/SKILL.md`, `${frontmatter(s.id as string, surface(s) ?? "")}${s.content}`);
}
const from = rivalsRoot();
for (const id of await rivalIds(from)) {
  await Bun.write(`${mirror}/${id}/SKILL.md`, await Bun.file(`${from}/${id}/SKILL.md`).text());
}
await Bun.write(file, tsv(rows));
const proc = Bun.spawnSync([ripwire, mirror, `--eval-skills=${file}`], { stdout: "pipe", stderr: "pipe" });
console.log(`${proc.stdout.toString()}${proc.stderr.toString()}`);
```
