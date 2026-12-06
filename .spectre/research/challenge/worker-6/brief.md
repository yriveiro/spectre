# Challenge worker 6: skills-quality

You are auditing one slice of the Spectre harness against OpenCode 2.4.5 and the repository as it stands. You do not edit the repository. You write three files: `decisions.json`, `architecture.md`, and `report.md`.

## Read first

1. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/evaluation/evidence.md` — the measured baseline, API audit, token costs, and eval gaps.
2. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/evaluation/capabilities.json` — the full feature map.
3. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/opencode-changelog/catalog.json` — 967 changes. Filter by the capability id: `bun -e 'const c=await Bun.file("...").json(); console.log(c.changes.filter(x=>x.impact.includes("routing")))'`.
4. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/opencode-changelog/worker-5/api-diff.json` — 100 API changes, 15 breaking.
5. `/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/.spectre/research/spectre-catalog/catalog.enriched.json` — every feature, its files, token cost, imports, and `ctx` domains.
6. The source files named by each feature. Read OpenCode source at the tag with `git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:<path>`, never the working tree.

## Your capabilities

### principles — Push principle leaves and checks

Features: 32. Loaded model tokens: 50149. Source tokens: 0. ctx domains: none.

- skill:code-hygiene
- skill:grammar
- skill:look-first
- skill:model-router
- skill:principle-attack-the-premise
- skill:principle-boundary-discipline
- skill:principle-build-the-lever
- skill:principle-encode-lessons-in-structure
- skill:principle-evidence
- skill:principle-exhaust-the-design-space
- skill:principle-experience-first
- skill:principle-fix-root-causes
- skill:principle-foundational-thinking
- skill:principle-guard-the-context-window
- skill:principle-hygiene
- skill:principle-laziness-protocol
- skill:principle-make-operations-idempotent
- skill:principle-make-states-unrepresentable
- skill:principle-migrate-callers-then-delete-legacy-apis
- skill:principle-minimize-reader-load
- skill:principle-model-the-domain
- skill:principle-never-block-on-the-human
- skill:principle-outcome-oriented-execution
- skill:principle-prove-it-works
- skill:principle-redesign-from-first-principles
- skill:principle-separate-before-serializing-shared-state
- skill:principle-sequence-verifiable-units
- skill:principle-subtract-before-you-add
- skill:principle-test-behavior-not-implementation
- skill:principle-test-for-truth
- skill:principle-type-system-discipline
- skill:principle-verification

### playbooks — Ordered procedure skills

Features: 26. Loaded model tokens: 36308. Source tokens: 0. ctx domains: none.

- skill:playbook-authoring-a-skill
- skill:playbook-autonomous-run
- skill:playbook-autopilot-full
- skill:playbook-autopilot-stack
- skill:playbook-babysit
- skill:playbook-brain
- skill:playbook-bug-fix
- skill:playbook-eval
- skill:playbook-feature
- skill:playbook-hillclimb
- skill:playbook-investigation
- skill:playbook-multi-phase-plan
- skill:playbook-opening-a-pr
- skill:playbook-orchestrate
- skill:playbook-pause-safely
- skill:playbook-perf-issue
- skill:playbook-prototype
- skill:playbook-refactoring
- skill:playbook-runtime-forensics
- skill:playbook-session-pickup
- skill:playbook-shipping
- skill:playbook-trace-forensics
- skill:playbook-visual-parity
- skill:playbook-worktree-init
- skill:worktree-cleanup
- command:babysit

### design — Architecture, arena, adversarial review, planning

Features: 6. Loaded model tokens: 7734. Source tokens: 0. ctx domains: none.

- skill:architect
- skill:arena
- skill:figure-it-out
- skill:interrogate
- skill:show-me-your-work
- skill:swarm

### verification — TDD, blast radius, app verification

Features: 4. Loaded model tokens: 5427. Source tokens: 0. ctx domains: none.

- skill:blast-radius
- skill:create-verification-skill
- skill:maintain-verification-skill
- skill:tdd

### domain-stack — Effect, Elysia, SolidJS, TypeScript, OpenCode platform

Features: 7. Loaded model tokens: 21375. Source tokens: 0. ctx domains: app, event, experimental, location, rpc, session, shell, tool.

- skill:effect-best-practices
- skill:elysia-best-practices
- skill:opencode-platform
- skill:solidjs-best-practices
- skill:typescript-best-practices
- tool:solidjs
- command:effect-align

### writing — Walkthroughs, rationale, docs, teaching, plain restatement

Features: 6. Loaded model tokens: 6928. Source tokens: 0. ctx domains: none.

- skill:automate-me
- skill:bro
- skill:how
- skill:teach
- skill:technical-writing
- skill:why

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
cd /Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-6 && bun -e 'const d=await Bun.file("decisions.json").json(); console.log("capabilities",d.capabilities.length); console.log("verdicts",Object.fromEntries([...new Set(d.capabilities.map(x=>x.verdict))].map(k=>[k,d.capabilities.filter(x=>x.verdict===k).length]))); console.log("noMeasurement",d.capabilities.filter(x=>!x.measurements?.length&&!x.gaps?.length).length); console.log("noOverlap",d.capabilities.filter(x=>!x.hostOverlap?.length).map(x=>x.id))'
```

The command must print `noMeasurement 0`. `noOverlap` may name a capability with no host equivalent; that is a finding, not a failure.

## Report back

Reply with one status line: `PASS`, `ISSUES` (list each), or `BLOCKED`. Include the verdict table. Do not paste the whole architecture.
