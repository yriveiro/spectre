# Spectre feature inventory

Commit: 0c5fce43340a91ecd73851c937fe882a2c90e86d
OpenCode floor: >=2.4.5

| Kind | Count | Estimated tokens | Method |
| --- | ---: | ---: | --- |
| skills | 85 | 141051 | UTF-8 bytes / 4 |
| tools | 16 | 9666 | UTF-8 bytes / 4 |
| commands | 7 | 3427 | UTF-8 bytes / 4 |
| agents | 5 | 3409 | UTF-8 bytes / 4 |
| tui | 5 | 88555 | UTF-8 bytes / 4 |

## Skills

| ID | Tier | Category | Est. tokens | Description |
| --- | --- | --- | ---: | --- |
| playbook | hub |  | 602 | Pick the right procedure for the shape of task in front of you, from twenty-five of them, and say which one you picked before starting it. Reach for it when a request is big enough |
| ripwire | hub |  | 6701 | Run the command instead of asserting it. Load it whenever a claim about the code has not been measured: you said nothing calls that, you want to know whether a change is really cov |
| spectre-mode | hub |  | 1831 | The hub skill for Spectre mode: ultra focus, assertive, and short, with the honest-gap contract, non-negotiable worktree rule, and routing through the Spectre skill catalog and too |
| architect | pull | design | 1424 | Settle the types, the signatures and the module shape on paper before a line of implementation exists, then fill the code in against that sketch and throw the sketch away when the  |
| arena | pull | design | 1294 | Put the same task to several models at once, read all of the answers, take the strongest as the base, and fold in the best of the rest. Reach for it when one attempt would lock in  |
| automate-me | pull | writing | 1301 | Draft a personal skill out of how the reader already works, so an agent follows their conventions without being asked each time. Reach for it when someone says automate me, or make |
| blast-radius | pull | verification | 1397 | Work out what a change breaks somewhere else before it lands, and prove the one fact it is safe because of by running the real code instead of writing it up. Reach for it when you  |
| bro | pull | writing | 204 | Restate your last message in plain words, the way one person explains something to another. Reach for it when a reply did not land: when you lost the thread, when a sentence carrie |
| canvas | pull | visual | 1559 | "Make me a page that shows this", "turn this idea into something I can open and come back to", "show me what that workflow would look like as a UI". Load it when the reader asks fo |
| create-verification-skill | pull | verification | 1368 | Build the proof a project is missing: a skill that starts the real app, uses a feature the way a user would, captures what happened, and tears down what it started. Reach for it wh |
| diagram | pull | visual | 1675 | "Chart this", "plot the numbers", "graph this data", "make me a diagram of how the values compare", "show me the shape of this distribution". Load it when the reader has data and w |
| effect-best-practices | pull | stack | 2718 | The Effect spelling that resolves against the `effect` version this repo pins, and the rule behind each decision. Reach for it while you are writing or reviewing `Effect` or `@effe |
| elysia-best-practices | pull | stack | 3239 | Reach for it while you are writing or changing an Elysia server: routes and handlers, TypeBox or Standard-Schema validation, guards and macros, auth, plugins (CORS, OpenAPI, static |
| figure-it-out | pull | design | 1352 | Write the playbook yourself when no bundled procedure fits, and run the task under it. Reach for it when the work is big enough that the sequence of steps is itself the hard part:  |
| how | pull | writing | 1476 | Explain a subsystem end to end and hand back something a senior engineer could work from: what triggers it, what the flow is, where the files are, and the things a newcomer would g |
| interrogate | pull | design | 1474 | Put one diff or one design in front of several reviewers on different models and let them try to break it, then sort what comes back into act on, consider, and noise. Reach for it  |
| maintain-verification-skill | pull | verification | 1402 | Correct a verification skill and its feature map that have drifted from the app, settling every claim with a live drive rather than a re-read. Reach for it on a periodic pass, or w |
| opencode-platform | pull | stack | 7489 | Read it before writing anything that runs inside OpenCode 2.4.5: a plugin `effect`, a `ctx.*` domain call, a session or tool hook, a `Tool.Info` registration, a command, agent, ski |
| playbook-authoring-a-skill | pull | playbook | 1321 | Write or cut down a SKILL.md without changing what it is for. Reach for it when a leaf has grown past the decision it was meant to inform, or when a procedure you have run three ti |
| playbook-autonomous-run | pull | playbook | 2251 | Drive one task to a checkable exit condition, as one goal that continues itself or as one short run at a time, with the condition written where the next run can read it. Reach for  |
| playbook-autopilot-full | pull | playbook | 1720 | Work a queue of pull requests, one owner per PR, from first commit to merged, with an independent check on every round before the merge. Reach for it when you have been handed the  |
| playbook-autopilot-stack | pull | playbook | 1671 | Build the queue and land none of it: one owner per pull request, one verification round each, and every verified PR appended to a single stacked base branch for a person to review  |
| playbook-babysit | pull | playbook | 2445 | Work a stack of pull requests up to merge-ready without landing any of them. Reach for it once a phase or a whole stack is already built and the user says babysit this, get it gree |
| playbook-brain | pull | playbook | 950 | The question is what the project already knows about itself, or a fact landed that the repo does not contain. Loads the brain for a recall, and records a gotcha, a decision or a le |
| playbook-bug-fix | pull | playbook | 1210 | Own a defect from the first reproduction to a commit carrying the failing run and the fix, ruling hypotheses out one at a time until one mechanism survives on runtime evidence. Rea |
| playbook-eval | pull | playbook | 1203 | Run a blinded comparison of two candidate skills and find out which one to keep. Reach for it when you have a rewritten skill or a changed description and the question is which var |
| playbook-feature | pull | playbook | 1154 | Own a new capability from the subsystem map to a shipped branch, settling the shape before code exists, then splitting the work and delegating the writing with a specific scope. Re |
| playbook-hillclimb | pull | playbook | 1350 | Drive one measurable thing toward a number, one change per measurement, keeping only what the measurement says is a win. Reach for it when a cost is high enough to keep paying for: |
| playbook-investigation | pull | playbook | 1149 | Answer a question about this repository without changing it: read the code, git and the pull request bodies, then come back with an explanation someone can act on, or a recommendat |
| playbook-multi-phase-plan | pull | playbook | 1429 | Write the plan for a change too big for one pull request, and stop there. Reach for it when the work spans several pull requests, has an order they must land in, or has an open que |
| playbook-opening-a-pr | pull | playbook | 1933 | Turn finished work into pull requests a reviewer can land: a worktree per branch, small ordered commits, a split on cohesion rather than line count, task-routed parallel preparatio |
| playbook-orchestrate | pull | playbook | 1967 | Run a programme that outlasts any single session: a migration across two hundred call sites, a pull request stack that has to stay green from the bottom up, a backlog you would oth |
| playbook-pause-safely | pull | playbook | 1436 | Stop work at a clean boundary and leave something a cold-start session can pick up: uncommitted edits as one `wip:` commit, and a written note carrying the intent, the state, and t |
| playbook-perf-issue | pull | playbook | 1255 | Own a measured slowdown from a baseline number to a second number, with every fix traced to the measurement that motivated it. Reach for it when something is too slow and the repor |
| playbook-prototype | pull | playbook | 1066 | Build the thing you are going to throw away, in order to make one decision, in a scratch directory outside the project with no tests and no abstractions. Reach for it when the deci |
| playbook-refactoring | pull | playbook | 1299 | Change the structure and hold the behaviour: capture the contract first, subtract before you add, move in steps that keep the contract whole, and revert anything that does not lowe |
| playbook-runtime-forensics | pull | playbook | 1084 | Find the cause of a live problem by instrumenting the running process, and hand back a cited diagnosis rather than a fix. Reach for it when the process is doing something wrong rig |
| playbook-session-pickup | pull | playbook | 1501 | Take over work another session left in flight: find the branch and the worktree, read what actually landed and what did not, and name the resume point without redoing any of it. Re |
| playbook-shipping | pull | playbook | 1490 | Land a stack of pull requests, one at a time, from the bottom up. Reach for it when the user says ship it, land the stack, or merge PR 412, and the stack is already merge-ready: ve |
| playbook-trace-forensics | pull | playbook | 1231 | Read a capture that already exists — a cpuprofile, a heap snapshot, a trace, a spindump — and reduce it to a cause with a file and a line behind it. Reach for it when something han |
| playbook-visual-parity | pull | playbook | 1163 | Move a component to a new implementation and prove it looks the same, by diffing screenshots against a baseline you captured first and never touched. Reach for it when the pixels a |
| playbook-worktree-init | pull | playbook | 778 | Open a fresh worktree for a unit of work, and move this session into it. Reach for it when a change needs its own directory and branch without touching the checkout everybody share |
| pr-canvas | pull | visual | 1466 | "Review PR 42 visually", "make me a page that walks through this pull request", "I just opened a PR, show it to me". Load it when the reader names a pull request, or an explicit lo |
| show-me-your-work | pull | design | 1122 | Keep a decision trail a person can check later: one tab separated row per decision, carrying the reason, a pointer as evidence, and the outcome. Reach for it when the work runs lon |
| solidjs-best-practices | pull | stack | 3532 | Reach for it while writing, reviewing or migrating SolidJS code: a signal or memo that does not update, a prop that freezes, an effect that fetches or writes state, a store setter  |
| swarm | pull | design | 1068 | Put work out to several workers at once and come back with one report. Reach for it when the job splits into pieces that do not need each other: coverage across slices, a race wher |
| tdd | pull | verification | 1260 | Make the bug executable as a failing test before you touch the code, then fix it and watch it go green. Reach for it when a defect has a cheap local test target and you would other |
| teach | pull | writing | 985 | Explain a change or a subsystem until the person could have reasoned their way to it, rather than until they hold a summary of it, and change nothing while you do it. Reach for it  |
| technical-writing | pull | writing | 1513 | Take a document to a tired engineer on the first read: pick the mode it belongs to, address the reader, load one idea per sentence, and leave nothing open to two readings. Reach fo |
| typescript-best-practices | pull | stack | 1820 | The working TypeScript for the type discipline: a discriminant union, a branded primitive, `unknown` at the edge, a schema instead of a hand-rolled guard, the narrowing order, `sat |
| why | pull | writing | 1449 | Recover the reason a piece of code is shaped the way it is, from the commit history, and say plainly when the history does not contain the answer. Reach for it when you are about t |
| worktree-cleanup | pull | playbook | 1413 | Reclaim disk from abandoned worktrees without losing work. Reach for it when `git worktree list` is longer than the work in it: a merged branch still holding a directory, a stack t |
| code-hygiene | push | leaf | 1317 | The hygiene pass for comments in code, and it runs the sicko subagent to judge them. Spawns sicko to report deletable comments, vetoes what it got wrong, then fixes the survivors a |
| communication | push | communication | 2712 | The answer is right and the message is not, because it is too long, too padded, or shaped wrong. Load it when the reader says it is too long or too much, when they ask for just the |
| grammar | push | leaf | 5371 | The ASD-STE100 rules for how the text reads, plus the tells the standard does not cover. Load it when the writing is wrong and you cannot say which part is wrong: a sentence too lo |
| look-first | push | leaf | 262 | Where to look first in code you have not read yet. Load it when you are landing cold — a new repo, a subsystem someone else owns, a bug in a file you have never opened — and need t |
| model-router | push | leaf | 3557 | Read a task, then pick a model for it from the models spectre.json allows and spawn a subagent on that. Load this before any subagent call, so the model string comes from the check |
| principle-attack-the-premise | push | leaf | 1521 | Stop tuning fixes that share one failed belief. Load it when two or more fixes built on the same premise fail the same gate, when you are about to start the third attempt at a fail |
| principle-boundary-discipline | push | leaf | 732 | Validate where data enters the system and nowhere else: CLI arguments, config files, environment variables, request bodies and headers, file and socket reads, database rows, extern |
| principle-build-the-lever | push | leaf | 1433 | Load it when the work touches more than a couple of sites, when twelve modules carry the same bug, when you have to change the same call across thirty places, when you will run the |
| principle-encode-lessons-in-structure | push | leaf | 1515 | Load it the second time you write the same instruction, the second time the same mistake comes back, or the second time a review comment repeats one you already gave. The same warn |
| principle-evidence | push | leaf | 686 | A check you have never seen fail proves nothing, so make it fail on purpose before you trust it. Load it when you write a test, a linter rule, a benchmark, or a scanner, and before |
| principle-exhaust-the-design-space | push | leaf | 1524 | Load it when nobody has built this before: no precedent in the codebase, nothing here does it yet, and a wrong choice costs more than a second try. Do not settle for the first desi |
| principle-experience-first | push | leaf | 1606 | When convenience and delight conflict, choose delight and ship fewer polished features. Load it when you are tempted to add one more flag, option, mode, or setting instead of decid |
| principle-fix-root-causes | push | leaf | 1714 | Trace every symptom to its root cause and fix it there, never with a guard or a workaround. Load it when you hold a candidate patch and must decide whether it ends the cause or onl |
| principle-foundational-thinking | push | leaf | 1833 | Get the data structures and the scaffold right first, so everything downstream turns obvious and more than one future stays cheap. Load it at the start of multi-phase work, before  |
| principle-guard-the-context-window | push | leaf | 252 | The session cannot hold it all, so spend the context on purpose. Load it when the material is too big to hold at once: a file or a log with thousands of lines, a list of files too  |
| principle-hygiene | push | leaf | 659 | You are inside code you are editing anyway, and something in it does not earn its place. Load it when you are already in a file and you notice a function nobody calls, an unused ex |
| principle-laziness-protocol | push | leaf | 2525 | Make the code easy to follow, and refuse to add to it. Load it when something is hard to follow, impossible to trace, or a pain to read, when the readme is stale, when you are aske |
| principle-make-operations-idempotent | push | leaf | 710 | State-mutating operations must converge: the end state is a function of the desired state and what already exists, not of how many times the operation has run. Load it when you wri |
| principle-make-states-unrepresentable | push | leaf | 1548 | Two fields that only make sense together should be one value, not two. Load it when you are adding a boolean, an optional field, or a flag next to another field, like an isActive f |
| principle-migrate-callers-then-delete-legacy-apis | push | leaf | 1376 | A new internal API replaces the old one, and no commit in between leaves a tree where nobody can say which path is live. Load it when you add something that supersedes something th |
| principle-minimize-reader-load | push | leaf | 1760 | Maintainability is reader load on two independent axes: hops to trace and state to hold. Cut both. Load it when code is hard to follow, when you cannot answer where a value comes f |
| principle-model-the-domain | push | leaf | 1651 | Encode what the code is about in a structure instead of scattering it across conditionals. Load it when a new case arrives as one more branch on an if/else chain, when the same fla |
| principle-never-block-on-the-human | push | leaf | 1617 | Proceed on reversible work and present the result; ask only when the action cannot be undone. Load it when you are tempted to ask whether to continue, which approach to take among  |
| principle-outcome-oriented-execution | push | leaf | 1111 | A plan that spans commits converges on one state, and every commit is measured against it. The question is what the finished state looks like and how you know you are done. Load it |
| principle-prove-it-works | push | leaf | 1499 | Verify every output against the real artifact directly, never against a proxy, a self-report, or a successful compile. Load it before you say a thing works: when the tests pass but |
| principle-redesign-from-first-principles | push | leaf | 1615 | Integrate a new requirement by redesigning as though it had been foundational from day one, rather than bolting it on beside what exists. Load it when a requirement arrives that th |
| principle-separate-before-serializing-shared-state | push | leaf | 1637 | Stop reaching for locks and ordering the moment two writers share one target. Load it when you are about to add a lock, a queue, a retry, or coordination around shared mutable stat |
| principle-sequence-verifiable-units | push | leaf | 1659 | Cut work into small units that each end in a check. Load it when a task has more than one step, several steps you want to cut into pieces, three half finished changes and a failing |
| principle-subtract-before-you-add | push | leaf | 1530 | About to add code, and the ground you are adding it to already carries what it does not need. Load it at the start of any addition, before you write the new code: when the module y |
| principle-test-behavior-not-implementation | push | leaf | 1363 | A test calls the code the way its callers do and asserts a literal value, so it fails when the code is wrong rather than when the code changed shape. Load it when you write, edit,  |
| principle-test-for-truth | push | leaf | 1380 | Name the defect each test catches, say what the suite costs, and never edit a test to reach a green run. Load it when a suite is green and nobody can say what it covers, when someb |
| principle-type-system-discipline | push | leaf | 2060 | Let the checker prove what tests can only sample. Load it when a string is sometimes an id and sometimes a name, when a config object's fields agree only by convention, when a new  |
| principle-verification | push | leaf | 1126 | Did you actually run it? Can I push this yet? Did the tests actually run? Is the typecheck passing? Load it before you say done, before you say it is safe to push or ship, before y |

