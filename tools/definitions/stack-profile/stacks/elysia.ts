import { Effect } from "effect";
import {
  dependencyVersion,
  type EvidenceItem,
  frameworkRow,
  installedVersion,
  type StackContext,
} from "../detect";

export const elysiaStack = Effect.fn("spectre.stackProfile.elysia")(function* (
  context: StackContext,
) {
  const declared = dependencyVersion(context.manifest, "elysia", context.reportProblem);
  if (declared === undefined) return undefined;

  const installed = yield* installedVersion(context.workspace, "elysia", context.reportProblem);
  const evidence: Array<EvidenceItem> = [{ file: "package.json", detail: `elysia ${declared}` }];
  if (installed !== undefined) {
    evidence.push({ file: "node_modules/elysia/package.json", detail: `elysia ${installed}` });
  }

  return frameworkRow(context, {
    framework: "Elysia",
    skillId: "elysia-best-practices",
    principles: ["principle-boundary-discipline", "principle-type-system-discipline"],
    oracle: "node_modules/elysia/dist/*.d.ts",
    declared,
    installed,
    evidence,
  });
});
