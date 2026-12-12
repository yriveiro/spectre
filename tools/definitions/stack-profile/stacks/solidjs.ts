import { Effect } from "effect";
import {
  DetectAbortedError,
  DetectBoundedError,
  detect,
  SOLIDJS_DETECT_BOUNDS,
} from "../../solidjs";
import { dependencyNames, frameworkRow, MAX_EVIDENCE, type StackContext } from "../detect";

const isSolidPackage = (name: string): boolean =>
  name === "solid-js" || name === "@solidjs/start" || name === "solid-start";

export const solidjsStack = Effect.fn("spectre.stackProfile.solidjs")(function* (
  context: StackContext,
) {
  if (!dependencyNames(context.manifest).some(isSolidPackage)) return undefined;

  const attempted = yield* Effect.result(
    Effect.tryPromise({
      try: () => detect(context.workspace, { ...SOLIDJS_DETECT_BOUNDS, base: context.workspace }),
      catch: (cause) => cause,
    }),
  );
  if (attempted._tag === "Failure") {
    const cause = attempted.failure;
    const message =
      cause instanceof DetectBoundedError || cause instanceof DetectAbortedError
        ? cause.message
        : cause instanceof Error
          ? cause.message
          : String(cause);
    context.problems.push(`SolidJS detector failed: ${message}`);
    return undefined;
  }
  const report = attempted.success;
  const evidence = report.evidence.slice(0, MAX_EVIDENCE).map((item) => ({
    file: item.file,
    ...(item.line === undefined ? {} : { line: item.line }),
    detail: item.detail,
  }));

  return frameworkRow(context, {
    framework: "SolidJS",
    skillId: "solidjs-best-practices",
    principles: ["principle-test-behavior-not-implementation", "principle-boundary-discipline"],
    oracle: "the Solid detector report",
    declared: report.solid.declared,
    installed: report.solid.resolved,
    evidence,
  });
});
