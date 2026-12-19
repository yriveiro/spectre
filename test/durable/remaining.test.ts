import { afterEach, describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { DateTime, Effect, Layer, type Schema } from "effect";
import { brainAppLayer } from "#tools/definitions/brain";
import { canvases, canvasLayer } from "#tools/definitions/canvas";
import { nocturnaAppLayer } from "#tools/definitions/nocturna";

const canvasContext = (ctx: Plugin.Context, clock?: () => number) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        return yield* Layer.build(
          Layer.mergeAll(
            canvasLayer(ctx, clock ?? Date.now),
            brainAppLayer(ctx),
            nocturnaAppLayer(ctx),
          ),
        );
      }),
    ),
  );

import { nocturnaTool } from "#tools/definitions/nocturna";
import { recordsOf } from "../../tools/definitions/search/measure";
import { ripwire } from "../../tools/definitions/search/ripwire";
import { memoriesOf } from "../../tools/definitions/search/state";
import { allowPermission } from "../permission";
import {
  cleanupDirs,
  makeBin,
  makeStorage,
  PROJECT,
  readingContext,
  tempDir,
  withBinary,
} from "../search/host";
import { toolContext } from "../tool-context";

const NOCTURNA_PROJECT = "proj_durable_nocturna";
const NOW = 1_800_000_000_000;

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

const run = <A>(effect: Effect.Effect<A, Tool.Error>) => Effect.runPromise(effect);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const nocturnaHost = () => {
  const store = new Map<string, Schema.Json>();
  const rows = new Map([
    [
      "ses_target",
      {
        id: "ses_target",
        projectID: NOCTURNA_PROJECT,
        cost: 0,
        tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
        time: {
          created: DateTime.makeUnsafe(NOW - 2_000),
          updated: DateTime.makeUnsafe(NOW - 1_000),
        },
      },
    ],
    [
      "ses_caller",
      {
        id: "ses_caller",
        projectID: NOCTURNA_PROJECT,
        cost: 0,
        tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
        time: {
          created: DateTime.makeUnsafe(NOW - 3_000),
          updated: DateTime.makeUnsafe(NOW - 2_000),
        },
      },
    ],
  ]);
  const ctx = {
    location: {
      directory: "/repo",
      project: { id: NOCTURNA_PROJECT, directory: "/repo", canonical: "/repo" },
    },
    storage: makeStorage(store),
    session: {
      list: () =>
        Effect.succeed({
          data: [...rows.values()].toSorted(
            (left, right) =>
              Number(right.time.updated.epochMilliseconds) -
              Number(left.time.updated.epochMilliseconds),
          ),
          cursor: {},
        }),
      get: ({ sessionID }: { readonly sessionID: string }) => {
        const found = rows.get(sessionID);
        return found === undefined
          ? Effect.fail(new Error(`missing: ${sessionID}`))
          : Effect.succeed(found);
      },
      context: () => Effect.succeed([]),
    },
  } as unknown as Plugin.Context;
  return { ctx, store };
};

const canvasHost = (calls: Array<string>) => {
  const info = {
    id: "art_durable",
    provider: "local",
    title: "Durable report",
    entry: "index.html",
    url: "/api/experimental/artifacts/art_durable/view/",
    time: { created: 1, updated: 1 },
  };
  const artifactTool = {
    id: "opencode_artifact_create",
    name: "artifact_create",
    description: "",
    input: {},
    options: { namespace: "opencode", codemode: true },
    execute: () => Effect.succeed({ output: info }),
  } as unknown as Tool.Info & { readonly id: string };
  const directory = tempDir();
  const ctx = {
    permission: allowPermission(),
    location: { directory, project: { id: "p", directory, canonical: directory } },
    tool: { list: () => Effect.succeed([artifactTool]) },
  } as unknown as Plugin.Context;
  const hostContext = toolContext("ses_durable_canvas");
  const calling = {
    ...hostContext,
    tool: {
      call: (name: string) => {
        calls.push(name);
        return Effect.succeed({ output: info });
      },
    },
  } as unknown as Tool.Context;
  return { ctx, context: calling };
};

describe("nocturna, ripwire, and canvas declare durable phases", () => {
  test("all three expose start, wait, and cancel", () => {
    const nocturna = phases(nocturnaTool({} as Plugin.Context));
    const check = phases(ripwire({} as Plugin.Context));
    const canvas = phases(canvases({} as Plugin.Context));
    for (const found of [nocturna, check, canvas]) {
      expect(typeof found.start).toBe("function");
      expect(typeof found.wait).toBe("function");
      expect(typeof found.cancel).toBe("function");
    }
  });
});

