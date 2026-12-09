import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookResolveIssue: Definition = {
  id: Skill.ID.make("playbook-resolve-issue"),
  name: Skill.Name.make("playbook-resolve-issue"),
  description:
    "Own an issue you did not write from claim to close: resolve an issue, or any bug report whose fix you are about to trust. First ask is this true, and what shape is the fix? Reproduce the claim, search duplicates, then check whether the installed or target dependency already solved it. Call tools.spectre.stackProfile to map the touched files to skills, principles, and oracles, then hand the change to playbook-bug-fix, playbook-feature, or playbook-dependency-update. This owns intake, routing, and the evidence ledger; the shape playbook owns the change.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "owning an unverified issue from claim through stack profile to a closed change",
  },
  path: anchor(import.meta.dir),
};
