import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookPrototype: Definition = {
  id: Skill.ID.make("playbook-prototype"),
  name: Skill.Name.make("playbook-prototype"),
  description:
    "Build the thing you are going to throw away, in order to make one decision, in a scratch directory outside the project with no tests and no abstractions. Reach for it when the decision is visual or empirical and the code is not the deliverable: which layout, which interaction, mocking up button component states in storybook before wiring them to design tokens, which density, which of two approaches is actually faster. `principle-exhaust-the-design-space` states when a decision with no precedent needs competitors built; this is how you run the experiment once that has already fired. Once the direction is chosen, the real build is `playbook-feature`.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "building a disposable scratch prototype outside the repo to decide",
  },
  path: anchor(import.meta.dir),
};
