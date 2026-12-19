import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const writeTheDocs: Definition = {
  id: Skill.ID.make("write-the-docs"),
  name: Skill.Name.make("write-the-docs"),
  description:
    "Write or rebuild a project's docs folder and the README that leads into it, so a reader finds the answer at the layer where they arrive. Reach for it when a project has no documentation, when the docs folder is a pile of notes nobody can navigate, when the README duplicates the guides, when a new feature needs a page, or when the docs have drifted from the code. It builds the folder from the real entry points, gives each page one mode and one question, writes the landing page and map first, and runs every page through `technical-writing` and `principle-progressive-disclosure`. It is not the polish pass on one existing page, and not the subsystem explanation in a reply. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "writing",
    summary: "Build or restructure a project docs folder in layers a reader can stop at",
  },
  path: anchor(import.meta.dir),
};
