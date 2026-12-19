import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookBranchSync: Definition = {
  id: Skill.ID.make("playbook-branch-sync"),
  name: Skill.Name.make("playbook-branch-sync"),
  description:
    "Sync a live branch or worktree onto a moved trunk. Reach for it when main moved after the branch was cut, a pull request shows conflicts or behind commits, or a session asks to rebase a worktree: measure drift, preserve dirty work, choose merge or rebase, resolve conflicts and semantic drift, rerun probes and the project gate, and report. Not for landing a stack, which is playbook-shipping, clearing review or CI, which is playbook-babysit, or opening the pull request, which is playbook-opening-a-pr. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "syncing a live branch or worktree onto moved trunk and reconciling drift",
  },
  path: anchor(import.meta.dir),
};
