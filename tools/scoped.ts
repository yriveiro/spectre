import type { Plugin } from "@opencode/plugin/effect";
import { Effect, type Scope } from "effect";

interface Disposable {
  readonly dispose?: () => void;
}

const stores = new WeakMap<Plugin.Context, Map<string, unknown>>();

type MemoStore<K, V> = {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
};

/** Get-or-create in a Map or WeakMap store: the one memo idiom for per-instance caches. */
export const memoIn = <K, V>(store: MemoStore<K, V>, key: K, create: () => V): V => {
  const existing = store.get(key);
  if (existing !== undefined) return existing;
  const created = create();
  store.set(key, created);
  return created;
};

const bucketOf = (ctx: Plugin.Context): Map<string, unknown> =>
  memoIn(stores, ctx, () => new Map<string, unknown>());

export const scopedState = <Value>(ctx: Plugin.Context, key: string, create: () => Value): Value =>
  memoIn(bucketOf(ctx), key, create) as Value;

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
