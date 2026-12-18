import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Tool } from "@opencode/plugin/effect";
import { Effect, type Schema } from "effect";
import { pr } from "#tools/definitions/pr";
import {
  cancelJob,
  type JobData,
  jobCount,
  jobMarkerPath,
  MARKER_TTL_MS,
  startJob,
  waitJob,
} from "#tools/jobs";
import { ripwire } from "../../tools/definitions/search/ripwire";
import { fields } from "../pr-fields";
import { cleanupDirs, makeBin, PROJECT, readingContext, tempDir, withBinary } from "../search/host";
import { toolContext } from "../tool-context";
import { prContext } from "./host";

const REPO_ROOT = join(import.meta.dir, "..", "..");
const FRESH_WAIT = join(import.meta.dir, "fresh-wait.ts");

const context = toolContext("ses_durable_lifecycle");

const start = <I extends Schema.Json, O>(
  input: I,
  work: (input: I) => Promise<O>,
): Promise<JobData<I>> =>
  Effect.runPromise(startJob(input, (one) => Effect.promise(() => work(one))));
const wait = <I extends Schema.Json, O>(
  data: JobData<I>,
  work: (input: I) => Promise<O>,
): Promise<O> => Effect.runPromise(waitJob(data, (one) => Effect.promise(() => work(one))));
const cancel = (data: { readonly job: string }): Promise<void> =>
  Effect.runPromise(cancelJob(data));

afterEach(cleanupDirs);

const phases = (tool: { readonly execute: unknown }) => {
  const found = Tool.durablePhases(tool.execute);
  if (found === undefined) throw new Error("expected durable phases");
  return found as unknown as {
    start: (input: never, context: Tool.Context) => Effect.Effect<never, Tool.Error>;
    wait: (
      data: never,
      context: Tool.Context,
    ) => Effect.Effect<{ output: Record<string, unknown> }, Tool.Error>;
    cancel: (data: never, context: Tool.Context) => Effect.Effect<void, Tool.Error>;
  };
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const waitFor = async (check: () => Promise<boolean>, timeoutMs = 4_000): Promise<boolean> => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await check()) return true;
    await Bun.sleep(20);
  }
  return false;
};

describe("a durable job never runs its work twice", () => {
  test("start then wait in the same process spawns once", async () => {
    let spawns = 0;
    const data = await start({ n: 2 }, async (input) => {
      spawns += 1;
      return { n: input.n };
    });

    const value = await wait(data, async () => {
      spawns += 1;
      return { n: -1 };
    });

    expect(value).toEqual({ n: 2 });
    expect(spawns).toBe(1);
  });

  test("a fresh process returns the completed marker without re-spawning", async () => {
    const dir = tempDir();
    const counter = join(dir, "counter");
    const out = join(dir, "out.json");
    await Bun.write(counter, "0");

    let spawns = 0;
    const data = await start({ n: 3 }, async (input) => {
      spawns += 1;
      await Bun.write(counter, String(Number(await Bun.file(counter).text()) + 1));
      return { at: "parent", n: input.n };
    });
    const first = await wait(data, async () => {
      spawns += 1;
      return { at: "same-process", n: -1 };
    });
    expect(first).toEqual({ at: "parent", n: 3 });
    expect(spawns).toBe(1);

    const child = Bun.spawn([process.execPath, FRESH_WAIT, JSON.stringify(data), counter, out], {
      cwd: REPO_ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) throw new Error(`fresh wait failed (${code}): ${stderr || stdout}`);

    const result = JSON.parse(await Bun.file(out).text()) as {
      readonly ok: boolean;
      readonly value?: unknown;
      readonly spawns?: number;
    };
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ at: "parent", n: 3 });
    expect(result.spawns).toBe(0);
    expect(await Bun.file(counter).text()).toBe("1");
  });

  test("a marker older than the TTL is ignored, deleted, and the work runs once", async () => {
    const dir = tempDir();
    const counter = join(dir, "counter");
    const out = join(dir, "out.json");
    await Bun.write(counter, "0");

    const data = await start({ n: 5 }, async () => {
      await Bun.write(counter, String(Number(await Bun.file(counter).text()) + 1));
      return { at: "parent" };
    });
    await wait(data, async () => ({ at: "same-process" }));

    const path = jobMarkerPath(data.job);
    if (path === undefined) throw new Error("expected a marker path");
    const marker = JSON.parse(await Bun.file(path).text()) as Record<string, unknown>;
    await Bun.write(path, JSON.stringify({ ...marker, at: Date.now() - MARKER_TTL_MS - 1 }));

    const child = Bun.spawn([process.execPath, FRESH_WAIT, JSON.stringify(data), counter, out], {
      cwd: REPO_ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) throw new Error(`fresh wait failed (${code}): ${stderr || stdout}`);

    const result = JSON.parse(await Bun.file(out).text()) as {
      readonly ok: boolean;
      readonly value?: unknown;
      readonly spawns?: number;
    };
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ at: "child" });
    expect(result.spawns).toBe(1);
    expect(await Bun.file(counter).text()).toBe("2");
    expect(await Bun.file(path).exists()).toBe(false);
  });

  test("start then cancel aborts the work and a late wait never re-runs it", async () => {
    const before = jobCount();
    let spawns = 0;
    let aborted = false;
    const data = await Effect.runPromise(
      startJob({ n: 4 }, () =>
        Effect.gen(function* () {
          yield* Effect.sync(() => {
            spawns += 1;
          });
          return yield* Effect.never.pipe(
            Effect.onInterrupt(() =>
              Effect.sync(() => {
                aborted = true;
              }),
            ),
          );
        }),
      ),
    );

    const cancelled = await Promise.race([
      cancel(data).then(() => "cancelled" as const),
      Bun.sleep(1_000).then(() => "timeout" as const),
    ]);

    expect(cancelled).toBe("cancelled");
    expect(aborted).toBe(true);
    expect(jobCount()).toBe(before);

    const outcome = await wait(data, async () => {
      spawns += 1;
      return -1;
    }).catch((error: unknown) => error);
    expect(outcome).toBeInstanceOf(Error);
    expect(spawns).toBe(1);
  });
});

