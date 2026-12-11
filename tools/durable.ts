import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";

type Settled<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

type JobRecord = {
  readonly promise: Promise<Settled<unknown>>;
  readonly abort: (reason?: unknown) => void;
  readonly cancel: () => void;
};

const jobs = new Map<string, JobRecord>();
let seq = 0;

/**
 * A suspended Code Mode call resumes in a process that never held the running
 * promise. The completed outcome is therefore mirrored to a small file keyed by
 * the job id, so `wait` returns it instead of running the work again. The file
 * is a cache: a missing, unreadable, or expired marker falls back to running the
 * work. A marker is kept for a day and deleted when a read finds it older.
 */
export const MARKER_TTL_MS = 24 * 60 * 60 * 1_000;
const MARKER_DIR = join(Bun.env.TMPDIR ?? "/tmp", "spectre-durable");
const JOB_ID = /^job_[A-Za-z0-9_]+$/;

type MarkerOutcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string };

type Marker = {
  readonly at: number;
  readonly outcome: MarkerOutcome;
};

export const jobMarkerPath = (job: string): string | undefined =>
  JOB_ID.test(job) ? join(MARKER_DIR, `${job}.json`) : undefined;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const writeMarker = async (job: string, outcome: MarkerOutcome): Promise<void> => {
  const path = jobMarkerPath(job);
  if (path === undefined) return;
  try {
    await mkdir(MARKER_DIR, { recursive: true });
    await Bun.write(path, JSON.stringify({ at: Date.now(), outcome } satisfies Marker));
  } catch {
    // The marker only saves a rerun. Losing it leaves the work runnable.
  }
};

const readMarker = async (job: string): Promise<MarkerOutcome | undefined> => {
  const path = jobMarkerPath(job);
  if (path === undefined) return undefined;
  const file = Bun.file(path);
  if (!(await file.exists())) return undefined;
  try {
    const marker = JSON.parse(await file.text()) as Partial<Marker>;
    const at = typeof marker.at === "number" ? marker.at : 0;
    const outcome = marker.outcome;
    const valid =
      outcome !== undefined && typeof outcome === "object" && typeof outcome.ok === "boolean";
    if (!valid || Date.now() - at > MARKER_TTL_MS) {
      await rm(path, { force: true });
      return undefined;
    }
    return outcome;
  } catch {
    try {
      await rm(path, { force: true });
    } catch {
      // An unreadable marker that cannot be deleted still reads as absent.
    }
    return undefined;
  }
};

/** Reject as soon as `signal` aborts, so a cancelled job settles without waiting on its work. */
const abortable = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error("the job was cancelled"));
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });

/**
 * One typed payload, encoded to the JSON the host stores for a suspended call
 * and decoded back when `wait` runs it in another process.
 */
export type PayloadCodec<P> = {
  readonly encode: (payload: P) => Schema.Json;
  readonly decode: (json: Schema.Json) => P;
};

export const jsonCodec = <S extends Schema.ConstraintCodec<unknown, unknown, never, never>>(
  schema: S,
): PayloadCodec<S["Type"]> => {
  const codec = Schema.toCodecJson(schema);
  return {
    encode: Schema.encodeSync(codec),
    decode: Schema.decodeUnknownSync(codec),
  };
};

export type JobData<P extends Schema.Json = Schema.Json> = {
  readonly job: string;
  readonly input: P;
};

export const startJob = <I extends Schema.Json, O>(
  input: I,
  work: (input: I, signal: AbortSignal) => Promise<O>,
): JobData<I> => {
  const job = `job_${process.pid}_${Date.now().toString(36)}_${seq++}`;
  const controller = new AbortController();
  let cancelled = false;
  const running = abortable(work(input, controller.signal), controller.signal)
    .then(
      (value): Settled<O> => ({ ok: true, value }),
      (error): Settled<O> => ({ ok: false, error }),
    )
    .then(async (settled) => {
      if (!cancelled) {
        await writeMarker(
          job,
          settled.ok
            ? { ok: true, value: settled.value }
            : { ok: false, message: messageOf(settled.error) },
        );
      }
      return settled;
    });
  jobs.set(job, {
    promise: running,
    abort: (reason) => controller.abort(reason),
    cancel: () => {
      cancelled = true;
    },
  });
  return { job, input };
};

export const waitJob = async <I extends Schema.Json, O>(
  data: JobData<I>,
  work: (input: I, signal: AbortSignal) => Promise<O>,
): Promise<O> => {
  const pending = jobs.get(data.job);
  if (pending !== undefined) {
    try {
      const settled = await pending.promise;
      if (!settled.ok) throw settled.error;
      return settled.value as O;
    } finally {
      jobs.delete(data.job);
    }
  }

  const marked = await readMarker(data.job);
  if (marked !== undefined) {
    if (!marked.ok) throw new Error(marked.message);
    return marked.value as O;
  }

  // No live job and no completed marker: this work never finished, so run it.
  return work(data.input, new AbortController().signal);
};

export const cancelJob = async (data: { readonly job: string }): Promise<void> => {
  const record = jobs.get(data.job);
  jobs.delete(data.job);
  if (record !== undefined) {
    record.cancel();
    record.abort(new Error("the job was cancelled"));
  }
  await writeMarker(data.job, { ok: false, message: "the job was cancelled" });
};

export const jobCount = (): number => jobs.size;

type PhaseOptions<I, P, O, C> = {
  readonly codec: PayloadCodec<P>;
  readonly make: (input: I) => P;
  readonly work: (payload: P, context: C, signal: AbortSignal) => Promise<O>;
};

export const jobPhases = <I, P, O, C>(options: PhaseOptions<I, P, O, C>) => {
  const { codec, make, work } = options;
  return {
    start: (input: I, context: C): Effect.Effect<JobData<Schema.Json>> =>
      Effect.sync(() => {
        const encoded = codec.encode(make(input));
        return startJob(encoded, (json, signal) => work(codec.decode(json), context, signal));
      }),
    wait: (data: JobData<Schema.Json>, context: C): Effect.Effect<O> =>
      Effect.promise(() =>
        waitJob(data, (json, signal) => work(codec.decode(json), context, signal)),
      ),
    cancel: (data: { readonly job: string }): Effect.Effect<void> =>
      Effect.promise(() => cancelJob(data)),
  };
};

type ToolDefinition = {
  readonly name: string;
  readonly description: string;
  readonly input: unknown;
  readonly output?: Tool.ValueSchema;
  readonly options?: unknown;
};

export const durableTool = <I, P, D extends ToolDefinition, O extends Tool.Result<D["output"]>>(
  definition: D,
  options: PhaseOptions<I, P, O, Tool.Context>,
): D & { readonly execute: Tool.Durable<I, D["output"], JobData<Schema.Json>> } => ({
  ...definition,
  execute: Tool.durable<I, D["output"], JobData<Schema.Json>>(jobPhases(options)),
});
