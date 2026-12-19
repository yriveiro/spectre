# Multi-phase plan for native GitHub stacks and queued pull requests

This plan adds native GitHub stack evidence, merge-queue state, remote landing,
and a deterministic `gh stack` wrapper to Spectre. It serves Spectre users and
maintainers who work with stacked pull requests and merge queues. The programme
enforces one rule: every stack or queue fact comes from GitHub or the installed
extension through a typed tool, and no playbook shells the extension directly.

Pull request ids in order: PR-1, PR-2, PR-3, PR-4, PR-5.

## How to read this

One box is one unit of work. The unit is complete only when its evidence exists,
which may be a file, a test run, a log line, or a SHA. A nested box is a step of
the box above.

## PR-1: Add stack and queue evidence to the stack reader

- **Depends on.** None.
- **Files.** Edit `tools/definitions/stack/classify.ts`,
  `tools/definitions/stack/read.ts`, `tools/definitions/stack/service.ts`,
  `test/stack/classify.test.ts`, `test/stack/read.test.ts`. Create
  `tools/definitions/stack/topology.ts`, `test/stack/topology.test.ts`.
- **Build.** Add `StackPlacement`, `QueuePlacement`, optional `Snapshot.stack`,
  `Snapshot.queue`, `Snapshot.autoMerge`, and `landingOf` in `classify.ts`. Add
  pure stack summary and chain helpers in `topology.ts`. Extend `readPr` with
  one combined GraphQL query that already carries `reviewThreads`, stack, queue,
  and auto-merge evidence, and fall back to the legacy thread query when the host
  rejects the new fields. Add optional `stackNumber` input and optional
  `topology`, `landing`, and `capabilities` output to `service.ts`.
- **You see.** `tools.spectre.stack({ prs: [11, 22] })` keeps the old fields.
  A queued row reads `decision: "waiting"`, an `UNMERGEABLE` entry reads
  `blocker.kind: "merge-gate"` with detail `merge-queue-unmergeable`, and a host
  without stack fields leaves legacy decisions intact with
  `capabilities.queue: false`.
- **Verify, unit.** Extend `test/stack/classify.test.ts` with queued states,
  `UNMERGEABLE`, unknown queue reads, auto-merge, and `landingOf` cases. Extend
  `test/stack/read.test.ts` with combined GraphQL fixtures, legacy fallback, and
  `stackNumber` REST selection. Run
  `bun test test/stack/classify.test.ts test/stack/topology.test.ts test/stack/read.test.ts && bun run typecheck`.
- **Verify, live.** Lane 1 runs the existing `gh stack` prototype repository
  from the appendix and feeds its `view --json` fixture through the parser. Lane
  2 runs the existing shim suite unchanged, proving the old host shape keeps
  legacy decisions. No screenshot applies because this is a tool contract.
  Pass predicate: both commands exit 0 and the fixture reports stack number,
  position, size, and trunk.
- **Verify, perf.** Metric is spawned processes per three-PR stack read. Trunk
  baseline is 7, pinned by `test/stack/read.test.ts` line 155. Head must stay at
  7 when the host returns the combined shape. The test fails if the count rises
  above 7.
- **Review gate.** Not review-gated. The change alters no visual interaction.
- **Merge.** Unit and live lanes pass, `bun test test/stack` passes, and the
  existing seven-process assertion remains true.

## PR-2: Add remote stack link, land, and status actions to `pr`

- **Depends on.** PR-1.
- **Files.** Edit `tools/definitions/pr/fields.ts`,
  `tools/definitions/pr/service.ts`. Create `tools/definitions/pr/api.ts`,
  `tools/definitions/pr/stack.ts`, `tools/definitions/pr/land.ts`,
  `test/pr/stack.test.ts`, `test/pr/land.test.ts`. `tools/definitions/pr/read.ts`
  is not edited.
- **Build.** Add `StackAction`, `Land`, and `LandStatus` to the input union and
  their status variants to the output union. Route them from `work` in
  `service.ts`. `stack.ts` validates the branch chain and creates or extends a
  native stack through REST stack endpoints with read-back convergence.
  `land.ts` pins the caller SHA, resolves `into: "default"` to direct or queue
  before preflight, refuses `into: "direct"` when the base requires a merge
  queue, submits one `PUT .../merge-async` request, adopts an existing UUID on
  409, and exposes one-shot `land-status` reads with `land-expired` on 404.
