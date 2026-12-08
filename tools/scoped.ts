import type { Plugin } from "@opencode/plugin/effect";
import { Effect, type Scope } from "effect";

interface Disposable {
  readonly dispose?: () => void;
}

const stores = new WeakMap<Plugin.Context, Map<string, unknown>>();

const bucketOf = (ctx: Plugin.Context): Map<string, unknown> => {
  const existing = stores.get(ctx);
  if (existing !== undefined) return existing;
  const created = new Map<string, unknown>();
  stores.set(ctx, created);
  return created;
};

export const scopedState = <Value>(
  ctx: Plugin.Context,
  key: string,
  create: () => Value,
): Value => {
  const bucket = bucketOf(ctx);
  if (bucket.has(key)) return bucket.get(key) as Value;
  const value = create();
  bucket.set(key, value);
  return value;
};

export const disposeScoped = (ctx: Plugin.Context): void => {
  const bucket = stores.get(ctx);
  if (bucket === undefined) return;
  stores.delete(ctx);
  for (const value of bucket.values()) {
    const dispose = (value as Disposable).dispose;
    if (typeof dispose === "function") dispose.call(value);
  }
};

export const scopedFinalizer = (ctx: Plugin.Context): Effect.Effect<void, never, Scope.Scope> =>
  Effect.addFinalizer(() => Effect.sync(() => disposeScoped(ctx)));
