import { type Context, Effect, type Layer } from "effect";

export const orUndefined = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A | undefined, never, R> =>
  Effect.map(Effect.result(effect), (one) => (one._tag === "Success" ? one.success : undefined));

export const provideWith = <A, E, R>(
  layer: Layer.Layer<R, never, never>,
  context: Context.Context<R> | undefined,
  program: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, never> =>
  context === undefined
    ? program.pipe(Effect.provide(layer))
    : program.pipe(Effect.provideContext(context));
