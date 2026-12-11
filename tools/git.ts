import { Context, Effect, Layer } from "effect";
import { Process, type SpawnError } from "./process";

export interface GitRun {
  readonly out: string;
  readonly err: string;
  readonly code: number;
}

export type { SpawnError };

export class Git extends Context.Service<
  Git,
  {
    readonly run: (cwd: string, args: ReadonlyArray<string>) => Effect.Effect<GitRun, SpawnError>;
  }
>()("spectre/Git") {
  static readonly layer = Layer.effect(
    Git,
    Effect.gen(function* () {
      const process = yield* Process;
      const run = Effect.fn("Git.run")(function* (cwd: string, args: ReadonlyArray<string>) {
        const result = yield* process.run({ command: "git", args, cwd });
        return { out: result.out.trim(), err: result.err.trim(), code: result.code };
      });
      return { run };
    }),
  );
}
