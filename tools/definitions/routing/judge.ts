import type { Effect } from "effect";
import type { SettledProfile } from "./types";

/**
 * The judge: which profile a task belongs to.
 *
 * The routing path has two steps. The judge answers the first one, which
 * profile, and never the second one, which model. It names a profile from the
 * list the user wrote, so the resolver still picks the model and the allowlist
 * order still decides which one. A judge that named a model would be a second
 * resolver, and two resolvers disagree.
 *
 * A judge that cannot answer says why. A task no profile fits is unroutable,
 * and a judge that fails is an error the caller can see. Neither falls back
 * to the agent's own reading of the `match` lines.
 *
 * @see features/model-routing.md
 */

/**
 * The answer: a profile and its confidence, a no-match verdict, or a judge
 * failure.
 *
 * The confidence is `undefined` when the arm has none to give. A score dressed
 * up as a probability is a number the policy would threshold on wrongly.
 */
export type Verdict =
  | {
      readonly kind: "profile";
      readonly profile: string;
      readonly confidence: number | undefined;
      /**
       * The other profiles the judge gave a probability to, in the order it
       * ranked them. They are the information a policy needs when the top
       * answer is unsure: the runner-up is not a mistake, it is the second
       * reading of the same task.
       */
      readonly alternatives?: ReadonlyArray<{
        readonly profile: string;
        readonly probability: number;
      }>;
    }
  | { readonly kind: "quiet"; readonly why: string; readonly failure?: true };

/**
 * A judge as the tool holds it. The config names no judge model, or names no
 * judge at all, and the session LLM answers. An explicit `judge.model` uses
 * the decision transport.
 */
export type Judge = {
  readonly judge: (task: string) => Effect.Effect<Verdict>;
};

/** One profile, and the text an arm ranks it by: its `match` line. */
export type Description = {
  readonly profile: string;
  /** The text the arm ranks, the `match` line. */
  readonly text: string;
};

/**
 * The routing surface: the profiles that carry a `match` line, in the order the
 * config lists them. A profile with no `match` line cannot be picked by reading
 * the surface, so no arm is offered it.
 */
export const surface = (
  profiles: Readonly<Record<string, SettledProfile>>,
): ReadonlyArray<Description> =>
  Object.entries(profiles).flatMap(([profile, entry]) =>
    entry.match === undefined ? [] : [{ profile, text: entry.match }],
  );
