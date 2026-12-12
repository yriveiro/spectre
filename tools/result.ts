import { Cause, type Context, Effect, type Layer } from "effect";

export const orUndefined = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A | undefined, never, R> =>
  Effect.map(Effect.result(effect), (one) => (one._tag === "Success" ? one.success : undefined));

export const degradeOr = <A, B, E, F, R>(
  effect: Effect.Effect<A, E, R>,
  onFailure: (cause: Cause.Cause<E>) => Effect.Effect<B, F, never>,
): Effect.Effect<A | B, F, R> =>
  Effect.exit(effect).pipe(
    Effect.flatMap((exit): Effect.Effect<A | B, F, R> => {
      if (exit._tag === "Success") return Effect.succeed(exit.value);
      if (Cause.hasInterrupts(exit.cause))
        return Effect.failCause(exit.cause) as unknown as Effect.Effect<A | B, F, R>;
      return onFailure(exit.cause);
    }),
  );

export const provideWith = <A, E, R>(
  layer: Layer.Layer<R, never, never>,
  context: Context.Context<R> | undefined,
  program: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, never> =>
  context === undefined
    ? program.pipe(Effect.provide(layer))
    : program.pipe(Effect.provideContext(context));
