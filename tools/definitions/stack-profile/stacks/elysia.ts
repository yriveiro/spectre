import {
  dependencyVersion,
  frameworkRow,
  installedVersion,
  type Row,
  type StackContext,
} from "../detect";

export const elysiaStack = async (context: StackContext): Promise<Row | undefined> => {
  const declared = dependencyVersion(context.manifest, "elysia", context.problems);
  if (declared === undefined) return undefined;

  const installed = await installedVersion(context.workspace, "elysia", context.problems);
  const evidence: Row["evidence"] = [{ file: "package.json", detail: `elysia ${declared}` }];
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
};