describe("nocturna across a suspend", () => {
  test("start then wait returns the digest, a fresh-process wait re-runs the same data, and a mark writes one key", async () => {
    const { ctx, store } = nocturnaHost();
    const found = phases(nocturnaTool(ctx, () => NOW));
    const nocturnaContext = toolContext("ses_caller");

    const data = await run(found.start({ days: 7 } as never, nocturnaContext));
    const first = await run(found.wait(data, nocturnaContext));
    expect(first.output.status).toBe("collected");
    const sessions = first.output.sessions;
    expect(Array.isArray(sessions)).toBe(true);
    expect((sessions as ReadonlyArray<Record<string, unknown>>).map((one) => one.id)).toEqual([
      "ses_target",
    ]);

    const wire = JSON.parse(
      JSON.stringify({ job: "job_absent_nocturna", input: (data as { input: unknown }).input }),
    );
    const fresh = await run(found.wait(wire as never, nocturnaContext));
    expect(fresh.output).toEqual(first.output);

    const markOne = await run(
      found.start({ action: "mark", sessions: ["ses_target"] } as never, nocturnaContext),
    );
    const marked = await run(found.wait(markOne, nocturnaContext));
    expect(marked.output).toMatchObject({ status: "marked", marked: 1 });

    const markTwo = await run(
      found.start({ action: "mark", sessions: ["ses_target"] } as never, nocturnaContext),
    );
    const again = await run(found.wait(markTwo, nocturnaContext));
    expect(again.output).toMatchObject({ status: "marked", marked: 0 });

    const ledgerKey = `nocturna:${NOCTURNA_PROJECT}`;
    expect([...store.keys()].filter((key) => key === ledgerKey)).toHaveLength(1);
    const ledger = store.get(ledgerKey);
    expect(isRecord(ledger)).toBe(true);
    const entries = (ledger as Record<string, unknown>).entries;
    expect(Array.isArray(entries)).toBe(true);
    expect(entries as ReadonlyArray<unknown>).toHaveLength(1);
  });
});

