import { Effect } from "effect";
import { Process } from "#tools/process";

export type Run =
  | { readonly ran: true; readonly out: string; readonly err: string; readonly code: number }
  | { readonly ran: false; readonly err: string };

export const spawn = Effect.fn("spectre.pr.api.spawn")(function* (
  cwd: string,
  args: ReadonlyArray<string>,
  stdin?: string,
) {
  const process = yield* Process;
  const ran = yield* Effect.result(
    process.run({
      command: "gh",
      args,
      cwd,
      env: { ...Bun.env, GIT_TERMINAL_PROMPT: "0" },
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

export const why = (run: Run): string => {
  if (!run.ran) return run.err;
  return run.err === "" ? `exited ${run.code} with no message` : run.err;
};

export const messageLine = (run: Run): string => why(run).split("\n")[0] ?? "gh failed";

export const parseJson = (out: string): unknown => {
  try {
    return JSON.parse(out);
  } catch {
    return undefined;
  }
};

export const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

export const API_VERSION = "X-GitHub-Api-Version";
export const API_VERSION_VALUE = "2026-03-10";

export const apiGet = (cwd: string, path: string) =>
  spawn(cwd, ["api", "-H", `${API_VERSION}: ${API_VERSION_VALUE}`, path]);

export const apiSend = (cwd: string, method: string, path: string, body: unknown) =>
  spawn(
    cwd,
    ["api", "-H", `${API_VERSION}: ${API_VERSION_VALUE}`, "-X", method, path, "--input", "-"],
    JSON.stringify(body),
  );
