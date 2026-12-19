import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookBugFix: Definition = {
  id: Skill.ID.make("playbook-bug-fix"),
  name: Skill.Name.make("playbook-bug-fix"),
  description:
    "Own a defect from the first reproduction to a commit carrying the failing run and the fix, ruling hypotheses out one at a time until one mechanism survives on runtime evidence. Reach for it when something is broken in a way you have not yet explained: a crash, a wrong value, a service throwing 500s while the runbook steps do not match what is broken, an intermittent failure, a test that passed yesterday. `tdd` owns the order of operations once a failing test exists; this owns the hunt, the fix and the proof, and that test is one phase of it. Work that adds a capability rather than correcting one is `playbook-feature`.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "reproducing a defect, isolating root cause on evidence, and fixing",
  },
  path: anchor(import.meta.dir),
};
