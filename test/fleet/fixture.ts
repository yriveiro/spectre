import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export const KNOWN_SKILLS = new Set([
  "tdd",
  "architect",
  "principle-make-states-unrepresentable",
  "principle-model-the-domain",
  "principle-evidence",
  "principle-verification",
  "playbook-orchestrate",
]);

export const VALID_INITIATIVE = {
  id: "ini-agent-fleet",
  title: "Agent fleet foundation",
  outcome: "A repository owns a local board and generated role agents.",
  acceptanceCriteria: ["The tool validates the board offline."],
  dependsOn: [],
  state: "open",
  scope: "tools/definitions/fleet",
  deliverable: "Validated fleet board and rendered roles",
  quality: [
    {
      skill: "principle-model-the-domain",
      reason: "The board models the fleet domain explicitly.",
    },
  ],
};

export const VALID_EPIC = {
  id: "epi-board-core",
  initiative: "ini-agent-fleet",
  title: "Local board core",
  outcome: "Initiative, epic, and task files validate and compute readiness.",
  acceptanceCriteria: ["Invalid state is rejected with a named problem."],
  dependsOn: [],
  state: "open",
  scope: "tools/definitions/fleet/board.ts",
  deliverable: "Typed board parser and validator",
  quality: [
    {
      skill: "principle-make-states-unrepresentable",
      reason: "Unknown keys and wrong kinds are refused at the boundary.",
    },
  ],
};

export const VALID_TASK = {
  id: "tsk-ready-query",
  epic: "epi-board-core",
  title: "Derive readiness instead of storing it",
  outcome: "Every task reports ready or names its blocking reasons.",
  acceptanceCriteria: [
    "An open task with an open dependency is not ready.",
    "A task with a valid effective quality becomes ready when dependencies are done.",
  ],
  dependsOn: ["tsk-quality-union"],
  state: "open",
  scope: "tools/definitions/fleet/readiness.ts",
  deliverable: "Deterministic readiness rows",
  quality: [
    {
      skill: "tdd",
      reason: "Each readiness rule is pinned by a failing fixture first.",
    },
  ],
};

export const DONE_DEP_TASK = {
  ...VALID_TASK,
  id: "tsk-quality-union",
  title: "Resolve effective quality",
  dependsOn: [],
  state: "done",
  scope: "tools/definitions/fleet/quality.ts",
  deliverable: "Effective quality union with provenance",
  quality: [
    {
      skill: "principle-make-states-unrepresentable",
      reason: "Duplicate and unknown skill ids are rejected.",
    },
  ],
};

export const jsonc = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const roleExpertise = (skill: string) => ({
  skills: [{ skill, reason: `Shapes ${skill} decisions for this role.` }],
  sources: [{ path: "AGENTS.md", reason: "Repository operating rules." }],
});

export const validProfile = () => ({
  version: 1,
  project: { paths: ["src", "test"] },
  verify: [
    { name: "typecheck", command: "bun run typecheck" },
    { name: "test", command: "bun test" },
  ],
  toolchain: { name: "bun", version: "1.4.4", probe: "bun --version" },
  board: { backend: "local" },
  roles: {
    "fleet-manager": roleExpertise("playbook-orchestrate"),
    "technical-product-owner": roleExpertise("architect"),
    "software-architect": roleExpertise("architect"),
    "engineer-worker": roleExpertise("tdd"),
    "engineer-refactor": roleExpertise("tdd"),
    "security-blue": roleExpertise("principle-evidence"),
    "security-red": roleExpertise("principle-verification"),
  },
});

export const writeWorkspace = async (
  root: string,
  options?: {
    readonly depState?: "open" | "done";
    readonly brokenTask?: boolean;
    readonly includeCancelled?: boolean;
  },
): Promise<void> => {
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "test"), { recursive: true });
  await Bun.write(join(root, "AGENTS.md"), "# rules\n");
  await mkdir(join(root, ".spectre", "fleet", "initiatives"), { recursive: true });
  await mkdir(join(root, ".spectre", "fleet", "epics"), { recursive: true });
  await mkdir(join(root, ".spectre", "fleet", "tasks"), { recursive: true });
  await Bun.write(join(root, ".spectre", "fleet.jsonc"), jsonc(validProfile()));
  await Bun.write(
    join(root, ".spectre", "fleet", "initiatives", "ini-agent-fleet.jsonc"),
    jsonc(VALID_INITIATIVE),
  );
  await Bun.write(
    join(root, ".spectre", "fleet", "epics", "epi-board-core.jsonc"),
    jsonc(VALID_EPIC),
  );
  const dep = clone(DONE_DEP_TASK);
  if (options?.depState !== undefined) dep.state = options.depState;
  await Bun.write(join(root, ".spectre", "fleet", "tasks", "tsk-quality-union.jsonc"), jsonc(dep));
  const task = options?.brokenTask === true ? { ...clone(VALID_TASK), surprise: true } : VALID_TASK;
  await Bun.write(join(root, ".spectre", "fleet", "tasks", "tsk-ready-query.jsonc"), jsonc(task));
  if (options?.includeCancelled === true) {
    const cancelled = { ...clone(DONE_DEP_TASK), id: "tsk-cancelled", state: "cancelled" };
    await Bun.write(
      join(root, ".spectre", "fleet", "tasks", "tsk-cancelled.jsonc"),
      jsonc(cancelled),
    );
  }
};
