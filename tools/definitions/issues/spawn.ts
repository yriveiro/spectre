import { Effect } from "effect";
import { Process } from "#tools/process";

export type Run =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

export const spawn = Effect.fn("spectre.issues.spawn")(function* (
  cwd: string,
  program: string,
  args: ReadonlyArray<string>,
  stdin?: string,
) {
  const process = yield* Process;
  const ran = yield* Effect.result(
    process.run({
      command: program,
      args,
      cwd,
      env: { ...Bun.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" },
      ...(stdin === undefined ? {} : { stdin }),
    }),
  );
  if (ran._tag === "Failure") return { ran: false as const, err: ran.failure.message };
  return {
    ran: true as const,
    out: ran.success.out.trim(),
    err: ran.success.err.trim(),
    code: ran.success.code,
  };
});

export const answered = (run: Run): run is Extract<Run, { readonly ran: true }> =>
  run.ran && run.code === 0;

export const why = (run: Run) =>
  !run.ran ? run.err : run.err === "" ? `exited ${run.code} with no message` : run.err;

export const rateLimited = (run: Run): boolean =>
  run.ran && /rate limit/i.test(`${run.out}\n${run.err}`);
