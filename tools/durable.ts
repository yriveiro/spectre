import type { Schema } from "effect";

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
