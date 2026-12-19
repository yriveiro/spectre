import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookBrain: Definition = {
  id: Skill.ID.make("playbook-brain"),
  name: Skill.Name.make("playbook-brain"),
  description:
    "The question is what the project already knows about itself, or a fact landed that the repo does not contain. Loads the brain for a recall, and routes a gotcha, decision, or lesson to mnemonic for neurons and synapses.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "recalling or recording project gotchas, decisions, and lessons in brain",
  },
  path: anchor(import.meta.dir),
};
