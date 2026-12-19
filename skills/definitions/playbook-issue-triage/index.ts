import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookIssueTriage: Definition = {
  id: Skill.ID.make("playbook-issue-triage"),
  name: Skill.Name.make("playbook-issue-triage"),
  description:
    "Triage and drain a queue of unverified issues into verified outcomes. Reach for it when a backlog of open issues needs review, duplicate or stale cleanup, sizing and splitting, routing to owners, and a closing ledger: inventory the queue, verify each claim, split large issues, call playbook-resolve-issue per issue, and reconcile the ledger. Not for one issue, which is playbook-resolve-issue, a queue of pull requests, which is playbook-autopilot-full, or filing new audit findings, which is playbook-nocturna-issues. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "triaging an issue backlog into verified routes, splits, and a closing ledger",
  },
  path: anchor(import.meta.dir),
};
