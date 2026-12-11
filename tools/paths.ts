import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { Effect } from "effect";

/** Resolves symlinks and dot segments, falling back to a lexical resolve when the path does not exist. */
export const canonicalPath = async (path: string): Promise<string> => {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
};

/** The Effect form of `canonicalPath`, for programs that cannot await a Promise. */
export const canonical = Effect.fn("paths.canonical")(function* (path: string) {
  return yield* Effect.tryPromise({
    try: () => realpath(path),
    catch: (cause) => cause,
  }).pipe(Effect.catchCause(() => Effect.succeed(resolve(path))));
});
