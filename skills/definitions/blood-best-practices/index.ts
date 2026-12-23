import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const bloodBestPractices: Definition = {
  id: Skill.ID.make("blood-best-practices"),
  name: Skill.Name.make("blood-best-practices"),
  description:
    "Reach for it while writing, changing or reviewing Blood code in a project with `package.blood` or `workspace.blood`: the finish gates (`blood check`, `blood lint`, `blood test`), what each `blood` command answers, the project toolchain pin, services, and ownership rules, and where to read Blood's own skill for the language map. It keeps the installed `blood` command as the source of truth instead of repeating pre-alpha syntax. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "stack",
    summary: "Blood project gates, toolchain pin, CLI answers, and pointers to Blood's own skill",
  },
  path: anchor(import.meta.dir),
};
