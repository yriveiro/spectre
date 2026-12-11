import { Effect, Layer } from "effect";
import { Process, SpawnError } from "#tools/process";

export type FakeSpawn = (
  program: string,
  args: ReadonlyArray<string>,
  stdin?: string,
) => Promise<
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string }
>;

export interface ProcessCall {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  readonly env: Record<string, string | undefined> | undefined;
  readonly stdin: string | undefined;
}

export const stubLayer = (fake: FakeSpawn, seen: Array<ProcessCall> = [], available = true) =>
  Layer.succeed(Process)({
    available: () => Effect.succeed(available),
    run: (input) => {
      seen.push({
        command: input.command,
        args: input.args,
        cwd: input.cwd,
        env: input.env,
        stdin: input.stdin,
      });
      return Effect.tryPromise({
        try: async () => {
          const ran = await fake(input.command, input.args, input.stdin);
          if (!ran.ran) throw new SpawnError({ message: ran.err });
          return { out: ran.out, err: ran.err, code: ran.code };
        },
        catch: (cause) =>
          cause instanceof SpawnError
            ? cause
            : new SpawnError({
                message: cause instanceof Error ? cause.message : String(cause),
              }),
      });
    },
  });

export const ask = <A>(
  program: Effect.Effect<A, never, Process>,
  fake: FakeSpawn,
  available = true,
) => Effect.runPromise(program.pipe(Effect.provide(stubLayer(fake, [], available))));
