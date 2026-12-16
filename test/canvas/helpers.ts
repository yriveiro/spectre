import { normalizeContent } from "../../tools/definitions/canvas/contract";
import { type Plan, renderPlan } from "../../tools/definitions/canvas/document";
import { primaryMessage, problemMessage } from "../../tools/definitions/canvas/problem";
import { verifyPlan } from "../../tools/definitions/canvas/verify";

export type ComposedPlan =
  | {
      readonly ok: true;
      readonly title: string;
      readonly files: Readonly<Record<string, string>>;
      readonly warnings: ReadonlyArray<string>;
    }
  | { readonly ok: false; readonly problem: string };

/** Render and verify a plan the way the service pipeline does. */
export const composePlan = (plan: Plan): ComposedPlan => {
  const html = renderPlan(plan);
  const files: Readonly<Record<string, string>> = { "index.html": html };
  const checked = verifyPlan(plan, files);
  if (checked._tag === "Failure") return { ok: false, problem: primaryMessage(checked.failure) };
  return {
    ok: true,
    title: plan.title,
    files: checked.success.files,
    warnings: checked.success.warnings.map((one) => one.message),
  };
};

/** Normalize a wire content payload for producer tests. */
export const normalized = <A>(content: unknown): A => {
  const result = normalizeContent(content as never);
  if (result._tag === "Failure") throw new Error(problemMessage(result.failure));
  return result.success as A;
};
