import { afterEach, describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, Layer, type Scope, Stream } from "effect";
import { HOST_VERSION } from "#scripts/host-version";
import {
  attach as attachWatch,
  driftedOf,
  toldOf,
} from "../../skills/definitions/effect-best-practices/watch";
import { BrainService, brainAppLayer } from "../../tools/definitions/brain";
import { attach as attachBrain } from "../../tools/definitions/brain/inject";
import { writeLock as ledgerWriteLock } from "../../tools/definitions/nocturna/ledger";
import { writeLock as papercutsWriteLock } from "../../tools/definitions/papercuts/store";
import { attachSearch } from "../../tools/definitions/search";
import { memoriesOf, memoryOf, remember, reroutedOf } from "../../tools/definitions/search/state";
import { disposeScoped, scopedState } from "../../tools/scoped";

const contexts: Array<Plugin.Context> = [];

const fakeContext = (): Plugin.Context => {
  const ctx = {
    location: { directory: "/tmp" },
    session: { hook: () => Effect.void },
    tool: { hook: () => Effect.void },
  } as unknown as Plugin.Context;
  contexts.push(ctx);
  return ctx;
};

const watchContext = (): Plugin.Context => {
  const ctx = {
    location: { directory: "/tmp" },
    event: { subscribe: () => Stream.empty },
    session: {
      hook: () => Effect.void,
      get: () => Effect.succeed({ agent: "spectre" }),
    },
  } as unknown as Plugin.Context;
  contexts.push(ctx);
  return ctx;
};

const inScope = <A>(effect: Effect.Effect<A, never, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(effect));

afterEach(() => {
  for (const ctx of contexts.splice(0)) disposeScoped(ctx);
});

describe("the plugin scope owns its state", () => {
  test("a closed search scope leaves no memory, reroute, or end-of-work mark behind", async () => {
    const ctx = fakeContext();
    const session = Session.ID.make("ses_scope_search");
    await inScope(
      Effect.gen(function* () {
        yield* attachSearch(ctx);
        remember(ctx, session, { ...memoryOf(ctx, session), touched: 1 });
        reroutedOf(ctx).set(Tool.CallID.make("call_scope"), "grep");
      }),
    );

    expect(memoriesOf(ctx).size).toBe(0);
    expect(reroutedOf(ctx).size).toBe(0);
    expect(memoryOf(ctx, session).touched).toBe(0);
  });

  test("a closed brain scope leaves no seen index behind", async () => {
    const ctx = fakeContext();
    let seenInside: string | undefined;
    await inScope(
      Effect.gen(function* () {
        const built = yield* Layer.build(brainAppLayer(ctx));
        yield* attachBrain(ctx, built);
        const trees = yield* Effect.provideContext(BrainService, built);
        yield* trees.rememberSeen("ses_scope_brain", "index-key");
        seenInside = yield* trees.seenKey("ses_scope_brain");
      }),
    );
    expect(seenInside).toBe("index-key");

    await inScope(
      Effect.gen(function* () {
        const fresh = yield* Layer.build(brainAppLayer(ctx));
        const trees = yield* Effect.provideContext(BrainService, fresh);
        expect(yield* trees.seenKey("ses_scope_brain")).toBeUndefined();
      }),
    );
  });

  test("a closed watcher scope leaves no drift or told record behind", async () => {
    const ctx = watchContext();
    await inScope(
      Effect.gen(function* () {
        yield* attachWatch(ctx);
        driftedOf(ctx).set("/proj", "9.9.9");
        toldOf(ctx).set("ses_scope_watch", "9.9.9");
      }),
    );

    expect(driftedOf(ctx).size).toBe(0);
    expect(toldOf(ctx).size).toBe(0);
  });

  test("disposeScoped calls a value's dispose and drops the value", () => {
    const ctx = fakeContext();
    let disposed = 0;
    scopedState(ctx, "test.disposable", () => ({
      dispose: () => {
        disposed += 1;
      },
    }));

    disposeScoped(ctx);

    expect(disposed).toBe(1);
    expect(scopedState(ctx, "test.disposable", () => ({ fresh: true }))).toEqual({ fresh: true });
  });

  test("two contexts do not share search, brain, or watcher state", async () => {
    const first = fakeContext();
    const second = fakeContext();
    const session = Session.ID.make("ses_scope_shared");

    remember(first, session, { ...memoryOf(first, session), touched: 2 });
    const firstBuilt = await Effect.runPromise(Effect.scoped(Layer.build(brainAppLayer(first))));
    const secondBuilt = await Effect.runPromise(Effect.scoped(Layer.build(brainAppLayer(second))));
    const firstTrees = await Effect.runPromise(Effect.provideContext(BrainService, firstBuilt));
    await Effect.runPromise(firstTrees.rememberSeen("ses_scope_shared", "index-key"));
    const secondTrees = await Effect.runPromise(Effect.provideContext(BrainService, secondBuilt));
    driftedOf(first).set("/proj", "9.9.9");

    expect(memoriesOf(first).has(session)).toBe(true);
    expect(memoriesOf(second).has(session)).toBe(false);
    expect(await Effect.runPromise(secondTrees.seenKey("ses_scope_shared"))).toBeUndefined();
    expect(driftedOf(second).has("/proj")).toBe(false);
  });
});

describe("the storage semaphores stay process-wide", () => {
  test("papercuts and the nocturna ledger each export one lock for the whole process", async () => {
    const firstPapercuts = await import("../../tools/definitions/papercuts/store");
    const firstLedger = await import("../../tools/definitions/nocturna/ledger");
    expect(papercutsWriteLock).toBe(firstPapercuts.writeLock);
    expect(ledgerWriteLock).toBe(firstLedger.writeLock);
    expect(papercutsWriteLock).not.toBe(ledgerWriteLock);
  });

  test("each lock names the host storage surface and the exception", async () => {
    for (const path of [
      new URL("../../tools/definitions/papercuts/store.ts", import.meta.url),
      new URL("../../tools/definitions/nocturna/ledger.ts", import.meta.url),
      new URL("../../tools/definitions/search/measure.ts", import.meta.url),
    ]) {
      const source = await Bun.file(path).text();
      expect(source).toContain("packages/plugin/src/effect/storage.ts");
      expect(source).toContain(`v${HOST_VERSION}`);
      expect(source).toContain("no compare-and-set");
      expect(source).toContain("#226");
    }
  });
});
