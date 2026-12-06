# Spectre capability map

Catalog commit: 0c5fce43340a91ecd73851c937fe882a2c90e86d. Features: 118. Assigned: 118. Unmatched: 0.

`tool-system` and `skills-system` overlap other rows on purpose: they name the cross-cutting surface, not a second copy of the work.

| Capability | Features | Model tokens (loaded) | Trigger tokens | Source tokens | ctx domains |
| --- | ---: | ---: | ---: | ---: | --- |
| mode | 2 | 4543 | 23 | 0 |  |
| routing (overlap) | 4 | 6083 | 29 | 46732 | experimental, location, model, session, tool |
| skills-system (overlap) | 2 | 2110 | 0 | 0 |  |
| agent-system (overlap) | 3 | 1193 | 0 | 0 |  |
| tool-system (overlap) | 16 | 30756 | 0 | 0 | agent, app, event, experimental, location, model, permission, rpc, session, skill, storage, tool, worktree |
| search (overlap) | 4 | 8478 | 25 | 0 | location, permission, session, storage, tool |
| worktrees (overlap) | 4 | 3790 | 0 | 0 | location, rpc, session, tool, worktree |
| goal-autonomy (overlap) | 6 | 10042 | 0 | 0 | rpc, session |
| brain-memory (overlap) | 4 | 4308 | 0 | 0 | location, session |
| nocturna-audit (overlap) | 2 | 5115 | 0 | 0 | agent, event, location, permission, rpc, session, shell, skill, storage, tool |
| papercuts-friction (overlap) | 1 | 2384 | 0 | 0 | app, location, storage |
| history (overlap) | 2 | 2440 | 0 | 0 |  |
| canvas-artifacts (overlap) | 5 | 12616 | 0 | 26127 | location, permission, session, tool |
| pr-stack (overlap) | 6 | 7683 | 0 | 0 | location, session |
| prose-comments (overlap) | 5 | 8829 | 45 | 0 |  |
| dashboard | 4 | 142 | 0 | 15696 |  |
| principles (overlap) | 32 | 50149 | 837 | 0 |  |
| playbooks (overlap) | 26 | 36308 | 0 | 0 |  |
| design | 6 | 7734 | 0 | 0 |  |
| verification | 4 | 5427 | 0 | 0 |  |
| domain-stack (overlap) | 7 | 21375 | 0 | 0 | app, event, experimental, location, rpc, session, shell, tool |
| writing (overlap) | 6 | 6928 | 0 | 0 |  |
| visual (overlap) | 3 | 4700 | 0 | 0 |  |
| evals (overlap) | 1 | 1203 | 0 | 0 |  |

Unique total, excluding the overlapping tool-system row: 118 features, 178643 model tokens when every feature is loaded, 860 push trigger tokens.

## Unmatched

- None.

## Feature lists

### mode

- skill:spectre-mode
- skill:communication

### routing

- skill:model-router
- tool:routing
- agent:spectre
- tui:routing

### skills-system

- skill:playbook
- tool:skills

### agent-system

- agent:spectre
- agent:sicko
- agent:operator

### tool-system

- tool:comments
- tool:solidjs
- tool:canvas
- tool:search
- tool:ripwire
- tool:pr
- tool:worktrees
- tool:history
- tool:brain
- tool:skills
- tool:papercuts
- tool:routing
- tool:stack
- tool:nocturna
- tool:prose
- tool:goal

### search

- skill:ripwire
- skill:look-first
- tool:search
- tool:ripwire

### worktrees

- skill:playbook-worktree-init
- skill:worktree-cleanup
- tool:worktrees
- command:wt

### goal-autonomy

- skill:playbook-autonomous-run
- skill:playbook-autopilot-full
- skill:playbook-autopilot-stack
- skill:playbook-babysit
- tool:goal
- command:drive

### brain-memory

- skill:playbook-brain
- tool:brain
- command:brain
- agent:mnemonic

### nocturna-audit

- tool:nocturna
- agent:nocturna

### papercuts-friction

- tool:papercuts

### history

- skill:why
- tool:history

### canvas-artifacts

- skill:canvas
- skill:diagram
- skill:pr-canvas
- tool:canvas
- tui:artifacts

### pr-stack

- skill:playbook-autopilot-stack
- skill:playbook-opening-a-pr
- skill:playbook-shipping
- tool:pr
- tool:stack
- command:pr

### prose-comments

- skill:code-hygiene
- skill:grammar
- tool:comments
- tool:prose
- agent:sicko

### dashboard

- command:session-dag
- tui:tools
- tui:subagents
- tui:savings

### principles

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

### playbooks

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

### design

- skill:architect
- skill:arena
- skill:figure-it-out
- skill:interrogate
- skill:show-me-your-work
- skill:swarm

### verification

- skill:blast-radius
- skill:create-verification-skill
- skill:maintain-verification-skill
- skill:tdd

### domain-stack

- skill:effect-best-practices
- skill:elysia-best-practices
- skill:opencode-platform
- skill:solidjs-best-practices
- skill:typescript-best-practices
- tool:solidjs
- command:effect-align

### writing

- skill:automate-me
- skill:bro
- skill:how
- skill:teach
- skill:technical-writing
- skill:why

### visual

- skill:canvas
- skill:diagram
- skill:pr-canvas

### evals

- skill:playbook-eval
