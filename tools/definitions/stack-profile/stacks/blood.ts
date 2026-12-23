import { join } from "node:path";
import { Effect } from "effect";
import {
  type EvidenceItem,
  fileExists,
  MANIFEST_BYTES,
  MAX_EVIDENCE,
  mappedId,
  mappedIds,
  readText,
  type StackContext,
} from "../detect";

const TOOLCHAIN = /^[ \t]*toolchain[ \t]*:[ \t]*"([^"\n]+)"/m;
const WORKSPACE = "workspace.blood";
const PACKAGE = "package.blood";

export const bloodStack = Effect.fn("spectre.stackProfile.blood")(function* (
  context: StackContext,
) {
  const hasWorkspace = yield* fileExists(
    join(context.workspace, WORKSPACE),
    WORKSPACE,
    context.reportProblem,
  );
  const hasPackage = yield* fileExists(
    join(context.workspace, PACKAGE),
    PACKAGE,
    context.reportProblem,
  );
  const hasPath = context.bloodPaths.length > 0;
  if (!hasWorkspace && !hasPackage && !hasPath) return undefined;

  const manifest = hasWorkspace ? WORKSPACE : hasPackage ? PACKAGE : undefined;
  let declared: string | undefined;
  if (manifest !== undefined) {
    const result = yield* readText(join(context.workspace, manifest), MANIFEST_BYTES, manifest);
    if (result.status === "ok") declared = TOOLCHAIN.exec(result.value)?.[1];
    else if (result.status !== "missing") context.reportProblem(result.detail);
  }

  const evidence: Array<EvidenceItem> = [];
  if (hasWorkspace) evidence.push({ file: WORKSPACE, detail: "Blood workspace manifest" });
  if (hasPackage) evidence.push({ file: PACKAGE, detail: "Blood package manifest" });
  const firstPath = context.bloodPaths[0];
  if (firstPath !== undefined) evidence.push({ file: firstPath, detail: "Blood source path" });

  const skill = mappedId("blood-best-practices", context.registered, context.reportProblem);
  const confidence: "detected" | "inferred" =
    hasWorkspace || hasPackage
      ? context.noPaths || hasPath
        ? "detected"
        : "inferred"
      : "inferred";
  return {
    language: "Blood",
    version: declared === undefined ? {} : { declared },
    confidence,
    ...(skill === undefined ? {} : { skill }),
    principles: mappedIds(
      ["principle-type-system-discipline", "principle-verification"],
      context.registered,
      context.reportProblem,
    ),
    oracle: "blood show --docs + blood map --sig at the pinned toolchain",
    evidence: evidence.slice(0, MAX_EVIDENCE),
  };
});
