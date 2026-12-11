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

export const canonical = Effect.fn("paths.canonical")(function* (path: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({ try: () => canonicalPath(path), catch: (cause) => cause }),
  );
  return found._tag === "Success" ? found.success : resolve(path);
});
