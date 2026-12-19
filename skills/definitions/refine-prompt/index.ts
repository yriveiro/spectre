import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const refinePrompt: Definition = {
  id: Skill.ID.make("refine-prompt"),
  name: Skill.Name.make("refine-prompt"),
  description:
    'Rewrite a rough description of a problem or task as a structured prompt. Reach for it when someone says "organize this request", "clean up this prompt", "this task description is vague", or "I want to ask a model for something but do not know what to include", and whenever a one-line ask needs scope, inputs, output format, and a check of done to survive a fresh session. It picks a problem-type template, fills missing fields with sensible defaults from what the model knows about similar work, marks those defaults as assumptions, and injects the Spectre skills that match the requirements from the skill catalog. You call it. Nothing in this set calls it for you.',
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "writing",
    summary:
      "Structure a rough task prompt with a type template, filled defaults, and matched skills",
  },
  path: anchor(import.meta.dir),
};
