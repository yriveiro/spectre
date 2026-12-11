import { describe, expect, test } from "bun:test";
import { Effect, Exit, Fiber, Layer } from "effect";
import { Git } from "#tools/git";
import { Process } from "#tools/process";

const TMP = Bun.env.TMPDIR ?? "/tmp";
const layer = Layer.mergeAll(Git.layer.pipe(Layer.provide(Process.layer)), Process.layer);

const run = <A, E>(program: Effect.Effect<A, E, Git | Process>) =>
  Effect.runPromise(program.pipe(Effect.provide(layer)));

describe("Process service", () => {
  test("collects stdout, stderr, and exit code", async () => {
    const process = await run(
      Effect.gen(function* () {
        const proc = yield* Process;
        return yield* proc.run({
          command: "printf",
          args: ["%s", "hello"],
          cwd: TMP,
        });
      }),
    );
    expect(process.out).toBe("hello");
    expect(process.code).toBe(0);
  });

  test("passes a replacement env to the child", async () => {
    const result = await run(
      Effect.gen(function* () {
        const proc = yield* Process;
        return yield* proc.run({
          command: "/usr/bin/env",
          args: [],
          cwd: TMP,
          env: { FOO: "bar", PATH: process.env.PATH ?? "" },
        });
      }),
    );
    expect(result.out).toContain("FOO=bar");
    expect(result.out).not.toContain("HOME=");
  });

  test("a missing cwd surfaces as a tagged SpawnError, not a defect", async () => {
    const result = await run(
      Effect.gen(function* () {
        const proc = yield* Process;
        return yield* Effect.result(
          proc.run({
            command: "printf",
            args: ["%s", "hello"],
            cwd: `${TMP}/spectre-process-missing-${process.pid}`,
          }),
        );
      }),
    );
    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure") expect(result.failure._tag).toBe("Process.SpawnError");
  });

  test("interrupting the fiber kills the child instead of abandoning it", async () => {
    const started = Date.now();
    const fiber = Effect.runFork(
      Effect.gen(function* () {
        const proc = yield* Process;
        return yield* proc.run({ command: "sleep", args: ["30"], cwd: TMP });
      }).pipe(Effect.provide(layer)),
    );
    await Bun.sleep(150);
    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        yield* Fiber.interrupt(fiber);
        return yield* Fiber.await(fiber);
      }),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    // The child was killed, so the fiber settles now, not at the 30s mark.
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});

describe("Git service", () => {
  test("trims output and passes the exit code through", async () => {
    const result = await run(
      Effect.gen(function* () {
        const git = yield* Git;
        return yield* git.run(TMP, ["--version"]);
      }),
    );
    expect(result.code).toBe(0);
    expect(result.out.startsWith("git version")).toBe(true);
    expect(result.out).toBe(result.out.trim());
  });
});