describe("a settled job does not stay in the live map", () => {
  test("a successful start then wait returns the map to its baseline", async () => {
    const before = jobCount();
    const data = await start({ n: 1 }, async (input) => ({ n: input.n }));
    expect(jobCount()).toBe(before + 1);

    const value = await wait(data, async () => ({ n: -1 }));

    expect(value).toEqual({ n: 1 });
    expect(jobCount()).toBe(before);
  });

  test("a failing start then wait returns the map to its baseline", async () => {
    const before = jobCount();
    const data = await start({ n: 2 }, async () => {
      throw new Error("the work failed");
    });

    const outcome = await wait(data, async () => -1).catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toBe("the work failed");
    expect(jobCount()).toBe(before);
  });

  test("a pending job keeps its entry until it settles", async () => {
    const before = jobCount();
    const data = await Effect.runPromise(startJob({ n: 3 }, () => Effect.never));

    expect(jobCount()).toBe(before + 1);

    await cancel(data);
    expect(jobCount()).toBe(before);
  });

  test("a second wait returns the value from the marker and never re-runs the work", async () => {
    const before = jobCount();
    let spawns = 0;
    const data = await start({ n: 4 }, async (input) => {
      spawns += 1;
      return input.n * 3;
    });

    const first = await wait(data, async () => {
      spawns += 1;
      return -1;
    });
    expect(first).toBe(12);
    expect(jobCount()).toBe(before);

    const second = await wait(data, async () => {
      spawns += 1;
      return -1;
    });
    expect(second).toBe(12);
    expect(spawns).toBe(1);
  });
});

describe("cancel kills the child the consumer spawned", () => {
  test("a cancelled ripwire check kills its running child", async () => {
    const dir = tempDir();
    const pidFile = join(dir, "child.pid");
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
echo $$ > "${pidFile}"
exec sleep 30
`);

    await withBinary(bin, async () => {
      const ctx = readingContext(PROJECT, new Map(), dir);
      const found = phases(ripwire(ctx));
      const data = await Effect.runPromise(
        found.start({ action: "check", paths: ["src/one.ts"] } as never, context),
      );

      const wrote = await waitFor(async () => Bun.file(pidFile).exists());
      expect(wrote).toBe(true);
      const pid = Number((await Bun.file(pidFile).text()).trim());
      expect(pid).toBeGreaterThan(0);
      expect(alive(pid)).toBe(true);

      await Effect.runPromise(found.cancel(data, context));

      const died = await waitFor(async () => !alive(pid));
      expect(died).toBe(true);
    });
  });

  test("a cancelled pack kills its running child", async () => {
    const dir = tempDir();
    const pidFile = join(dir, "child.pid");
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
echo $$ > "${pidFile}"
exec sleep 30
`);

    await withBinary(bin, async () => {
      const ctx = readingContext(PROJECT, new Map(), dir);
      const found = phases(ripwire(ctx));
      const data = await Effect.runPromise(
        found.start(
          { action: "pack", task: "pack before fan-out", partition: 2 } as never,
          context,
        ),
      );

      const wrote = await waitFor(async () => Bun.file(pidFile).exists());
      expect(wrote).toBe(true);
      const pid = Number((await Bun.file(pidFile).text()).trim());
      expect(pid).toBeGreaterThan(0);
      expect(alive(pid)).toBe(true);

      await Effect.runPromise(found.cancel(data, context));

      const died = await waitFor(async () => !alive(pid));
      expect(died).toBe(true);
    });
  });
});

describe("a pr payload round-trips through the wire", () => {
  test("compose decodes the suspended data and answers the same", async () => {
    const tool = pr(prContext());
    const found = phases(tool);
    const data = await Effect.runPromise(
      found.start({ ...fields(), action: "compose" } as never, context),
    );
    const wire = JSON.parse(JSON.stringify(data)) as {
      readonly input: unknown;
    };

    const done = await Effect.runPromise(
      found.wait({ job: `job_rt_${crypto.randomUUID()}`, input: wire.input } as never, context),
    );

    expect(done.output).toEqual({
      status: "composed",
      title: "feat(spectre): compose the pull request title from fields",
      body: expect.stringContaining("## Summary"),
    });
  });
});
