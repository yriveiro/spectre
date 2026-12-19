import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const refinePrompt: Definition = {
  id: Skill.ID.make("refine-prompt"),
  name: Skill.Name.make("refine-prompt"),
  description:
    "Rewrite a rough prompt into a specification another agent can execute without guessing. Reach for it when the prompt is vague, missing details, or has two readings; when the user asks what is missing from an instruction, to make a request unambiguous, or to make a prompt more robust; or when a one-line ask is expected to steer a large change. It fills the slots a prompt needs (outcome, inputs, constraints, acceptance check, output shape, blocked behaviour), removes double readings, marks every gap it fills as an assumption, and asks one question instead of inventing a fact. The refined prompt is the deliverable; it does not do the work it describes. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "writing",
    summary:
      "Rewrite a vague prompt with filled gaps, one-reading requirements, and labelled assumptions",
  },
  path: anchor(import.meta.dir),
};
