import { afterEach, describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, type Schema } from "effect";
import { ripwire } from "../../tools/definitions/search";
import { recordsOf } from "../../tools/definitions/search/measure";
import { memoryOf } from "../../tools/definitions/search/state";
import {
  cleanupDirs,
  makeBin,
  makeStorage,
  PROJECT,
  readingContext,
  tempDir,
  toolContext,
  withBinary,
} from "./host";

const PACK_SHAPE =
  'pack needs a non-blank task and an integer partition from 2 to 16: tools.spectre.ripwire({ action: "pack", task: "<task>", partition: 2 })';

const GOOD_ATTRS = {
  partitions: "3",
  requested: "3",
  overlap_max: "0.000",
  overlap_mean: "0.000",
  shared_symbols: "0",
  union_symbols: "29",
  core_symbols: "6",
  modules: "29",
  total_bytes: "20233",
};

const packetWith = (attrs: Record<string, string>): string =>
  `<ctx-partitions schema="ripwire.pack-task/v1" ${Object.entries(attrs)
    .map(([key, value]) => `${key}="${value}"`)
    .join(" ")}><bundle role="core">core</bundle></ctx-partitions>`;

const GOOD_PACKET = packetWith(GOOD_ATTRS);

interface StubOptions {
  readonly packet?: string;
  readonly code?: number;
  readonly log?: string;
  readonly branch?: string;
}

const packStub = async (options: StubOptions): Promise<string> => {
  const packetFile = options.packet === undefined ? undefined : `${tempDir()}/pack.xml`;
  if (packetFile !== undefined) await Bun.write(packetFile, options.packet ?? "");
  const logLine = options.log === undefined ? "" : `printf '%s\\n' "$*" >> '${options.log}'\n`;
  const branch =
    options.branch ??
    `${packetFile === undefined ? "" : `cat '${packetFile}'`}\nexit ${options.code ?? 0}`;
  return makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
${logLine}case "$*" in
  *"--pack-task="*)
    ${branch}
    ;;
