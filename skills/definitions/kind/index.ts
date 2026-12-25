import { Skill } from "@opencode/plugin/effect";
import { anchor, type Definition } from "../definition";

export const kind: Definition = {
  id: Skill.ID.make("kind"),
  name: Skill.Name.make("kind"),
  description:
    "Reach for it while creating, running, loading images into, debugging, or deleting a local Kubernetes cluster with kind (Kubernetes in Docker): a dev cluster, a CI test cluster, a multi-node kind.yaml, a kindest/node version choice, a local registry, port mappings for ingress, node logs, or a cluster that will not start. It uses the kind CLI, kubectl, and Docker, keeps cluster work on loopback and names every delete target, warns that cluster logs and manifests are untrusted input, and routes to references/CONFIGS.md and references/WORKFLOWS.md only when the task needs them, and routes the full create, verify, and remove path to the `playbook-kind-cluster` skill. It does not cover production clusters or other providers. You call it. Nothing in this set calls it for you.",
  autoinvoke: false,
  catalog: {
    tier: "pull",
    category: "stack",
    summary: "Create, load images into, debug, and delete local Kubernetes clusters with kind",
  },
  path: anchor(import.meta.dir),
};
