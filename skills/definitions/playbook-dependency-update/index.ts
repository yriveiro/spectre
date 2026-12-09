import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookDependencyUpdate: Definition = {
  id: Skill.ID.make("playbook-dependency-update"),
  name: Skill.Name.make("playbook-dependency-update"),
  description:
    "Reach for it when the prompt says update dependencies to the latest version, pin `effect` or another package family to a named version, or absorb a major-version changelog and make the code use the new API. It pins the target versions, fans out changelog collection that must quote the entries, turns every behavioral change into a probe that fails before the edit, files out-of-scope blockers as template- and label-checked issues, then lands under the hygiene pass. Not for adding a dependency the project does not already have, and not for a patch bump with no changelog read.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "bumping a dependency family to a target version with a probe behind every change",
  },
  path: anchor(import.meta.dir),
};
