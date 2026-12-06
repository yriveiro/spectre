# Challenge worker 4: memory

You are auditing one slice of the Spectre harness against OpenCode 2.4.5 and the repository as it stands. You do not edit the repository. You write three files: `decisions.json`, `architecture.md`, and `report.md`.

## Read first

1. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/evaluation/evidence.md` — the measured baseline, API audit, token costs, and eval gaps.
2. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/evaluation/capabilities.json` — the full feature map.
3. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/opencode-changelog/catalog.json` — 967 changes. Filter by the capability id: `bun -e 'const c=await Bun.file("...").json(); console.log(c.changes.filter(x=>x.impact.includes("routing")))'`.
4. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/opencode-changelog/worker-5/api-diff.json` — 100 API changes, 15 breaking.
5. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/spectre-catalog/catalog.enriched.json` — every feature, its files, token cost, imports, and `ctx` domains.
6. The source files named by each feature. Read OpenCode source at the tag with `git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:<path>`, never the working tree.

## Your capabilities

### brain-memory — Project memory, neurons, recall

Features: 4. Loaded model tokens: 4308. Source tokens: 0. ctx domains: location, session.

- skill:playbook-brain
- tool:brain
- command:brain
- agent:mnemonic

### nocturna-audit — Session audit, telemetry, digests

Features: 2. Loaded model tokens: 5115. Source tokens: 0. ctx domains: agent, event, location, permission, rpc, session, shell, skill, storage, tool.

- tool:nocturna
- agent:nocturna

### papercuts-friction — Cross-project friction log

Features: 1. Loaded model tokens: 2384. Source tokens: 0. ctx domains: app, location, storage.

- tool:papercuts

### history — Git blame, pickaxe, commit rationale

Features: 2. Loaded model tokens: 2440. Source tokens: 0. ctx domains: none.

- skill:why
- tool:history

### evals — Skill and routing evaluation harnesses

Features: 1. Loaded model tokens: 1203. Source tokens: 0. ctx domains: none.

- skill:playbook-eval

## Method

1. Start from the user outcome, not the current implementation. If the outcome is unclear, say so and use `measure-first`.
2. Name the host capability that could replace or absorb it. Read the host source at v2.4.5. Name what the host does not cover.
3. Measure the current cost from `capabilities.json`. Do not re-estimate by eye.
4. Measure quality with an existing test, eval, or a command you run. If no measurement exists, write the exact command that would produce one and mark it `unmeasured`; do not guess a number.
5. Write the fresh design sketch. Use the template in `schema.md`.
6. Choose one verdict: `keep`, `redesign`, `merge`, `delete`, `build`, or `measure-first`.
7. Name what you did not cover. A gap is not a pass.

## Output

- `decisions.json` using the schema in `/Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/schema.md`.
- `architecture.md`: one section per capability, with the six-part sketch.
- `report.md`: the verdict table, the exact commands and outputs behind each measurement, and the gaps.

## Verification

Run this before reporting and paste the output into report.md:

```sh
cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-4 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
```

The command must print `noMeasurement 0`. `noOverlap` may name a capability with no host equivalent; that is a finding, not a failure.

## Report back

Reply with one status line: `PASS`, `ISSUES` (list each), or `BLOCKED`. Include the verdict table. Do not paste the whole architecture.
