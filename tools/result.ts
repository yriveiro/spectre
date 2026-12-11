import { Effect } from "effect";

export const orUndefined = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A | undefined, never, R> =>
  Effect.map(Effect.result(effect), (one) => (one._tag === "Success" ? one.success : undefined));
