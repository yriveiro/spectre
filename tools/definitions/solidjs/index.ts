import type { Tool } from "@opencode/plugin/effect";
import type { AbsolutePath } from "@opencode/schema/schema";
import {
  DetectAbortedError,
  DetectBoundedError,
  type DetectOptions,
  detect,
  type Report as SolidDetectReport,
} from "./detect";
import { executeSolidjs, Input, Output, SOLIDJS_DETECT_BOUNDS } from "./execute";

export { Input, Output } from "./execute";
export {
  DetectAbortedError,
  DetectBoundedError,
  type DetectOptions,
  detect,
  SOLIDJS_DETECT_BOUNDS,
  type SolidDetectReport,
};

const DESCRIPTION = `Detect whether a project runs Solid 1 or Solid 2 and SolidStart, and audit JSX reactivity and API anti-patterns.
Use action "detect" to inspect package manifests, lockfiles, Vite plugins, and JSX config for version compatibility, or action "audit" to scan SolidJS source files for version-mixing bugs, broken reactivity, and rule-specific fixes.`;

export const solidjs = (directory: AbsolutePath): Tool.Info<typeof Input, typeof Output> => {
  const run = executeSolidjs(directory);
  return {
    name: "solidjs",
    description: DESCRIPTION,
    input: Input,
    output: Output,
    options: { namespace: "spectre", codemode: { idempotent: true }, permission: "read" },
    execute: (input) => run(input),
  };
};
