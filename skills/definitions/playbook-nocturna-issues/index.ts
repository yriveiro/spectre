import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookNocturnaIssues: Definition = {
  id: Skill.ID.make("playbook-nocturna-issues"),
  name: Skill.Name.make("playbook-nocturna-issues"),
  description:
    "A rolling Nocturna audit found defects that must be fixed and the prompt asks to file them. Reach for it then: run the audit, keep only findings with source evidence and a concrete fix, dry-run the render, then call tools.spectre.issues to ensure labels, skip keys that already have an issue, cap the run at five, and write the audit artifact. Not for a read-only audit, and not for findings whose evidence is only a transcript impression.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "File verified Nocturna findings as deduplicated, severity-labeled GitHub issues",
  },
  path: anchor(import.meta.dir),
};