## Tools

| ID | Namespace | Code Mode | Est. tokens | Description |
| --- | --- | --- | ---: | --- |
| comments | spectre | false | 99 | Scan source files and directories to inventory code comments, docblocks, and lint or type suppressions.
Lexically extracts //, /* */, and # comments without failing on mid-edit syn |
| solidjs | spectre | false | 87 | Detect whether a project runs Solid 1 or Solid 2 and SolidStart, and audit JSX reactivity and API anti-patterns.
Use action "detect" to inspect package manifests, lockfiles, Vite p |
| canvas | spectre | true | 133 | Publish or update visual HTML pages, Mermaid diagrams, Markdown reports, dashboards, brain graphs, and PR reviews.
Use action "diff" to parse a pull request or local diff into revi |
| search | spectre | false | 3142 |  |
| ripwire | spectre | true | 4296 |  |
| pr | spectre | true | 875 |  |
| worktrees | spectre | true | 100 | List, open, and remove git worktrees for isolated feature branches, session directory moves, and safe cleanup.
Default action "list" classifies worktrees into hold-wip, hold-unpush |
| history | spectre | false | 100 | Read a file's git commit history, line blame, diff pickaxe origin, and authorship to explain why code exists.
Returns commits with full message bodies, file creation commit (introd |
| brain | spectre | true | 129 | Query and record persistent project memory for architecture decisions, gotchas, lessons, constraints, and features.
Stores immutable markdown notes under .spectre/brain/neurons and |
| skills | spectre | false | 119 | Search, list, and inspect registered Spectre skills across push principles, playbooks, hubs, and pull workflows.
Ranks all 85 skill definitions by BM25 over ids, triggers, summarie |
| papercuts | spectre | true | 108 | Log cross-project Spectre friction reports (papercuts), query known workarounds, and resolve grouped defects.
Use action=query before retrying when a Spectre skill, tool, flag, age |
| routing | spectre | true | 97 | Resolve subagent model selection from spectre.json profiles, effort rungs, allowlist priority, and task judging.
Returns each profile's resolved provider/model#rung ref, agent, cos |
| stack | spectre | false | 88 | Evaluate stacked pull requests to determine merge order, ready PRs, CI status, and the highest-priority blocker.
Inspects open PRs via gh and returns stack status "clear" (with bot |
| nocturna | spectre | true | 91 | Collect, inspect, and watermark past OpenCode sessions for Nocturna audits over a rolling lookback window.
Uses ctx.session to digest root and subagent token spend, tool errors, re |
| prose | spectre | false | 99 | Check Markdown prose against ASD-STE100 Simplified Technical English grammar rules and approved-word dictionaries.
Reports hard violations (semicolons, phrasal verbs, nominalizatio |
| goal | spectre | true | 103 | Arm or inspect the session /goal autonomous loop contract, exit predicate, verification check, and run ledger.
Use action "arm" from a feature worktree in a root session to validat |

## Commands

| ID | Est. tokens | Description |
| --- | ---: | --- |
| wt | 216 | open a worktree for a named unit of work, and move this session into it |
| babysit | 839 | drive a pull-request stack to merge-ready under the built-in goal loop |
| drive | 927 | drive one task to its exit predicate under the built-in goal loop |
| brain | 248 | publish or update the canonical Brain connectome canvas for .spectre/brain |
| effect-align | 688 | re-align effect-best-practices with the installed Effect version |
| session-dag | 142 | publish or update an interactive DAG canvas for the current or named session |
| pr | 367 | open a pull request for this branch |

## Agents

| ID | Mode | Est. tokens | Description |
| --- | --- | ---: | --- |
| spectre | all | 173 | Operates in Spectre mode, and is the agent model routing spawns. Use it to turn the mode on, or when a routed task should run under it. |
| mnemonic | subagent | 507 | Curates this project's brain at `.spectre/brain`: seeds, reconciles and prunes neurons and synapses over a scan no asking session can afford. Spawn it to hand off a sweep; a session asserts and relates, mnemonic curates. |
| sicko | subagent | 583 | A deranged comment-hater that savors deletion and condemns workaround code. |
| nocturna | subagent | 1709 | Audits past OpenCode sessions and the Spectre codebase over a rolling 7-day window via OpenCode session and storage APIs, skipping already-analyzed sessions unless resumed. Read-only by default. |
| operator | subagent | 437 | Focused Spectre execution subagent for mechanical, search, and worker profiles without hub bootstrap overhead. |

## TUI features

| ID | Files | Est. tokens |
| --- | ---: | ---: |
| artifacts | 4 | 26127 |
| tools | 4 | 2439 |
| subagents | 5 | 7595 |
| savings | 4 | 5662 |
| routing | 6 | 46732 |

## Hook domains

| Domain | References | First sites |
| --- | ---: | --- |
| agent | 1 | agents/index.ts:yield* ctx.agent.transform((editor) => { |
| app | 1 | index.ts:version: ctx.app.version, |
| command | 1 | commands/index.ts:yield* ctx.command.transform((editor) => { |
| location | 6 | tools/index.ts:const configured = yield* load(ctx.location.directory); |
| skill | 1 | skills/index.ts:yield* ctx.skill.transform((editor) => { |
| tool | 1 | tools/index.ts:yield* ctx.tool.transform((editor) => { |

## API dependencies by feature

| Feature | ctx domains | OpenCode imports |
| --- | --- | --- |
| skill:playbook |  | @opencode/plugin/effect |
| skill:ripwire |  | @opencode/plugin/effect |
| skill:spectre-mode |  | @opencode/plugin/effect |
| skill:architect |  | @opencode/plugin/effect |
| skill:arena |  | @opencode/plugin/effect |
| skill:automate-me |  | @opencode/plugin/effect |
| skill:blast-radius |  | @opencode/plugin/effect |
| skill:bro |  | @opencode/plugin/effect |
| skill:canvas |  | @opencode/plugin/effect |
| skill:create-verification-skill |  | @opencode/plugin/effect |
| skill:diagram |  | @opencode/plugin/effect |
| skill:effect-best-practices | event, location, session | @opencode/plugin/effect, @opencode/schema/instruction-entry, @opencode/schema/schema, effect |
| skill:elysia-best-practices |  | @opencode/plugin/effect |
| skill:figure-it-out |  | @opencode/plugin/effect |
| skill:how |  | @opencode/plugin/effect |
| skill:interrogate |  | @opencode/plugin/effect |
| skill:maintain-verification-skill |  | @opencode/plugin/effect |
| skill:opencode-platform | app, event, experimental, location, rpc, session, shell, tool | @opencode/plugin/effect, effect |
| skill:playbook-authoring-a-skill |  | @opencode/plugin/effect |
| skill:playbook-autonomous-run |  | @opencode/plugin/effect |
| skill:playbook-autopilot-full |  | @opencode/plugin/effect |
| skill:playbook-autopilot-stack |  | @opencode/plugin/effect |
| skill:playbook-babysit |  | @opencode/plugin/effect |
| skill:playbook-brain |  | @opencode/plugin/effect |
| skill:playbook-bug-fix |  | @opencode/plugin/effect |
| skill:playbook-eval |  | @opencode/plugin/effect |
| skill:playbook-feature |  | @opencode/plugin/effect |
| skill:playbook-hillclimb |  | @opencode/plugin/effect |
| skill:playbook-investigation |  | @opencode/plugin/effect |
| skill:playbook-multi-phase-plan |  | @opencode/plugin/effect |
| skill:playbook-opening-a-pr |  | @opencode/plugin/effect |
| skill:playbook-orchestrate |  | @opencode/plugin/effect |
| skill:playbook-pause-safely |  | @opencode/plugin/effect |
| skill:playbook-perf-issue |  | @opencode/plugin/effect |
| skill:playbook-prototype |  | @opencode/plugin/effect |
| skill:playbook-refactoring |  | @opencode/plugin/effect |
| skill:playbook-runtime-forensics |  | @opencode/plugin/effect |
| skill:playbook-session-pickup |  | @opencode/plugin/effect |
| skill:playbook-shipping |  | @opencode/plugin/effect |
| skill:playbook-trace-forensics |  | @opencode/plugin/effect |
| skill:playbook-visual-parity |  | @opencode/plugin/effect |
| skill:playbook-worktree-init |  | @opencode/plugin/effect |
| skill:pr-canvas |  | @opencode/plugin/effect |
| skill:show-me-your-work |  | @opencode/plugin/effect |
| skill:solidjs-best-practices |  | @opencode/plugin/effect, effect, solid-js |
| skill:swarm |  | @opencode/plugin/effect |
| skill:tdd |  | @opencode/plugin/effect |
| skill:teach |  | @opencode/plugin/effect |
| skill:technical-writing |  | @opencode/plugin/effect |
| skill:typescript-best-practices |  | @opencode/plugin/effect |
| skill:why |  | @opencode/plugin/effect |
| skill:worktree-cleanup |  | @opencode/plugin/effect |
| skill:code-hygiene |  | @opencode/plugin/effect |
| skill:communication |  | @opencode/plugin/effect |
| skill:grammar |  | @opencode/plugin/effect |
| skill:look-first |  | @opencode/plugin/effect |
| skill:model-router |  | @opencode/plugin/effect |
| skill:principle-attack-the-premise |  | @opencode/plugin/effect |
| skill:principle-boundary-discipline |  | @opencode/plugin/effect |
| skill:principle-build-the-lever |  | @opencode/plugin/effect |
| skill:principle-encode-lessons-in-structure |  | @opencode/plugin/effect |
| skill:principle-evidence |  | @opencode/plugin/effect |
| skill:principle-exhaust-the-design-space |  | @opencode/plugin/effect |
| skill:principle-experience-first |  | @opencode/plugin/effect |
| skill:principle-fix-root-causes |  | @opencode/plugin/effect |
| skill:principle-foundational-thinking |  | @opencode/plugin/effect |
| skill:principle-guard-the-context-window |  | @opencode/plugin/effect |
| skill:principle-hygiene |  | @opencode/plugin/effect |
| skill:principle-laziness-protocol |  | @opencode/plugin/effect |
| skill:principle-make-operations-idempotent |  | @opencode/plugin/effect |
| skill:principle-make-states-unrepresentable |  | @opencode/plugin/effect |
| skill:principle-migrate-callers-then-delete-legacy-apis |  | @opencode/plugin/effect |
| skill:principle-minimize-reader-load |  | @opencode/plugin/effect |
| skill:principle-model-the-domain |  | @opencode/plugin/effect |
| skill:principle-never-block-on-the-human |  | @opencode/plugin/effect |
| skill:principle-outcome-oriented-execution |  | @opencode/plugin/effect |
| skill:principle-prove-it-works |  | @opencode/plugin/effect |
| skill:principle-redesign-from-first-principles |  | @opencode/plugin/effect |
| skill:principle-separate-before-serializing-shared-state |  | @opencode/plugin/effect |
| skill:principle-sequence-verifiable-units |  | @opencode/plugin/effect |
| skill:principle-subtract-before-you-add |  | @opencode/plugin/effect |
| skill:principle-test-behavior-not-implementation |  | @opencode/plugin/effect |
| skill:principle-test-for-truth |  | @opencode/plugin/effect |
| skill:principle-type-system-discipline |  | @opencode/plugin/effect |
| skill:principle-verification |  | @opencode/plugin/effect |
| tool:comments |  | @opencode/plugin/effect, @opencode/schema/schema, effect |
| tool:solidjs |  | @opencode/plugin/effect, @opencode/schema/schema, effect |
| tool:canvas | location, permission, session, tool | @opencode/plugin/effect, @opencode/schema/schema, effect |
| tool:search | location, permission, session, storage, tool | @opencode/plugin/effect, @opencode/schema/instruction-entry, @opencode/schema/session, @opencode/schema/session-message, effect |
| tool:ripwire | location, permission, session, storage, tool | @opencode/plugin/effect, @opencode/schema/instruction-entry, @opencode/schema/session, @opencode/schema/session-message, effect |
| tool:pr | location, session | @opencode/plugin/effect, effect |
| tool:worktrees | location, rpc, session, tool, worktree | @opencode/plugin/effect, @opencode/schema/goal, @opencode/schema/schema, @opencode/schema/session, effect |
| tool:history |  | @opencode/plugin/effect, effect |
| tool:brain | location, session | @opencode/plugin/effect, @opencode/schema/instruction-entry, @opencode/schema/prompt-input, @opencode/schema/schema, effect |
| tool:skills |  | @opencode/plugin/effect, effect |
| tool:papercuts | app, location, storage | @opencode/plugin/effect, effect |
| tool:routing | experimental, location, model, session, tool | @opencode/plugin/effect, @opencode/schema/instruction-entry, @opencode/schema/session, effect |
| tool:stack |  | @opencode/plugin/effect, effect |
| tool:nocturna | agent, event, location, permission, session, skill, storage, tool | @opencode/plugin/effect, @opencode/schema/session, @opencode/schema/session-message, effect |
| tool:prose |  | @opencode/plugin/effect, @opencode/schema/schema, effect |
| tool:goal | rpc, session | @opencode/plugin/effect, @opencode/schema/goal, @opencode/schema/session, effect |
| command:wt |  | @opencode/plugin/effect |
| command:babysit |  | @opencode/plugin/effect |
| command:drive |  | @opencode/plugin/effect |
| command:brain |  | @opencode/plugin/effect, effect |
| command:effect-align |  | @opencode/plugin/effect |
| command:session-dag |  | @opencode/plugin/effect |
| command:pr |  | @opencode/plugin/effect |
| agent:spectre |  | @opencode/plugin/effect |
| agent:mnemonic |  | @opencode/plugin/effect |
| agent:sicko |  | @opencode/plugin/effect |
| agent:nocturna | event, permission, rpc, session, shell, storage, tool | @opencode/plugin/effect |
| agent:operator |  | @opencode/plugin/effect |
| tui:artifacts |  | @opencode/client, @opencode/plugin/tui/context, effect |
| tui:tools |  | @opencode/client, @opencode/plugin/tui, @opentui/solid, solid-js |
| tui:subagents |  | @opencode/client, @opencode/plugin/effect, @opencode/plugin/tui, @opentui/solid, effect, solid-js |
| tui:savings |  | @opencode/client, @opencode/plugin/tui, @opentui/solid, solid-js |
| tui:routing |  | @opencode/client, @opencode/plugin/effect, @opencode/plugin/tui, @opencode/plugin/tui/context, @opencode/theme/tui, @opentui/core, @opentui/solid, effect, solid-js |
