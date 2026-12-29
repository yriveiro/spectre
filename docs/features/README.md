# Feature catalog

Every feature Spectre supports, one row per documentation page. A page states
what the feature does, how it meets OpenCode, its contract, and its measured
gaps. The pages follow [the documentation contract](../TEMPLATE.md).

## Read the layers, not the whole set

1. **Start with the platform.** These pages explain how Spectre registers with
   OpenCode. Every capability page assumes them.
2. **Then the capability you need.** Each page stands alone inside the
   platform contract.
3. **Then the runtime pages** when you change a pin, a hook, or the eval.

## Platform

| Feature | Status | In one line |
| --- | --- | --- |
| [Plugin entrypoint and registration order](./plugin-entrypoint.md) | built | Register Spectre's agents, skills, tools, and commands from one `Plugin.define` effect. |
| [Agent registry surface](./agent-registry.md) | built | Declare seven OpenCode agents in TypeScript and apply shared permission rules to each. |
| [Command registry and `promptCommand`](./commands.md) | built | Register seven prompt-backed slash commands that append typed text to a `prompt.md` body. |
| [Skill registration, tier model, and preload](./skills-system.md) | built | Registers 99 Spectre skills with OpenCode, pushes 34 trigger lines into the Spectre agent prompt, and attaches bounded workspace preloads. |
| [BM25 lookup tool for skill discovery](./skill-catalog.md) | built | Routes, ranks, lists, and previews the 99 Spectre skills through the `tools.spectre.skills` BM25 lookup tool. |
| [Tool registration, the editor, and the Code Mode option matrix](./tools-system.md) | built | Register 21 tools through `ctx.tool.transform` into one `spectre` namespace, none pinned. |
| [The TUI](./tui.md) | built | Registers `spectre.ui`, the shared blade engine, and the routing, savings, subagents, tools, and artifact surfaces. |

## Capabilities

| Feature | Status | In one line |
| --- | --- | --- |
| [Model routing resolver and subagent guard](./model-routing.md) | built | Resolve a subagent model from `spectre.json` profiles, effort rungs, allowlist order, and an optional judge. |
| [spectre_search, the ripwire tool, and the landing gates](./ripwire-search.md) | built | Answer code questions through ripwire, reroute ripgrep code searches, and gate landings on a measured delta. |
| [Git worktrees, session moves, and safe removal](./worktrees.md) | built | List, open, and safely remove git worktrees, moving the calling session into or out of each one. |
| [Pull request composition and stack merge order](./pr-and-stacks.md) | built | Compose, lint, commit, push, and open a pull request, and rank a stack's merge order. |
| [Project memory (`.spectre/brain`)](./brain.md) | built | Record and recall immutable claims, typed edges, and git evidence under `.spectre/brain`. |
| [HTML, report, diagram, dashboard, PR, brain, session, nocturna artifacts](./canvas.md) | built | Publish, update, and patch HTML artifacts, diagrams, dashboards, and PR reviews. |
| [Host `/goal` loop contract and run ledger](./goal.md) | built | Arm and inspect the host /goal loop with a typed predicate, check, and `.spectre/run.md` ledger. |
| [File commit history, blame, pickaxe, ownership](./history.md) | built | Read a file's commits, blame, pickaxe origin, and ownership without writing state. |
| [Rolling session audit and storage watermarks](./nocturna.md) | built | Collect and watermark rolling session audits with skill telemetry and papercut rollup. |
| [Cross-project friction log and workarounds](./papercuts.md) | built | Log, query, and resolve cross-project Spectre friction groups with deduplication. |
| [ASD-STE100 prose and dictionary check](./prose.md) | built | Check Markdown prose against ASD-STE100 rules, with optional dictionary word rulings. |
| [Comment and suppression inventory](./comments.md) | built | Inventory comments, docblocks, and lint or type suppressions in source files and directories. |
| [Solid version detection and reactivity audit](./solidjs.md) | built | Detect Solid 1 or Solid 2 and SolidStart, then audit Solid source for version mixing and mistakes. |
| [Workspace stack resolution](./stack-profile.md) | built | Map the touched files to stack skills, principles, and oracles for the issue playbook. |
| [Local-first fleet board and role agents](./fleet.md) | partial | Validate a fleet profile, local board, quality, and readiness, and render role agents. |
| [Delegation to subagents](./delegation.md) | built | Delegate bounded work to operator subagents under the routing allowlist, with drift nudges and a typed escalation contract. |

## Runtime

| Feature | Status | In one line |
| --- | --- | --- |
| [Config discovery, merge, and validation](./configuration.md) | built | Loads spectre.json or spectre.jsonc from global and project directories, merges both, and validates on the call that needs it. |
| [Every hook registered from tools/index.ts and skills/index.ts](./lifecycle-hooks.md) | built | Attaches session and tool hooks for routing, search, brain, preloads, principle triggers, nocturna, session return, and the watcher, each gated on identity. |
| [Skill, routing, delegation, and ablation measurement](./eval-harness.md) | built | Boots a real opencode serve to score skill activation, profile routing, resume, delegation, and ablation against fixed corpora. |
| [OpenCode and effect pins, runtime redirect, bump gates](./version-contract.md) | built | Pins every @opencode package and effect exactly, hands effect to the host runtime, and fails a bump in the test suite and in typecheck. |

## What the status means

- **built**: the source ships, tests cover it, and the page carries a probe.
- **partial**: the source ships with a stated limit, and the page names it.
- **reserved**: a design exists and no code ships.

## Related

- [Architecture](../ARCHITECTURE.md) is the contract that measures every page.
- [Documentation contract](../TEMPLATE.md) is the shape every page follows.
- [Design notes](../../features) record the decisions behind features that are still in progress.
