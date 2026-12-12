import { join } from "node:path";
import { Effect } from "effect";
import {
  confidenceOf,
  dependencyVersion,
  type EvidenceItem,
  fileExists,
  MAX_EVIDENCE,
  mappedId,
  mappedIds,
  type StackContext,
} from "../detect";

export const typescriptStack = Effect.fn("spectre.stackProfile.typescript")(function* (
  context: StackContext,
) {
  const hasConfig = yield* fileExists(
    join(context.workspace, "tsconfig.json"),
    "tsconfig.json",
    context.reportProblem,
  );
  const hasPath = context.tsPaths.length > 0;
  if (!hasConfig && !hasPath) return undefined;

  const declared = dependencyVersion(context.manifest, "typescript", context.reportProblem);
  const evidence: Array<EvidenceItem> = [];
  if (hasConfig)
    evidence.push({ file: "tsconfig.json", detail: "TypeScript project configuration" });
  if (declared !== undefined)
    evidence.push({ file: "package.json", detail: `typescript ${declared}` });
  const firstPath = context.tsPaths[0];
  if (!hasConfig && firstPath !== undefined) {
    evidence.push({ file: firstPath, detail: "TypeScript source path" });
  }

  const skill = mappedId("typescript-best-practices", context.registered, context.reportProblem);
  return {
    language: "TypeScript",
    version: declared === undefined ? {} : { declared },
    confidence: confidenceOf(context, hasConfig),
    ...(skill === undefined ? {} : { skill }),
    principles: mappedIds(
      ["principle-type-system-discipline", "principle-boundary-discipline"],
      context.registered,
      context.reportProblem,
    ),
    oracle: "tsconfig.json + bun run typecheck",
    evidence: evidence.slice(0, MAX_EVIDENCE),
  };
});
