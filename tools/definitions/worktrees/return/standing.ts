import { Effect } from "effect";

/**
 * The gate. `Bun.file(dir).exists()` is false for a directory — measured on this
 * machine — so it answers the wrong question. `stat()` reports `isDirectory` for a
 * directory and throws ENOENT for a path that is not there, so the absence is the
 * `catch` and no separate existence probe is needed.
 */
export const isDirectory = Effect.fn("worktrees.return.isDirectory")(function* (path: string) {
  const found = yield* Effect.result(
    Effect.tryPromise({
      try: async () => (await Bun.file(path).stat()).isDirectory(),
      catch: (cause) => cause,
    }),
  );
  return found._tag === "Success" ? found.success : false;
});
