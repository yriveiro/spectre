import { Tool } from "@opencode/plugin/effect";
import { Effect, type Schema } from "effect";

type Settled<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

const jobs = new Map<string, Promise<Settled<unknown>>>();
let seq = 0;

export type JobData = {
  readonly job: string;
  readonly input: Schema.Json;
};

export const startJob = <I, O>(input: I, work: (input: I) => Promise<O>): JobData => {
  const job = `job_${process.pid}_${Date.now().toString(36)}_${seq++}`;
  const running = work(input).then(
    (value): Settled<O> => ({ ok: true, value }),
    (error): Settled<O> => ({ ok: false, error }),
  );
  jobs.set(job, running);
  return { job, input: input as unknown as Schema.Json };
};

export const waitJob = async <I, O>(data: JobData, work: (input: I) => Promise<O>): Promise<O> => {
  const pending = jobs.get(data.job);
  if (pending === undefined) return work(data.input as unknown as I);
  const settled = await pending;
  if (!settled.ok) throw settled.error;
  return settled.value as O;
};

export const cancelJob = (data: { readonly job: string }): void => {
  jobs.delete(data.job);
};

export const jobCount = (): number => jobs.size;

export const jobPhases = <I, P, O, C>(
  make: (input: I) => P,
  work: (payload: P, context: C) => Promise<O>,
) => ({
  start: (input: I, context: C): Effect.Effect<JobData> =>
    Effect.sync(() => startJob(make(input), (payload) => work(payload, context))),
  wait: (data: JobData, context: C): Effect.Effect<O> =>
    Effect.promise(() => waitJob(data, (payload: P) => work(payload, context))),
  cancel: (data: { readonly job: string }): Effect.Effect<void> =>
    Effect.sync(() => cancelJob(data)),
});

type ToolDefinition = {
  readonly name: string;
  readonly description: string;
  readonly input: unknown;
  readonly output?: unknown;
  readonly options?: unknown;
};

export const durableTool = <I, P, O, D extends ToolDefinition>(
  definition: D,
  make: (input: I) => P,
  work: (payload: P, context: Tool.Context) => Promise<O>,
): D & { readonly execute: ReturnType<typeof Tool.durable> } =>
  ({
    ...definition,
    execute: Tool.durable(jobPhases(make, work) as unknown as Parameters<typeof Tool.durable>[0]),
  }) as unknown as D & { readonly execute: ReturnType<typeof Tool.durable> };
