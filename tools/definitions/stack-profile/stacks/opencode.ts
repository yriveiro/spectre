import { Effect } from "effect";
import {
  dependencyVersion,
  type EvidenceItem,
  frameworkRow,
  installedVersion,
  type StackContext,
} from "../detect";

export const opencodeStack = Effect.fn("spectre.stackProfile.opencode")(function* (
  context: StackContext,
) {
  const plugin = dependencyVersion(context.manifest, "@opencode/plugin", context.reportProblem);
  const sdk = dependencyVersion(context.manifest, "@opencode/sdk", context.reportProblem);
  if (plugin === undefined && sdk === undefined) return undefined;

  const installedPackage = plugin !== undefined ? "@opencode/plugin" : "@opencode/sdk";
  const declared = plugin ?? sdk;
  const installed = yield* installedVersion(
    context.workspace,
    installedPackage,
    context.reportProblem,
  );
  const evidence: Array<EvidenceItem> = [];
  if (plugin !== undefined) {
    evidence.push({ file: "package.json", detail: `@opencode/plugin ${plugin}` });
  }
  if (sdk !== undefined) evidence.push({ file: "package.json", detail: `@opencode/sdk ${sdk}` });
  if (installed !== undefined) {
    evidence.push({
      file: `node_modules/${installedPackage}/package.json`,
      detail: `${installedPackage} ${installed}`,
    });
  }

  return frameworkRow(context, {
    framework: "OpenCode plugin",
    skillId: "opencode-platform",
    principles: ["principle-boundary-discipline"],
    oracle: "OpenCode at the pinned tag",
    declared,
    installed,
    evidence,
  });
});
