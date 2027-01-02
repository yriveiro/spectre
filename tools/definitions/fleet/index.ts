import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Input, Output } from "./contract";
import { executeFleet } from "./service";

const DESCRIPTION = `Manage the local-first agent fleet board and rendered role agents.
Validate the repository profile and local initiative, epic, and task files. Resolve effective quality from inherited skill blocks, compute readiness from dependencies and state, query items, roll up per-initiative dashboard progress with ready, blocked, and stalled tasks, add, edit, claim, release, or complete board items, and render deterministic specialist role agents into .opencode/agents. Each result names deterministic problems instead of guessing.`;

export function fleet(ctx: Plugin.Context): Tool.Info<typeof Input, typeof Output> {
  const execute = (input: typeof Input.Type, toolContext: Tool.Context) =>
    executeFleet(ctx, input, toolContext);
  const info: Tool.Info<typeof Input, typeof Output> = {
    name: "fleet",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: { namespace: "spectre", codemode: true, permission: "fleet" },
    execute,
  };
  return info;
}

export { Input, Output } from "./contract";
