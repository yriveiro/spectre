import { Context, Effect, Layer, Schema } from "effect";

interface ProcessRun {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  readonly env?: Record<string, string | undefined>;
  readonly stdin?: string;
}

interface ProcessResult {
  readonly out: string;
  readonly err: string;
  readonly code: number;
}

export class SpawnError extends Schema.TaggedError<SpawnError>()("Process.SpawnError", {
  message: Schema.String,
}) {}

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

const runProcess = Effect.fn("Process.run")(function* (input: ProcessRun) {
  const spawnFailure = (cause: unknown) => new SpawnError({ message: messageOf(cause) });
  // Bun.spawn throws ENOENT synchronously from posix_spawn for a missing binary or cwd; the try maps it to SpawnError.
  const proc = yield* Effect.try({
    try: () =>
      Bun.spawn([input.command, ...input.args], {
        cwd: input.cwd,
        stdout: "pipe",
        stderr: "pipe",
        ...(input.env === undefined ? {} : { env: input.env }),
        ...(input.stdin === undefined ? {} : { stdin: "pipe" as const }),
      }),
    catch: spawnFailure,
  });
  const stdin = input.stdin;
  if (stdin !== undefined) {
    yield* Effect.try({
      try: () => {
        proc.stdin.write(stdin);
        proc.stdin.end();
      },
      catch: spawnFailure,
    });
  }
  const collected = Effect.tryPromise({
    try: async (): Promise<ProcessResult> => {
      const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { out, err, code };
    },
    catch: spawnFailure,
  });
  return yield* collected.pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        try {
          proc.kill();
        } catch {
          // The process already exited; interruption has nothing left to kill.
        }
      }),
    ),
  );
});

export class Process extends Context.Service<
  Process,
  {
    readonly run: (input: ProcessRun) => Effect.Effect<ProcessResult, SpawnError>;
    readonly available: (command: string) => Effect.Effect<boolean>;
  }
>()("spectre/Process") {
  static readonly layer = Layer.succeed(Process)({
    run: runProcess,
    available: (command) => Effect.sync(() => Bun.which(command) !== null),
  });
}
