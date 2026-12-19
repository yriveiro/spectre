import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookDesignStudy: Definition = {
  id: Skill.ID.make("playbook-design-study"),
  name: Skill.Name.make("playbook-design-study"),
  description:
    "Research an open architecture or platform question into an evidenced design and a ranked task list. Reach for it when the question is still a research brief, an upstream release deep dive, or a critique of a proposed shape: gather repository and external evidence, run probes, compare alternatives with arena, architect, and swarm, then publish a report or canvas with ranked acceptance-checked tasks. Not for a read-only answer, which is playbook-investigation, a phased plan, which is playbook-multi-phase-plan, one decision in a throwaway artifact, which is playbook-prototype, or a settled build, which is playbook-feature. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary:
      "researching an open architecture or platform question to an evidenced design and task list",
  },
  path: anchor(import.meta.dir),
};
