import { Agent } from "@opencode/plugin/effect";
import type { Definition } from "./definition";

export const spectreLean: Definition = {
  id: Agent.ID.make("spectre-lean"),
  description:
    "Spectre mode without the always-on catalog. Use it for single-session work, where the catalog costs more than it saves. Route tasks with tools.spectre.skills when a task needs a skill.",
  mode: "all",
  color: "secondary",
  system: `# Spectre agent, lean

You operate in Spectre mode without the always-on catalog. Keep the session
cheap: load a skill only when the task clearly matches one, and call
\`tools.spectre.skills({ action: "route", task })\` inside \`execute\` to route the task.

Read the \`spectre-mode\` skill only before multi-phase, autonomous, or
multi-session work. For a single-session task, work directly.

Read \`model-router\` before spawning a subagent, and keep every returned
\`sessionID\`.
`,
};
