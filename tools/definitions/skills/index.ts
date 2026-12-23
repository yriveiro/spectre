import type { Tool } from "@opencode/plugin/effect";
import { executeSkills, SkillsInput, SkillsOutput } from "./execute";

export { SkillsInput, SkillsOutput } from "./execute";
export {
  linksOf,
  type RelatedRow,
  ROUTE_DEFAULT_LIMIT,
  ROUTE_RELATED_LIMIT,
  type RouteDecision,
  type RouteRow,
  type RouteTier,
  routeSkills,
  taxonomyFields,
} from "./route";

export const DESCRIPTION = `Route, search, list, and inspect registered Spectre skills across push principles, playbooks, hubs, and pull workflows.
Routes a task to a compact deterministic shortlist with bounded one-hop related hints. Ranks all 95 skill definitions by BM25 over ids, triggers, summaries, and descriptions for the exact id before the native skill tool. Filter by tier or pull category (playbook, stack, visual, design, verification, writing), or inspect one id to preview headings, opening lines, and reference files without loading the full SKILL.md body. This tool reports the package's skill definitions, not the host's live registry.`;

export const skillsTool = (): Tool.Info<typeof SkillsInput, typeof SkillsOutput> => ({
  name: "skills",
  description: DESCRIPTION,
  input: SkillsInput,
  output: SkillsOutput,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input) => executeSkills(input),
});