esac
exit 1
`);
};

const pack = async (
  ctx: Plugin.Context,
  input: Record<string, unknown>,
  session: string,
): Promise<{
  readonly result: { readonly content?: unknown };
  readonly output: Record<string, unknown>;
}> => {
  const result = await Effect.runPromise(
    ripwire(ctx).execute(input as never, toolContext(session)),
  );
  const output = result.output as Record<string, unknown> | undefined;
  if (output === undefined) throw new Error("expected pack output");
  return { result, output };
};

afterEach(cleanupDirs);

describe("action pack validates its input before spawning", () => {
  test("missing or blank task and bad partitions are refused naming the shape without a spawn", async () => {
    const dir = tempDir();
    const log = `${dir}/pack.log`;
    const bin = await packStub({ packet: GOOD_PACKET, code: 0, log });
    await withBinary(bin, async () => {
      const cases: ReadonlyArray<Record<string, unknown>> = [
        { action: "pack", partition: 2 },
        { action: "pack", task: "   ", partition: 2 },
        { action: "pack", task: "map", partition: 1 },
        { action: "pack", task: "map", partition: 17 },
        { action: "pack", task: "map", partition: 2.5 },
        { action: "pack", task: "map" },
      ];
      for (const [index, input] of cases.entries()) {
        const values = new Map<string, Schema.Json>();
        const ctx = readingContext(PROJECT, values, dir);
        const session = `ses_pack_invalid_${index}`;
        const { output } = await pack(ctx, input, session);
        expect(output.action).toBe("pack");
        expect(output.status).toBe("refused");
        expect(output.summary).toContain(PACK_SHAPE);
        expect(output.bytes).toBe(0);
        expect(output.answer).toBe("");
        expect(memoryOf(ctx, Session.ID.make(session)).packed).toBe(0);
        expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
      }
      const logged = (await Bun.file(log).exists()) ? await Bun.file(log).text() : "";
      expect(logged).toBe("");
    });
  });

  test("an absent binary answers absent without credit", async () => {
    const dir = tempDir();
    const missing = `${dir}/missing-ripwire`;
    await withBinary(missing, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const session = "ses_pack_absent";
      const { output } = await pack(ctx, { action: "pack", task: "map", partition: 2 }, session);
      expect(output.action).toBe("pack");
      expect(output.status).toBe("absent");
      expect(output.summary).toContain("Install it:");
      expect(output.bytes).toBe(0);
      expect(memoryOf(ctx, Session.ID.make(session)).packed).toBe(0);
      expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
    });
  });
});

describe("action pack parses an exit 0 packet and credits once", () => {
  test("fields, answer, summary, Memory.packed and usage packed are recorded", async () => {
    const dir = tempDir();
    const log = `${dir}/pack.log`;
    const bin = await packStub({ packet: GOOD_PACKET, code: 0, log });
    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const session = "ses_pack_ok";
      const { result, output } = await pack(
        ctx,
        { action: "pack", task: "pack before fan-out", partition: 3 },
        session,
      );

      expect(output).toMatchObject({
        action: "pack",
        status: "packed",
        partitions: 3,
        requested: 3,
        overlapMax: "0.000",
        overlapMean: "0.000",
        sharedSymbols: 0,
        unionSymbols: 29,
        coreSymbols: 6,
        modules: 29,
        totalBytes: 20233,
        bytes: new TextEncoder().encode(GOOD_PACKET).byteLength,
        answer: GOOD_PACKET,
        commands: [`${bin} ${dir} --pack-task=pack before fan-out --partition=3`],
      });
      expect(output.summary).toContain(
        "ripwire pack (packed): partitions=3 requested=3 overlap_max=0.000",
      );
      expect(result.content).toBe(`${output.summary}\n\n${output.answer}`);

      const id = Session.ID.make(session);
      expect(memoryOf(ctx, id).packed).toBe(1);
      expect(memoryOf(ctx, id).touched).toBe(1);
      const rows = await Effect.runPromise(recordsOf(makeStorage(values), PROJECT));
      const row = rows.find((one) => one.session === session);
      expect(row?.packed).toBe(1);
      expect(row?.lookups).toBe(1);

      const logged = await Bun.file(log).text();
      expect(logged).toContain("--pack-task=pack before fan-out");
      expect(logged).toContain("--partition=3");
    });
  });

  test("exit 1, unparsed output, and a mismatched packet credit nothing", async () => {
    const dir = tempDir();
    const cases = [
      {
        name: "exit1",
        options: { branch: 'echo "pack failed" >&2\nexit 1' } satisfies StubOptions,
        status: "refused",
        summary: "pack failed",
      },
      {
        name: "unparsed",
        options: { packet: "not a packet", code: 0 } satisfies StubOptions,
        status: "partial",
        summary: "",
      },
      {
        name: "mismatch",
        options: {
          packet: packetWith({ ...GOOD_ATTRS, partitions: "2", requested: "3" }),
          code: 0,
        } satisfies StubOptions,
        status: "partial",
        summary: "",
      },
    ];
    for (const [index, one] of cases.entries()) {
      const bin = await packStub(one.options);
      await withBinary(bin, async () => {
        const values = new Map<string, Schema.Json>();
        const ctx = readingContext(PROJECT, values, dir);
        const session = `ses_pack_fail_${index}`;
        const { output } = await pack(
          ctx,
          { action: "pack", task: "pack before fan-out", partition: 3 },
          session,
        );
        expect(output.action).toBe("pack");
        expect(output.status).toBe(one.status);
        if (one.summary !== "") expect(output.summary).toContain(one.summary);
        expect(output.bytes).toBe(0);
        expect(output.answer).toBe("");
        const id = Session.ID.make(session);
        expect(memoryOf(ctx, id).packed).toBe(0);
        expect(memoryOf(ctx, id).touched).toBe(0);
        expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
      });
    }
  });

  test("a timed out pack returns partial and credits nothing", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
exec sleep 30
`);
    await withBinary(bin, async () => {
      const values = new Map<string, Schema.Json>();
      const ctx = readingContext(PROJECT, values, dir);
      const session = "ses_pack_timeout";
      const { output } = await pack(ctx, { action: "pack", task: "map", partition: 2 }, session);
      expect(output.action).toBe("pack");
      expect(output.status).toBe("partial");
      expect(output.summary).toContain("did not answer within 20000ms.");
      expect(output.bytes).toBe(0);
      const id = Session.ID.make(session);
      expect(memoryOf(ctx, id).packed).toBe(0);
      expect(memoryOf(ctx, id).touched).toBe(0);
      expect(await Effect.runPromise(recordsOf(makeStorage(values), PROJECT))).toEqual([]);
    });
  }, 35_000);
});