- **You see.** `tools.spectre.pr({ action: "stack", prs: [101, 102] })` returns
  `status: "stacked"` with `changed: true`, and a second call returns
  `changed: false`. `action: "land"` returns `pending` plus a UUID without
  polling, or `armed` when `when: "ready"` enables auto-merge. `action:
  "land-status"` returns `landed`, `queued`, `pending`, `land-failed`, or
  `land-expired`.
- **Verify, unit.** `test/pr/stack.test.ts` pins create, append, no-op, divergent
  refusal, and lost-response read-back. `test/pr/land.test.ts` pins 202 pending,
  409 UUID adoption, 200 `landed` and `queued`, `armed` auto-merge, SHA mismatch
  refusal, queue preflight refusal, `land-status`, and legacy fallback only for a
  plain direct merge. Run
  `bun test test/pr/stack.test.ts test/pr/land.test.ts test/durable/phases.test.ts test/permissions/tool-gate.test.ts && bun run typecheck`.
- **Verify, live.** Lane 1 uses the repository prototype from the appendix and
  runs stack create against a fake REST shim, asserting exact argv and stdin.
  Lane 2 checks that no code path invokes `gh stack`. Live GitHub merge calls
  stay unproven because no disposable remote is available. Pass predicate: unit
  shims record the exact REST paths and no shell string appears.
- **Verify, perf.** Metric is requests per `land` call. Trunk has no action. Head
  budget is one `PUT` and zero poll requests before `land-status`. A call fails
  the budget if it issues more than one `PUT` for one pending request.
- **Review gate.** Not review-gated. The change alters no visual interaction.
- **Merge.** Unit tests pass and the input/output schema walkers accept the new
  variants.

## PR-3: Add the deterministic `ghStack` tool

- **Depends on.** PR-1.
- **Files.** Create `tools/definitions/gh-stack/index.ts`,
  `tools/definitions/gh-stack/service.ts`, `test/gh-stack/gh-stack.test.ts`.
  Edit `tools/index.ts`, `package.json` only if a shared alias is needed,
  `docs/features/tools-system.md`, `test/tools/reachable.test.ts`,
  `test/tools/schema-boundary.test.ts`.
- **Build.** Register `tools.spectre.ghStack` with typed actions `inspect`,
  `init`, `add`, `checkout`, `navigate`, `sync`, `rebase`, `push`. Build args as
  arrays, probe the extension once per call, check clean-tree preconditions,
  map exit codes 0 to 10, assert `worktree` and `pr` permissions, and make
  mutating actions durable. `inspect` validates the observed `view --json`
  shape where branch `base` is a string and `head` and `pr` are optional.
- **You see.** In the prototype repository,
  `tools.spectre.ghStack({ action: "inspect" })` returns `status: "inspected"`
  with `trunk: "main"` and two branches. Without the extension it returns
  `status: "unavailable"` instead of a shell instruction.
- **Verify, unit.** `test/gh-stack/gh-stack.test.ts` uses the fake Process
  pattern and pins exact argv, the observed JSON fixture, missing extension,
  exit-code mapping, refusals, absence of interactive actions, permissions, and
  durable phases. Run
  `bun test test/gh-stack test/tools/reachable.test.ts test/tools/schema-boundary.test.ts && bun run typecheck`.
- **Verify, live.** Lane 1 runs `inspect` against the prototype repository and
  asserts `currentBranch` and branch order. Lane 2 checks the missing-extension
  response using a PATH shim with no `gh stack` command. Pass predicate: lane 1
  names both prototype branches and lane 2 returns `unavailable` with zero
  mutating calls. No screenshot applies.
- **Verify, perf.** Metric is spawn count per `inspect` call. The test enforces
  a budget of two spawns at most: one probe and one `view --json`. A call fails
  the budget above two. Trunk has no tool and records not applicable.
- **Review gate.** Not review-gated. The change alters no visual interaction.
- **Merge.** Unit and live lanes pass, and every new schema passes the JSON
  boundary walker.

## PR-4: Warn on stacked closes and enrich worktree dependencies

