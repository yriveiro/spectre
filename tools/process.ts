import { Context, Effect, Layer, Schema } from "effect";

export interface ProcessRun {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  readonly env?: Record<string, string | undefined>;
}

export interface ProcessResult {
  readonly out: string;
  readonly err: string;
  readonly code: number;
}

export class SpawnError extends Schema.TaggedError<SpawnError>()("Process.SpawnError", {
  command: Schema.String,
  cwd: Schema.String,
  message: Schema.String,
}) {}

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

const runProcess = Effect.fn("Process.run")(function* (input: ProcessRun) {
  const spawnFailure = (cause: unknown) =>
    new SpawnError({ command: input.command, cwd: input.cwd, message: messageOf(cause) });
  const proc = yield* Effect.try({
    try: () =>
      Bun.spawn([input.command, ...input.args], {
        cwd: input.cwd,
        stdout: "pipe",
        stderr: "pipe",
        ...(input.env === undefined ? {} : { env: input.env }),
      }),
    catch: spawnFailure,
  });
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
  }
>()("spectre/Process") {
  static readonly layer = Layer.succeed(Process)({ run: runProcess });
}
