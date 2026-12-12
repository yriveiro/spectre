import { Effect } from "effect";
import {
  dependencyNames,
  dependencyVersion,
  type EvidenceItem,
  frameworkRow,
  installedVersion,
  type StackContext,
} from "../detect";

const isEffectPackage = (name: string): boolean => name === "effect" || name.startsWith("@effect/");

export const effectStack = Effect.fn("spectre.stackProfile.effect")(function* (
  context: StackContext,
) {
  const declaredPackages = dependencyNames(context.manifest).filter(isEffectPackage);
  if (declaredPackages.length === 0) return undefined;

  const declared = dependencyVersion(context.manifest, "effect", context.reportProblem);
  const installed = yield* installedVersion(context.workspace, "effect", context.reportProblem);
  const evidence: Array<EvidenceItem> = [];
  if (declared !== undefined) {
    evidence.push({ file: "package.json", detail: `effect ${declared}` });
  } else {
    evidence.push({ file: "package.json", detail: declaredPackages.join(", ") });
  }
  if (installed !== undefined) {
    evidence.push({ file: "node_modules/effect/package.json", detail: `effect ${installed}` });
  }

  return frameworkRow(context, {
    framework: "Effect",
    skillId: "effect-best-practices",
    principles: [
      "principle-type-system-discipline",
      "principle-make-states-unrepresentable",
      "principle-boundary-discipline",
    ],
    oracle: "node_modules/effect/dist/<Module>.d.ts",
    declared,
    installed,
    evidence,
  });
});