- **Depends on.** PR-1 and PR-2.
- **Files.** Edit `tools/definitions/pr/close.ts`, `tools/definitions/pr/fields.ts`,
  `tools/definitions/worktrees/read.ts`, `tools/definitions/worktrees/classify.ts`,
  `test/pr/close.test.ts`, `test/worktrees/classify.test.ts`. Create
  `test/worktrees/dependency-context.test.ts`. `tools/definitions/worktrees/contract.ts`
  and `test/worktrees/start.test.ts` are not edited.
- **Build.** On a GitHub close, read the PR stack field and append a warning line
  without refusing the close. Add optional `problems` to the `Closed` output.
  Add optional `stack` and `queued` facts to PR-number `dependsOn` resolution
  and include them in the existing refusal text. Extra read failures leave the
  old refusal unchanged.
- **You see.** Closing a stacked PR returns `status: "closed"` with a warning
  naming the stack and position. An unmerged stacked dependency refusal names
  position, size, and queued state while keeping the same refusal kind.
- **Verify, unit.** Extend close and worktree shim tests for warning, tolerance,
  and enriched text. Run
  `bun test test/pr/close.test.ts test/worktrees/classify.test.ts test/worktrees/dependency-context.test.ts && bun run typecheck`.
- **Verify, live.** Lane 1 feeds a stacked PR `.stack` fixture to close and
  asserts the warning. Lane 2 runs the existing worktree shim suite to prove old
  refusals remain. Pass predicate: old message strings stay present in the
  fallback cases.
- **Verify, perf.** Metric is extra processes per close or dependency start. The
  test enforces a budget of at most one extra read on the close stacked path and
  at most one extra GraphQL read on the dependency path. A failure path adds zero
  further reads, so a call fails the budget above the named one.
- **Review gate.** Not review-gated. The change alters no visual interaction.
- **Merge.** Unit and live lanes pass and no existing worktree refusal text
  changes when the extra read fails.

## PR-5: Move playbooks and docs onto the tools

- **Depends on.** PR-1, PR-2, PR-3, and PR-4.
- **Files.** Edit
  `skills/definitions/playbook-shipping/SKILL.md`,
  `skills/definitions/playbook-babysit/SKILL.md`,
  `skills/definitions/playbook-autopilot-stack/SKILL.md`,
  `skills/definitions/playbook-opening-a-pr/SKILL.md`,
  `docs/features/pr-and-stacks.md`, `docs/features/worktrees.md`,
  `docs/features/tools-system.md`. Optionally edit command prompt files if the
  budget allows.
- **Build.** Replace every playbook shell instruction for `gh stack` with
  `tools.spectre.ghStack` or `tools.spectre.pr` calls. Describe queue states,
  unmergeable blockers, SHA-bound landing, and the unavailable fallback. Update
  the feature contracts and failure tables.
- **You see.** No playbook contains a shell `gh stack` command, and
  `tools.spectre.ghStack` appears in the skill corpus that
  `test/tools/reachable.test.ts` scans.
- **Verify, unit.** Run
  `bun test test/skills/playbook-hygiene.test.ts test/skills/playbook-contracts.test.ts test/tools/prose.test.ts test/tools/reachable.test.ts && bun run docs.check`.
- **Verify, live.** Lane 1 runs `tools.spectre.prose` on the changed playbooks
  and feature pages. Lane 2 runs the relevant skills with the tool names
  replaced by the file paths and checks the contract tests. Pass predicate:
  zero hard prose findings and zero unreachable tools.
- **Verify, perf.** Metric is playbook size. Existing budget is 200 lines and
  2,500 tokens. Head stays at or below both numbers for all four playbooks. The
  hygiene test fails above either budget.
- **Review gate.** Review-gated because playbook wording changes agent
  interaction. Evidence is a short chat review of the changed playbook rows.
- **Merge.** `bun run check` passes with `SPECTRE_OPENCODE_REPO` pointing at the
  pinned OpenCode checkout.

## Appendix A: Prototype evidence

The prototype ran on 2026-12-19 against the installed `github/gh-stack` v0.3.0
extension and gh 2.108.0.

- Prototype repository:
  `/private/var/folders/ny/lzqssbhj17q6qkhfft0gsw9w0000gn/T/opencode/ghstack-proto-17610`
- Base branch `main` at
  `444eee84b16f4bd65e8ce48e0e93dae4e125ea5f`.
- `gh stack init proto-layer` exited 0 and created branch `proto-layer` at the
  same SHA.
