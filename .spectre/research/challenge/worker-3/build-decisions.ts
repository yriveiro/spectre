import { writeFileSync } from "node:fs";

const root = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive";
const worker = "/Users/yriveiro/.local/share/spectre/opencode-v2-deep-dive/swarms/challenge/worker-3";

const decisions = {
  worker: 3,
  capabilities: [
    {
      id: "worktrees",
      verdict: "keep",
      outcome:
        "Give each unit of work its own directory and branch without touching the shared checkout, move the session into it, and reclaim abandoned directories without losing unmerged work.",
      currentCost: { modelTokens: 3790, sourceTokens: 0, features: 4 },
      hostOverlap: [
        {
          host: "ctx.worktree.create/remove/list/refresh",
          source: "packages/plugin/src/effect/worktree.ts; packages/client/src/effect/api/api.ts:3005-3038",
          covered: "part",
          note: "Creates, lists (database inventory), and removes a project worktree. It does not classify git state, move the session, verify the created head, guard a live goal, or escort a caller out of the directory being removed.",
        },
        {
          host: "Code Mode opencode.worktree_create/list/remove and opencode.session.move",
          source: "packages/core/src/tool/plugin/opencode.ts:151-241",
          covered: "part",
          note: "Pinned primitives: worktree_create takes only a name and returns a directory; worktree_remove takes a directory and force and needs edit approval; the session move is a separate tool. No bucket, branch/base choice, readback, or goal guard.",
        },
        {
          host: "opencode run --worktree",
          source: "packages/cli/src/commands/commands.ts:441; packages/cli/src/commands/handlers/run.ts:26",
          covered: "part",
          note: "Starts a new session in a new worktree. It does not move the current session, choose an existing branch, or clean up anything.",
        },
        {
          host: "ctx.vcs branches/status/diff",
          source: "packages/plugin/src/effect/vcs.ts",
          covered: "part",
          note: "Could replace some git reads (branch list, file status, diff) but provides no worktree list, ancestry/merged evidence, PR state, or bucket decision.",
        },
      ],
      apiRisk: [
        {
          change: "Worktree.CreateInput.projectID added and required",
          source: "packages/schema/src/worktree.ts (Worktree.CreateInput.projectID)",
          used: true,
          note: "Passed at tools/definitions/worktrees/index.ts:297. The tool is already project-scoped, so the v2.0.4 project-based move is satisfied.",
        },
        {
          change: "Worktree.RemoveInput.projectID added and required",
          source: "packages/schema/src/worktree.ts (Worktree.RemoveInput.projectID)",
          used: true,
          note: "Passed at tools/definitions/worktrees/index.ts:459-464.",
        },
        {
          change: "Worktree.CreateInput.strategy removed",
          source: "packages/schema/src/worktree.ts (Worktree.CreateInput.strategy)",
          used: false,
          note: "No reference in the worktrees tool, skills, or command; the removal does not break this capability.",
        },
        {
          change: "SessionDomain.rename removed",
          source: "packages/plugin/src/effect/session.ts (SessionDomain.rename)",
          used: false,
          note: "No reference; the tool uses ctx.session.move, which remains.",
        },
      ],
      measurements: [
        {
          claim: "The capability costs 3,790 loaded model tokens across 4 features.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const c=await Bun.file(\".spectre/research/evaluation/capabilities.json\").json(); const x=c.capabilities.find(x=>x.id===\"worktrees\"); console.log(x.modelTokens,x.sourceTokens,x.featureCount)'",
          result: "3790 0 4",
          kind: "cited",
        },
        {
          claim: "The worktree tests pass.",
          command: "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/worktrees",
          result: "93 pass, 0 fail, 6 files, 11.57 s",
          kind: "measured",
        },
        {
          claim: "The list action classifies this repository's worktrees conservatively.",
          command: `cd ${root} && bun ${worker}/measure.ts`,
          result:
            "WORKTREES_LIST: 3 rows; counts hold-wip 0, hold-unpushed 0, safe 0, review 3. The tree at opencode-v2-deep-dive is merged=true but dirty=scratch:81, so it is review, not safe.",
          kind: "measured",
        },
        {
          claim: "A repository whose trunk is master yields an empty audit and cannot start a worktree.",
          command: `cd ${root} && bun ${worker}/measure-master-repo.ts; bun ${worker}/measure-master.ts`,
          result:
            "MASTER_REPO_AUDIT: worktrees [], problems ['git reported no worktree on main ...']. MASTER_TRUNK_REFUSAL: {kind:'wrong-session', why:'git lists no worktree on main ...'}.",
          kind: "measured",
        },
        {
          claim: "The built-in Code Mode worktree tools take only a name and do not move the session.",
          command:
            "git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/tool/plugin/opencode.ts | sed -n '188,241p'",
          result:
            "worktree_create input = {name} and returns {directory}; worktree_remove input = {directory, force?}; opencode.session.move is a separate pinned tool.",
          kind: "cited",
        },
        {
          claim: "No routing-eval row covers either worktree skill.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const s=await Bun.file(\"eval/fixture.ts\").text(); for (const id of [\"playbook-worktree-init\",\"worktree-cleanup\"]) console.log(id,(s.match(new RegExp(`label: \"${id}\"`,\"g\"))||[]).length)'",
          result: "playbook-worktree-init 0; worktree-cleanup 0",
          kind: "measured",
        },
      ],
      gaps: [
        "No live 2.4.5 host round trip: the suite fakes ctx.worktree.create/remove and ctx.session.move, and the real list run does not create or remove anything.",
        "Trunk identity is hard-coded to main: read.ts:91 mainOf matches only branch 'main' and survey.ts compares origin/main, so a master-trunk repo is refused/empty. Measured on a temp repo; the fix is a trunk resolver from origin/HEAD plus the first non-bare row.",
        "No measurement of disk reclaimed or lost-work incidents prevented.",
        "No routing-eval row for either worktree skill.",
      ],
      rationale:
        "The host creates, lists, and removes worktrees, and opencode run --worktree starts a new session in one, but none of those classify git state, move the current session, verify the created head, guard a live goal, or escort a caller out before removal. The tool is the only path that enforces those rules; 93 tests cover the pure and lifecycle paths, and a real list on this repository classified all three trees conservatively. The measured defect is trunk identity: mainOf matches only a branch named main, so a master repository returns an empty audit and refuses start. The fix is a trunk resolver from origin/HEAD plus the first non-bare worktree row; the start/remove envelope stays.",
    },
    {
      id: "goal-autonomy",
      verdict: "redesign",
      outcome:
        "Keep one agent working across turns until a stated, checkable exit condition holds, leaving a ledger the next session can pick up, without a human re-prompting every round.",
      currentCost: { modelTokens: 10042, sourceTokens: 0, features: 6 },
      hostOverlap: [
        {
          host: "/goal core plugin",
          source: "packages/core/src/plugin/goal.ts",
          covered: "part",
          note: "Owns the loop, the reviewer, MAX_OBJECTIVE 4,000, MAX_ROUNDS 50, MAX_STALLS 3, pause/resume/clear, storage, and the changed RPC. It has no predicate/check fields, no ledger, no worktree gate, and no readback after the command.",
        },
        {
          host: "Goal.Definition RPC",
          source: "packages/schema/src/goal.ts",
          covered: "part",
          note: "get returns NullOr(State) and changed publishes every write; the tool uses get for state and readback. The RPC does not validate what was armed or where.",
        },
        {
          host: "SessionHooks.experimental.idle",
          source: "packages/plugin/src/effect/session.ts:223",
          covered: "all",
          note: "The host registers the continuation hook. Spectre does not need its own scheduler for an armed goal; it needs the goal contract around it.",
        },
        {
          host: "ctx.session.command",
          source: "packages/client/src/effect/api/api.ts:227-237",
          covered: "part",
          note: "Dispatches the built-in /goal command. A later command transform can shadow by name, which is why the tool reads the state back instead of trusting the call.",
        },
        {
          host: "automation.create/list/pause/delete",
          source: "packages/core/src/tool/plugin/automation.ts:88-153; packages/schema/src/automation.ts",
          covered: "part",
          note: "At 2.4.5 this is the wake surface: trigger at/every/cron/event, action prompt/code/shell, expires. The playbooks still name the removed schedule_* tools.",
        },
      ],
      apiRisk: [
        {
          change: "SessionHooks.experimental.idle added",
          source: "packages/plugin/src/effect/session.ts (SessionHooks[\"experimental.idle\"])",
          used: false,
          note: "The host owns the loop and registers the idle hook; Spectre relies on it indirectly and does not register its own. No break.",
        },
        {
          change: "SessionDomain.rename removed",
          source: "packages/plugin/src/effect/session.ts (SessionDomain.rename)",
          used: false,
          note: "No reference in the goal tool, /drive, or the goal playbooks.",
        },
      ],
      measurements: [
        {
          claim: "The capability costs 10,042 loaded model tokens across 6 features.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const c=await Bun.file(\".spectre/research/evaluation/capabilities.json\").json(); const x=c.capabilities.find(x=>x.id===\"goal-autonomy\"); console.log(x.modelTokens,x.sourceTokens,x.featureCount)'",
          result: "10042 0 6",
          kind: "cited",
        },
        {
          claim: "The goal contract tests pass.",
          command: "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/goal",
          result: "33 pass, 0 fail, 4 files, 5.29 s",
          kind: "measured",
        },
        {
          claim: "The host /goal loop has no predicate, check, or ledger; it judges the objective from conversation evidence.",
          command:
            "git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/plugin/goal.ts | sed -n '16,18p;213,215p;351,353p'; git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/plugin/goal/judge.txt",
          result:
            "MAX_OBJECTIVE 4000; MAX_ROUNDS 50; MAX_STALLS 3; experimental.idle hook; command name goal; the judge prompt takes only the objective and the conversation. No ledger.",
          kind: "cited",
        },
        {
          claim: "The schedule wake surface the playbooks name does not exist at 2.4.5.",
          command:
            "git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev grep -n 'schedule_create' v2.4.5 -- 'packages/core/src/**/*.ts'; git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/tool/plugin/automation.ts | grep -n 'namespace: \"automation\"'; git -C /Users/yriveiro/.local/share/opencode/repos/github.com/anomalyco/opencode@dev show v2.4.5:packages/core/src/config/normalize.ts | sed -n '505,513p'",
          result:
            "schedule_create: no matches (exit 1). automation namespace at lines 98/109/126. normalize.ts emits kind 'removed' for experimental.schedules: 'Use the top-level automations setting. Automations are enabled by default.'",
          kind: "measured",
        },
        {
          claim: "Four playbooks and the /drive prompt still instruct tools.opencode.schedule_* or experimental.schedules.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && grep -c 'schedule_create\\|schedule_list\\|schedule_pause\\|schedule_delete\\|experimental.schedules' skills/definitions/playbook-autonomous-run/SKILL.md skills/definitions/playbook-autopilot-full/SKILL.md skills/definitions/playbook-autopilot-stack/SKILL.md skills/definitions/playbook-babysit/SKILL.md commands/definitions/drive/prompt.md",
          result:
            "playbook-autonomous-run/SKILL.md:3; playbook-autopilot-full/SKILL.md:7; playbook-autopilot-stack/SKILL.md:6; playbook-babysit/SKILL.md:3; drive/prompt.md:1",
          kind: "measured",
        },
        {
          claim: "No routing-eval row covers the four goal playbooks.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const s=await Bun.file(\"eval/fixture.ts\").text(); for (const id of [\"playbook-autonomous-run\",\"playbook-autopilot-full\",\"playbook-autopilot-stack\",\"playbook-babysit\"]) console.log(id,(s.match(new RegExp(`label: \"${id}\"`,\"g\"))||[]).length)'",
          result: "all four 0",
          kind: "measured",
        },
      ],
      gaps: [
        "No live /drive run at 2.4.5: the host loop, judge, idle hook, and automations are read at source, not exercised in this worktree.",
        "The four playbooks total 8,087 loaded tokens; no measurement shows the job split is needed or that the procedure reaches done in fewer rounds than a single skill.",
        "No routing-eval row for any of the four goal playbooks.",
        "No measurement of rounds-to-done, ledger completeness, or how often a goal stalls.",
      ],
      rationale:
        "The host /goal owns the loop, reviewer, round budget, stalls, and pause/resume, so Spectre should not reimplement them. The tool adds a checkable predicate, a ledger, a place gate, and a readback the host cannot, and its 33 tests cover those contracts. The redesign is the wake path: at 2.4.5 tools.opencode.schedule_create does not exist and experimental.schedules is diagnosed as removed, while the replacement is the automation namespace. The goal contract tool stays; the four playbooks and /drive move their waits to tools.automation.*, or state the no-automation fallback.",
    },
    {
      id: "pr-stack",
      verdict: "redesign",
      outcome:
        "Turn finished branch work into pull requests a reviewer can land, and decide the merge order of a coupled stack from GitHub's own state, so a landing stops at the first real blocker instead of guessing.",
      currentCost: { modelTokens: 7683, sourceTokens: 0, features: 6 },
      hostOverlap: [
        {
          host: "ctx.vcs branches/status/diff",
          source: "packages/plugin/src/effect/vcs.ts",
          covered: "part",
          note: "Covers branch names, status, and diffs for the git reads. It has no PR composition, PR state, review threads, CI, or stack order.",
        },
        {
          host: "automation.create/list/pause/delete",
          source: "packages/core/src/tool/plugin/automation.ts:88-153",
          covered: "part",
          note: "Can run the autopilot audit tick as a timer or Code Mode action. It does not compose PRs or decide merge readiness.",
        },
        {
          host: "experimental.console_watches",
          source: "packages/schema/src/config/flag.ts:14-15",
          covered: "none",
          note: "Watches GitHub pull requests and Actions runs and wakes a session when they change. It reports change, not merge order, and cannot compose a PR.",
        },
      ],
      apiRisk: [],
      measurements: [
        {
          claim: "The capability costs 7,683 loaded model tokens across 6 features.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const c=await Bun.file(\".spectre/research/evaluation/capabilities.json\").json(); const x=c.capabilities.find(x=>x.id===\"pr-stack\"); console.log(x.modelTokens,x.sourceTokens,x.featureCount)'",
          result: "7683 0 6",
          kind: "cited",
        },
        {
          claim: "The PR and stack tests pass.",
          command: "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun test test/pr test/stack",
          result: "76 pass, 0 fail, 131 expect() calls, 5 files, 1.59 s",
          kind: "measured",
        },
        {
          claim: "The stack tool declared an open PR clear/ready while its mergeability was UNKNOWN; the same PR then read CONFLICTING/DIRTY and the tool returned a merge-conflict blocker.",
          command: `cd ${root} && bun ${worker}/measure.ts; gh pr view 139 --json number,state,mergeable,mergeStateStatus,isDraft,reviewDecision; bun ${worker}/measure.ts`,
          result:
            "First call: stack 'clear', ready [139], row mergeable 'UNKNOWN', mergeStateStatus 'UNKNOWN', decision 'ready'. gh: mergeable 'CONFLICTING', mergeStateStatus 'DIRTY'. Second call: stack 'blocker', blocker {kind:'merge-conflicts', pr:139, detail:'DIRTY'}, ready [].",
          kind: "measured",
        },
        {
          claim: "The PR composer's lint rejects a 75-character title and a missing ripwire validation.",
          command: `cd ${root} && bun ${worker}/measure-pr-lint.ts; bun ${worker}/measure-pr.ts`,
          result:
            "lint-failed: 'title-length: 75 characters, over the 72 this tool allows' and 'validation-ripwire: validation must include ripwire . --quality-delta and ripwire . --affected=<paths>'. With a 60-character subject and both ripwire entries: status 'composed' with title and body.",
          kind: "measured",
        },
        {
          claim: "No routing-eval row covers the three PR skills.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && bun -e 'const s=await Bun.file(\"eval/fixture.ts\").text(); for (const id of [\"playbook-autopilot-stack\",\"playbook-opening-a-pr\",\"playbook-shipping\"]) console.log(id,(s.match(new RegExp(`label: \"${id}\"`,\"g\"))||[]).length)'",
          result: "all three 0",
          kind: "measured",
        },
        {
          claim: "At 2.4.5 the autopilot-stack wake section names a removed host surface.",
          command:
            "cd /Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive && grep -n 'schedule_create\\|schedule_list\\|schedule_pause\\|schedule_delete\\|experimental.schedules' skills/definitions/playbook-autopilot-stack/SKILL.md",
          result:
            "6 matching lines: 25, 36, 37, 38, 118, 119; the host has only the automation namespace at v2.4.5.",
          kind: "measured",
        },
      ],
      gaps: [
        "No live PR was created or updated: compose and lint ran in memory; the stack reads were real but read-only.",
        "The UNKNOWN-mergeability window was caught once on PR #139; no measurement bounds how long it lasts or how often a first read is UNKNOWN.",
        "No routing-eval row for any of the three PR playbooks.",
        "No live automation was created for the autopilot audit tick; the replacement call is read from the 2.4.5 source, not exercised.",
      ],
      rationale:
        "The host has no PR composer or stack order; gh has primitives, but not the structured body, lint, idempotent update, or tiered blocker. The composer is sound: its lint rejected a 75-character title and a missing ripwire validation, and a valid input composed. The stack classifier is not sound: on a real open PR it returned clear/ready while gh reported mergeable UNKNOWN, and the same PR then read CONFLICTING/DIRTY and the tool returned a merge-conflict blocker. A fresh design types mergeability as MERGEABLE, CONFLICTING, or UNKNOWN and returns waiting for UNKNOWN; the autopilot-stack wake section also moves to tools.automation.*.",
    },
  ],
};

writeFileSync(`${worker}/decisions.json`, `${JSON.stringify(decisions, null, 2)}\n`);
console.log("written", `${worker}/decisions.json`);
