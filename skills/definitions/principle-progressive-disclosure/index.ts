import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const principleProgressiveDisclosure: Definition = {
  id: Skill.ID.make("principle-progressive-disclosure"),
  name: Skill.Name.make("principle-progressive-disclosure"),
  description:
    "A document is a stack of layers, and each layer answers the question that brought the reader there without needing the next one. Load it when a README, a docs folder, a guide, or a long page puts reference detail beside the first answer, when advanced options crowd the basic path, when every question leads to the same wall of text, or when an overview repeats the page it links to. Write the layers in the order the reader asks: what is this, does it fit my case, how do I start, how do I do X, and what is every option. Keep a warning, a prerequisite, or the first executable step on the layer where the reader needs it. `technical-writing` owns the mode and sentences of one page, `principle-guard-the-context-window` owns the agent token budget, and `principle-minimize-reader-load` owns code tracing.",
  autoinvoke: false,
  catalog: {
    tier: "push",
    group: "leaf",
    trigger:
      "README, docs folder, or long page that buries the first answer under reference detail",
  },
  path: anchor(import.meta.dir),
};
