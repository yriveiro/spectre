import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const playbookKindCluster: Definition = {
  id: Skill.ID.make("playbook-kind-cluster"),
  name: Skill.Name.make("playbook-kind-cluster"),
  description:
    "Create, exercise, and remove a local Kubernetes cluster with kind in one run. Reach for it when the user asks for the full kind cluster lifecycle: create a dev or CI kind cluster, load local images into it, verify the nodes and a test workload are ready, then delete that cluster and report the result. It loads the `kind` skill first for safety rules and the config, image, registry, and troubleshooting references, then runs five phases with a concrete check and failure recovery. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "playbook",
    summary: "Create, verify, and delete one kind cluster through the full local lifecycle",
  },
  path: anchor(import.meta.dir),
};
