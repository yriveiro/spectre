export type Run =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

export type Spawn = (
  cwd: string,
  program: string,
  args: ReadonlyArray<string>,
  stdin?: string,
) => Promise<Run>;

export const spawn: Spawn = async (cwd, program, args, stdin) => {
  try {
    const proc = Bun.spawn([program, ...args], {
      cwd,
      stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" },
    });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { ran: true, out: out.trim(), err: err.trim(), code };
  } catch (cause) {
    return { ran: false, err: cause instanceof Error ? cause.message : String(cause) };
  }
};

export const answered = (run: Run): run is Extract<Run, { readonly ran: true }> =>
  run.ran && run.code === 0;

export const why = (run: Run) =>
  !run.ran ? run.err : run.err === "" ? `exited ${run.code} with no message` : run.err;
