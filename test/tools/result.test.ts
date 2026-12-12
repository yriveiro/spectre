import { describe, expect, test } from "bun:test";
import { Cause, Effect, Exit } from "effect";
import { degradeOr } from "../../tools/result";

describe("degradeOr cause semantics", () => {
  test("mixed typed+interrupt cause propagates as interruption, never the fallback", async () => {
    const mixed = Cause.combine(Cause.fail("typed"), Cause.interrupt(1));
    const exit = await Effect.runPromiseExit(
      degradeOr(Effect.failCause(mixed), () => Effect.succeed("fallback" as const)),
    );
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  });

  test("pure interrupt propagates", async () => {
    const exit = await Effect.runPromiseExit(
      degradeOr(Effect.interrupt, () => Effect.succeed("fallback" as const)),
    );
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  });

  test("die degrades through onFailure", async () => {
    const out = await Effect.runPromise(
      degradeOr(Effect.die(new Error("boom")), (cause) =>
        Effect.succeed(Cause.squash(cause) instanceof Error ? "degraded" : "other"),
      ),
    );
    expect(out).toBe("degraded");
  });

  test("typed failure degrades through onFailure", async () => {
    const out = await Effect.runPromise(
      degradeOr(Effect.fail("nope"), () => Effect.succeed("fallback" as const)),
    );
    expect(out).toBe("fallback");
  });
});
