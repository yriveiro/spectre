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

/** Stat for walkers: ENOENT reads as the plain missing message, every other cause passes through as itself. */
export const statOrFail = Effect.fn("paths.statOrFail")(function* (target: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({ try: () => Bun.file(target).stat(), catch: (cause) => cause }),
  );
  if (found._tag === "Failure") {
    const cause = found.failure;
    const code = (cause as { readonly code?: unknown } | null)?.code;
    if (code === "ENOENT") return yield* Effect.fail(new Error("no such file or directory"));
    return yield* Effect.fail(cause instanceof Error ? cause : new Error(String(cause)));
  }
  return found.success;
});
