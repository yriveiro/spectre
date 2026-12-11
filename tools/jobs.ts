import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Tool } from "@opencode/plugin/effect";
import { Cause, Effect, Exit, Fiber, Schema } from "effect";

type Settled<O> =
  | { readonly ok: true; readonly value: O }
  | { readonly ok: false; readonly message: string };

const fibers = new Map<string, Fiber.Fiber<unknown, unknown>>();
const cancelled = new Set<string>();
let seq = 0;

/**
 * A suspended Code Mode call resumes in a process that never held the running
 * fiber. The completed outcome is therefore mirrored to a small file keyed by
 * the job id, so `wait` returns it instead of running the work again. The file
 * is a cache: a missing, unreadable, or expired marker falls back to running the
 * work. A marker is kept for a day and deleted when a read finds it older.
 */
export const MARKER_TTL_MS = 24 * 60 * 60 * 1_000;
const MARKER_DIR = join(Bun.env.TMPDIR ?? "/tmp", "spectre-durable");
const JOB_ID = /^job_[A-Za-z0-9_]+$/;

const MarkerOutcome = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), value: Schema.Json }),
  Schema.Struct({ ok: Schema.Literal(false), message: Schema.String }),
]);

const Marker = Schema.Struct({ at: Schema.Number, outcome: MarkerOutcome });

export const jobMarkerPath = (job: string): string | undefined =>
  JOB_ID.test(job) ? join(MARKER_DIR, `${job}.json`) : undefined;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const settledToOutcome = <O>(settled: Settled<O>): Schema.Schema.Type<typeof MarkerOutcome> =>
  settled.ok
    ? { ok: true, value: settled.value as Schema.Json }
    : { ok: false, message: settled.message };

const writeMarker = Effect.fn("spectre.jobs.marker.write")(function* (
  job: string,
  outcome: Schema.Schema.Type<typeof MarkerOutcome>,
) {
  const path = jobMarkerPath(job);
  if (path === undefined) return;
  yield* Effect.result(
    Effect.tryPromise({
      try: async () => {
        await mkdir(MARKER_DIR, { recursive: true });
        await Bun.write(path, JSON.stringify({ at: Date.now(), outcome }));
      },
      catch: (cause) => cause,
    }),
  );
});

const readMarker = Effect.fn("spectre.jobs.marker.read")(function* (job: string) {
  const path = jobMarkerPath(job);
  if (path === undefined) return undefined;
  const file = Bun.file(path);
  const present = yield* Effect.result(
    Effect.tryPromise({ try: () => file.exists(), catch: (cause) => cause }),
  );
  if (present._tag === "Failure" || !present.success) return undefined;
  const text = yield* Effect.result(
    Effect.tryPromise({ try: () => file.text(), catch: (cause) => cause }),
  );
  if (text._tag === "Failure") return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(text.success);
  } catch {
    yield* Effect.result(
      Effect.tryPromise({ try: () => rm(path, { force: true }), catch: (cause) => cause }),
    );
    return undefined;
  }
  const decoded = yield* Effect.result(Schema.decodeUnknownEffect(Marker)(raw));
  if (decoded._tag === "Failure") return undefined;
  if (Date.now() - decoded.success.at > MARKER_TTL_MS) {
    yield* Effect.result(
      Effect.tryPromise({ try: () => rm(path, { force: true }), catch: (cause) => cause }),
    );
    return undefined;
  }
  return decoded.success.outcome;
});

const writeSettled = <O, E>(job: string, exit: Exit.Exit<O, E>) =>
  Effect.gen(function* () {
    if (cancelled.has(job)) return;
    const settled: Settled<O> = Exit.isSuccess(exit)
      ? { ok: true, value: exit.value }
      : { ok: false, message: messageOf(Cause.squash(exit.cause)) };
    yield* writeMarker(job, settledToOutcome(settled));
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

export const startJob = <I extends Schema.Json, O, E>(
  input: I,
  work: (input: I) => Effect.Effect<O, E>,
): Effect.Effect<JobData<I>, never, never> =>
  Effect.sync(() => {
    const job = `job_${process.pid}_${Date.now().toString(36)}_${seq++}`;
    const fiber = Effect.runFork(
      work(input).pipe(Effect.onExit((exit) => writeSettled(job, exit))),
    );
    fibers.set(job, fiber as Fiber.Fiber<unknown, unknown>);
    return { job, input };
  });

export const waitJob = <I extends Schema.Json, O, E>(
  data: JobData<I>,
  work: (input: I) => Effect.Effect<O, E>,
): Effect.Effect<O, E | Tool.Error, never> =>
  Effect.gen(function* () {
    const record = fibers.get(data.job);
    if (record !== undefined) {
      const exit = yield* Fiber.await(record as Fiber.Fiber<O, E>);
      fibers.delete(data.job);
      cancelled.delete(data.job);
      if (Exit.isSuccess(exit)) return exit.value;
      return yield* Effect.failCause(exit.cause);
    }

    const marked = yield* readMarker(data.job);
    if (marked !== undefined) {
      if (!marked.ok) return yield* Effect.fail(new Tool.Error({ message: marked.message }));
      return marked.value as O;
    }

    // No live job and no completed marker: this work never finished, so run it.
    return yield* work(data.input);
  });

export const cancelJob = (data: { readonly job: string }): Effect.Effect<void, never, never> =>
  Effect.gen(function* () {
    const record = fibers.get(data.job);
    fibers.delete(data.job);
    if (record !== undefined) {
      cancelled.add(data.job);
      yield* Fiber.interrupt(record);
    }
    yield* writeMarker(data.job, { ok: false, message: "the job was cancelled" });
    cancelled.delete(data.job);
  });

export const jobCount = (): number => fibers.size;

type PhaseOptions<I, P, O, C> = {
  readonly codec: PayloadCodec<P>;
  readonly make: (input: I) => P;
  readonly work: (payload: P, context: C) => Effect.Effect<O, Tool.Error>;
};

export const jobPhases = <I, P, O, C>(options: PhaseOptions<I, P, O, C>) => {
  const { codec, make, work } = options;
  return {
    start: (input: I, context: C): Effect.Effect<JobData<Schema.Json>> =>
      Effect.gen(function* () {
        const encoded = codec.encode(make(input));
        return yield* startJob(encoded, (json) => work(codec.decode(json), context));
      }),
    wait: (data: JobData<Schema.Json>, context: C): Effect.Effect<O, Tool.Error> =>
      waitJob(data, (json) => work(codec.decode(json), context)),
    cancel: (data: { readonly job: string }): Effect.Effect<void> => cancelJob(data),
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
