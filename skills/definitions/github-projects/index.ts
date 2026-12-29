import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const githubProjects: Definition = {
  id: Skill.ID.make("github-projects"),
  name: Skill.Name.make("github-projects"),
  description:
    "Work a GitHub Projects board: create one issue per initiative, epic, and task, link sub-issues and blocked-by dependencies, set project Status with tools.spectre.issues, and close tasks through tools.spectre.pr closes so parents cascade closed. Use for gh project board work, sub-issue hierarchies, issue dependencies, and closing triggers.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "design",
    summary: "Drive Projects boards with sub-issues, blocked-by links, and closing triggers.",
  },
  path: anchor(import.meta.dir),
};
