import type { Tool } from "@opencode/plugin/effect";
import type { AbsolutePath } from "@opencode/schema/schema";
import { executeStackProfile, Input, Output } from "./execute";

export { Input, Output } from "./execute";

const DESCRIPTION = `Resolve the workspace stack to candidate stack skills, principles, and oracles.
Reads package manifests, tsconfig.json, Blood manifests, installed package metadata, and supplied paths to return one advisory row per detected stack. Each row names a skill, principle ids, an oracle, version ranges, and bounded evidence; unknown paths and unreadable manifests are reported instead of guessed. It never loads a skill and never claims a version it did not read.`;

export const stackProfile = (directory: AbsolutePath): Tool.Info<typeof Input, typeof Output> => {
  const run = executeStackProfile(directory);
  return {
    name: "stackProfile",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
    execute: (input) => run(input),
  };
};
