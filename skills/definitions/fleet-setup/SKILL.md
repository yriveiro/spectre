# Fleet setup

Configure one repository fleet profile and render its role agents. The configuration lives in `.spectre/fleet.jsonc`. The rendered agents live in `.opencode/agents/`. The local board uses `.spectre/fleet/`. The workflow uses no network service.

## Start

1. Ground
2. Grill
3. Confirm
4. Write
5. Validate
6. Render
7. Hand over

## Phase A: Ground

Inspect the repository before asking anything. Read `AGENTS.md`, `README.md`, manifests, existing `.spectre/fleet.jsonc`, and existing `.opencode/agents/`. Run `tools.spectre.fleet({ action: "validate", target: "all" })` when a profile already exists. State what you inferred so the user corrects facts instead of repeating them.

## Phase B: Grill

Ask one decision at a time. Never ask for a fact the repository already proves. Never accept an adjective as expertise.

Ask for:
- project paths the fleet must treat as source and test roots
- verification command names and exact one-line commands
- toolchain name, exact version pin, and probe command
- board backend (default `local` and the only first-slice option)
- for each role in the profile, its exact skill ids with one-line reasons and its source paths with one-line reasons

For a `github` backend, load `github-projects` before you map initiatives, epics, and tasks to issues.

When an answer is vague, ask for one concrete failure or decision that the role owns. Turn that answer into the expertise line. Use `tools.spectre.skills` to confirm exact skill ids. Never invent an id.

Role prompts to cover:
- `fleet-manager`: coordination skills and board sources
- `technical-product-owner`: product outcomes, acceptance, and priority sources
- `software-architect`: architecture methods and technical sources
- `engineer-worker`: stack guide, testing guide, and feature/test/config implementation sources
- `engineer-refactor`: refactoring guide, blast-radius tools, and structural migration sources
- `security-blue`: threat model, trust boundary, and policy sources
- `security-red`: adversarial test and retest sources

## Phase C: Confirm

Show the complete candidate `.spectre/fleet.jsonc` and a short per-role summary. Ask for one confirmation before writing. If the user wants changes, return to Phase B for only the disputed field.

## Phase D: Write

Write the complete file with the normal file edit tool. Never write a partial profile. Preserve the exact seven role keys. Do not edit `.opencode/agents/*.md` by hand.

## Phase E: Validate

Call `tools.spectre.fleet({ action: "validate", target: "profile" })`. Report every returned problem. Fix the profile with the user and call it again. Do not continue while the profile is invalid. Do not reinterpret or override a tool problem.

## Phase F: Render

Call `tools.spectre.fleet({ action: "render" })`. Report the seven role paths and which files changed. If the tool rejects the render, read the problems and stop. Do not retry the same invalid input.

## Phase G: Hand over

Call `tools.spectre.fleet({ action: "validate", target: "all" })`. Report the layout, board state, rendered agents, and any remaining problems. Tell the user to commit `.spectre/fleet.jsonc` and the seven rendered agent files. Do not commit unless the user asks.