- `gh stack add proto-top` exited 0 and created branch `proto-top` at
  `e510a57e643f2181b113c1b6d8f63b892f1bb53a`.
- `gh stack view --json` returned `trunk`, `currentBranch`, and `branches[]`.
  Each branch had `name`, `base`, `isCurrent`, `isMerged`, `isQueued`, and
  `needsRebase`. The actual output omitted `head` and `pr` when no pull request
  existed. The design's earlier assumption that every branch carried `head` was
  wrong, so the parser treats `head` and `pr` as optional.
- A repository with no stack made `gh stack view --json` exit 2 and print
  `current branch "main" is not part of a stack` to stderr.
- `gh stack rebase --help` confirmed `--continue`, `--abort`, `--downstack`,
  `--upstack`, `--no-trunk`, `--remote`, and `--accept-base-change`.
  `gh stack sync --help` confirmed `--no-atomic`, `--prune`, `--remote`, and
  `--accept-base-change`. `gh stack add --help` confirmed `-A`, `-m`, and `-u`.
  `gh stack checkout --help` confirmed `--print-path`.
- The extension was absent before the first check and installed during the
  prototype. The missing-extension response still needs a shim test because the
  real extension is now present.

## Appendix B: Alternatives rejected

- Reading `gh stack view --json` as the canonical stack verdict was rejected.
  It reads local tracking and refreshes state as a side effect. It serves only
  the `ghStack inspect` local view.
- Putting the extension wrapper in a skill was rejected because deterministic
  argv, preconditions, and exit-code mapping belong in a tool.
- Widening `BlockerKind` or `PrDecision` was rejected because pinned decoders
  would break. Precision stays in `Row.queue.state` and blocker detail.
- Polling merge-async inside the durable job was rejected because the result
  window is 24 hours and a job should not hold a fiber for queue latency.
- Stack auto-merge uses GraphQL `enablePullRequestAutoMerge(includeStack: true)`.
  The async merge endpoint performs immediate merges and has no auto-merge
  field. The gh-stack merge API reference sentence about auto-merge describes
  that endpoint and is stale for GA. `gh pr merge --auto` refuses stacks, so the
  tool never uses it for one.
- Storing the merge UUID in the job payload was rejected because `startJob`
  encodes the payload once and the work function cannot rewrite it.

## Appendix C: Risks and open questions

- Live GitHub calls for stack create, merge-async, and queue entry were not
  exercised because no disposable remote was available. PR-2's shims cover the
  request and response mapping only.
- Stack auto-merge uses GraphQL `enablePullRequestAutoMerge(includeStack: true)`;
  live GitHub mutation responses were not exercised because no disposable remote
  was available.
- The exact write permission for Stacks endpoints stays unproven. A 403 message
  remains the authority.
- Whether `mergeQueueEntry` on an upper stack member resolves to the trunk
  queue stays unproven. There is no repository queue fallback. When the host
  rejects the extended fields, the read falls back to the legacy query and
  reports `queue: unavailable` with `capabilities.queue: false`. Malformed queue
  data reports `unknown`.
- Supported hosts are github.com and GitHub Enterprise Cloud only. GitHub
  Enterprise Server is not supported at all. On GHES, capability probes report
  stack and queue fields unavailable, `ghStack` returns `unavailable`, stack
  linking refuses, and the existing PR-list reader makes no native stack claim.
  Spectre does not plan or test GHES stack support.
- The prototype installed `github/gh-stack` v0.3.0 on the machine. The tool
  stays optional and returns `unavailable` when the extension is missing.

## Appendix D: Reading list

- `tools/definitions/stack/classify.ts`
- `tools/definitions/stack/read.ts`
- `tools/definitions/stack/service.ts`
- `tools/definitions/pr/fields.ts`
- `tools/definitions/pr/service.ts`
- `tools/definitions/pr/read.ts`
- `tools/definitions/pr/close.ts`
- `tools/definitions/worktrees/read.ts`
- `tools/definitions/worktrees/classify.ts`
- `tools/FOR_AGENTS.md`
- `docs/features/pr-and-stacks.md`
- `docs/features/tools-system.md`
- `test/stack/read.test.ts`
- `test/tools/reachable.test.ts`
- `test/tools/schema-boundary.test.ts`