describe("ripwire across a suspend", () => {
  afterEach(cleanupDirs);

  test("a completed check records once, and a fresh-process wait re-runs without double-counting", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--quality-delta"*)
    printf '%s' '<quality-delta baseline="git-HEAD" regressions="0" gating="0" new-symbol="0" at="deadbeef"/>'
    exit 0
    ;;
  *"--test-gate="*)
    printf '%s' '{"tests_to_run":[{"p":"test/one.test.ts","hops":1}]}'
    exit 0
    ;;
esac
exit 1
`);

    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const found = phases(ripwire(ctx));
      const checkContext = toolContext("ses_durable_check");
      const session = checkContext.sessionID;

      const data = await run(
        found.start({ action: "check", paths: ["src/one.ts"] } as never, checkContext),
      );
      const first = await run(found.wait(data, checkContext));
      expect(first.output.status).toBe("ok");

      const before = await Effect.runPromise(recordsOf(makeStorage(values), PROJECT));
      const row = before.find((one) => one.session === session);
      expect(row?.lookups).toBe(1);

      memoriesOf(ctx).delete(session);
      const wire = JSON.parse(
        JSON.stringify({ job: "job_absent_ripwire", input: (data as { input: unknown }).input }),
      );
      const fresh = await run(found.wait(wire as never, checkContext));
      expect(fresh.output).toEqual(first.output);

      const after = await Effect.runPromise(recordsOf(makeStorage(values), PROJECT));
      const replay = after.find((one) => one.session === session);
      expect(replay?.lookups).toBe(1);
      expect(after).toHaveLength(before.length);
      memoriesOf(ctx).delete(session);
    });
  });

  test("a completed pack records one pack, and a fresh-process wait re-runs without double-counting", async () => {
    const dir = tempDir();
    const packet = `<ctx-partitions schema="ripwire.pack-task/v1" partitions="2" requested="2" overlap_max="0.000" overlap_mean="0.000" shared_symbols="0" union_symbols="27" core_symbols="6" modules="19" total_bytes="40"><bundle role="core">core</bundle><bundle role="partition" i="1">one</bundle><bundle role="partition" i="2">two</bundle></ctx-partitions>`;
    const packetFile = `${dir}/pack.xml`;
    await Bun.write(packetFile, packet);
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--pack-task="*)
    cat '${packetFile}'
    exit 0
    ;;
esac
exit 1
`);

    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const found = phases(ripwire(ctx));
      const packContext = toolContext("ses_durable_pack");
      const session = packContext.sessionID;

      const data = await run(
        found.start(
          { action: "pack", task: "pack before fan-out", partition: 2 } as never,
          packContext,
        ),
      );
      const first = await run(found.wait(data, packContext));
      expect(first.output).toMatchObject({
        action: "pack",
        status: "packed",
        partitions: 2,
        requested: 2,
      });

      const before = await Effect.runPromise(recordsOf(makeStorage(values), PROJECT));
      const row = before.find((one) => one.session === session);
      expect(row?.packed).toBe(1);
      expect(row?.lookups).toBe(1);

      memoriesOf(ctx).delete(session);
      const wire = JSON.parse(
        JSON.stringify({ job: "job_absent_ripwire", input: (data as { input: unknown }).input }),
      );
      const fresh = await run(found.wait(wire as never, packContext));
      expect(fresh.output).toEqual(first.output);

      const after = await Effect.runPromise(recordsOf(makeStorage(values), PROJECT));
      const replay = after.find((one) => one.session === session);
      expect(replay?.packed).toBe(1);
      expect(replay?.lookups).toBe(1);
      expect(after).toHaveLength(before.length);
      memoriesOf(ctx).delete(session);
    });
  });

  test("a completed review replays from wire input with the same answer and writes no usage", async () => {
    const dir = tempDir();
    const log = `${dir}/review.log`;
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
printf '%s' '<pr-context/>'
exit 0
`);
    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const found = phases(ripwire(ctx));
      const reviewContext = toolContext("ses_durable_review");
      const session = reviewContext.sessionID;

      const data = await run(
        found.start(
          { action: "review", verb: "pr-context", base: "HEAD~1" } as never,
          reviewContext,
        ),
      );
      const first = await run(found.wait(data, reviewContext));
      expect(first.output).toMatchObject({
        action: "review",
        verb: "pr-context",
        status: "ok",
        answer: "<pr-context/>",
      });
      expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
      expect(memoriesOf(ctx).has(session)).toBe(false);

      const wire = JSON.parse(
        JSON.stringify({
          job: "job_absent_ripwire_review",
          input: (data as { input: unknown }).input,
        }),
      );
      const fresh = await run(found.wait(wire as never, reviewContext));
      expect(fresh.output).toEqual(first.output);

      expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
      expect(memoriesOf(ctx).has(session)).toBe(false);
      const lines = (await Bun.file(log).text()).trim().split("\n");
      expect(lines).toEqual([`${dir} --pr-context=HEAD~1`, `${dir} --pr-context=HEAD~1`]);
    });
  });

  test("a completed map replays from wire input with the same answer and writes no usage", async () => {
    const dir = tempDir();
    const log = `${dir}/map.log`;
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s\\n' "$*" >> '${log}'
printf '%s' '<zoom/>'
exit 0
`);
    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const found = phases(ripwire(ctx));
      const mapContext = toolContext("ses_durable_map_view");
      const session = mapContext.sessionID;

      const data = await run(
        found.start({ action: "map", verb: "zoom", depth: 1 } as never, mapContext),
      );
      const first = await run(found.wait(data, mapContext));
      expect(first.output).toMatchObject({
        action: "map",
        verb: "zoom",
        status: "ok",
        answer: "<zoom/>",
      });
      expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
      expect(memoriesOf(ctx).has(session)).toBe(false);

      const wire = JSON.parse(
        JSON.stringify({
          job: "job_absent_ripwire_map",
          input: (data as { input: unknown }).input,
        }),
      );
      const fresh = await run(found.wait(wire as never, mapContext));
      expect(fresh.output).toEqual(first.output);

      expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
      expect(memoriesOf(ctx).has(session)).toBe(false);
      const lines = (await Bun.file(log).text()).trim().split("\n");
      expect(lines).toEqual([`${dir} --zoom=1`, `${dir} --zoom=1`]);
    });
  });
});

describe("canvas across a suspend", () => {
  afterEach(cleanupDirs);

  test("publish calls artifact_create once, and a fresh-process wait returns the stored id", async () => {
    const calls: Array<string> = [];
    const host = canvasHost(calls);
    const found = phases(canvases(host.ctx, await canvasContext(host.ctx, () => NOW)));

    const data = await run(
      found.start(
        {
          action: "publish",
          content: { kind: "report", title: "Durable report", markdown: "## Findings\n\nText." },
        } as never,
        host.context,
      ),
    );
    const first = await run(found.wait(data, host.context));
    expect(first.output).toMatchObject({ status: "published", id: "art_durable" });
    expect(calls).toEqual(["opencode_artifact_create"]);

    const wire = JSON.parse(JSON.stringify(data));
    const fresh = await run(found.wait(wire as never, host.context));
    expect(fresh.output).toEqual(first.output);
    expect(calls).toEqual(["opencode_artifact_create"]);
  });
});
