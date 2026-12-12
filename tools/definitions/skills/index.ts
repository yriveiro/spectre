import type { Tool } from "@opencode/plugin/effect";
import { executeSkills, SkillsInput, SkillsOutput } from "./execute";

export { SkillsInput, SkillsOutput } from "./execute";

export const DESCRIPTION = `Search, list, and inspect registered Spectre skills across push principles, playbooks, hubs, and pull workflows.
Ranks all 88 skill definitions by BM25 over ids, triggers, summaries, and full descriptions so you can pick the exact id before calling the native skill tool. Filter by tier or pull category (playbook, stack, visual, design, verification, writing), or inspect one id to preview headings, opening lines, and reference files without loading the full SKILL.md body. This tool reports the package's skill definitions, not the host's live registry.`;

export const skillsTool = (): Tool.Info<typeof SkillsInput, typeof SkillsOutput> => ({
  name: "skills",
  description: DESCRIPTION,
  input: SkillsInput,
  output: SkillsOutput,
  options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
  execute: (input) => executeSkills(input),
});
