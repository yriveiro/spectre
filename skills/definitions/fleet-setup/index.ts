import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const fleetSetup: Definition = {
  id: Skill.ID.make("fleet-setup"),
  name: Skill.Name.make("fleet-setup"),
  description:
    "Set up or regenerate the repository fleet profile and rendered role agents. Read the repository, then grill the user for project paths, verification commands, toolchain pin, board backend, and per-role expertise. Use tools.spectre.skills to confirm exact skill ids, write .spectre/fleet.jsonc, and call tools.spectre.fleet to validate and render .opencode/agents/*.md.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "design",
    summary: "Grill the user for repository role expertise and render validated fleet agents.",
  },
  path: anchor(import.meta.dir),
};
