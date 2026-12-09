import {
  dependencyVersion,
  frameworkRow,
  installedVersion,
  type Row,
  type StackContext,
} from "../detect";

export const opencodeStack = async (context: StackContext): Promise<Row | undefined> => {
  const plugin = dependencyVersion(context.manifest, "@opencode/plugin", context.problems);
  const sdk = dependencyVersion(context.manifest, "@opencode/sdk", context.problems);
  if (plugin === undefined && sdk === undefined) return undefined;

  const installedPackage = plugin !== undefined ? "@opencode/plugin" : "@opencode/sdk";
  const declared = plugin ?? sdk;
  const installed = await installedVersion(context.workspace, installedPackage, context.problems);
  const evidence: Row["evidence"] = [];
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
};
