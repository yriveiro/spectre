import { afterEach, describe, expect, test } from "bun:test";
import { Session } from "@opencode/schema/session";
import { Effect, Exit } from "effect";
import { ripwire } from "../../tools/definitions/search";
import {
  captureGuard,
  cleanupDirs,
  hostContext,
  makeBin,
  PROJECT,
  READY_BIN,
  tempDir,
  toolContext,
  toolEvent,
  withBinary,
} from "./host";

const PACK_ACTION = 'tools.spectre.ripwire({ action: "pack", task, partition })';

const PACK_PACKET = `<ctx-partitions schema="ripwire.pack-task/v1" partitions="2" requested="2" overlap_max="0.000" overlap_mean="0.000" shared_symbols="0" union_symbols="27" core_symbols="6" modules="19" total_bytes="40"><bundle role="core">core</bundle><bundle role="partition" i="1">one</bundle><bundle role="partition" i="2">two</bundle></ctx-partitions>`;

const packBin = async (): Promise<string> => {
  const packetFile = `${tempDir()}/pack.xml`;
  await Bun.write(packetFile, PACK_PACKET);
  return makeBin(`#!/bin/sh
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
};

const spawnEvent = (
  session: string,
  agent: string | undefined,
  id: string,
  extra: Record<string, unknown> = {},
) => toolEvent("subagent", { ...(agent === undefined ? {} : { agent }), ...extra }, session, id);

const sessionOf = (name: string): Session.ID => Session.ID.make(name);

afterEach(cleanupDirs);

describe("the fan-out gate counts worker spawns", () => {
  test("the four worker agents count and the third spawn refuses, while the fourth passes", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const ctx = hostContext(PROJECT, tempDir());
      const { callback, memories } = await captureGuard(undefined, undefined, ctx);
      const name = "ses_fanout_count";
      const id = sessionOf(name);

      const first = spawnEvent(name, "spectre", "call_fanout_1");
      const firstExit = await Effect.runPromiseExit(callback(first));
      expect(Exit.isSuccess(firstExit)).toBe(true);
      expect(memories.get(id)?.spawns).toBe(1);

      const second = spawnEvent(name, "spectre-lean", "call_fanout_2");
      const secondExit = await Effect.runPromiseExit(callback(second));
      expect(Exit.isSuccess(secondExit)).toBe(true);
      expect(memories.get(id)?.spawns).toBe(2);

      const third = spawnEvent(name, "operator", "call_fanout_3");
      const thirdExit = await Effect.runPromiseExit(callback(third));
      expect(Exit.isFailure(thirdExit)).toBe(true);
      if (Exit.isFailure(thirdExit)) {
        expect(String(thirdExit.cause)).toContain("spawned two worker agents");
        expect(String(thirdExit.cause)).toContain(PACK_ACTION);
      }
      expect(memories.get(id)?.spawns).toBe(3);
      expect(memories.get(id)?.spent.has("fanout")).toBe(true);

      const fourth = spawnEvent(name, "wraith", "call_fanout_4");
      const fourthExit = await Effect.runPromiseExit(callback(fourth));
      expect(Exit.isSuccess(fourthExit)).toBe(true);
      expect(memories.get(id)?.spawns).toBe(4);
    });
  });

  test("the gate spends once and lets the next spawn through", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const ctx = hostContext(PROJECT, tempDir());
      const { callback, memories } = await captureGuard(undefined, undefined, ctx);
      const name = "ses_fanout_spend_once";
      const id = sessionOf(name);

      await Effect.runPromise(callback(spawnEvent(name, "spectre", "call_once_1")));
      await Effect.runPromise(callback(spawnEvent(name, "operator", "call_once_2")));
      const refused = await Effect.runPromiseExit(
        callback(spawnEvent(name, "wraith", "call_once_3")),
      );
      expect(Exit.isFailure(refused)).toBe(true);
      expect(memories.get(id)?.spent.has("fanout")).toBe(true);

      const next = await Effect.runPromiseExit(
        callback(spawnEvent(name, "spectre", "call_once_4")),
      );
      expect(Exit.isSuccess(next)).toBe(true);
      expect(memories.get(id)?.spawns).toBe(4);
    });
  });

  test("resumes and non-worker, specialist, or missing agents do not count", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const ctx = hostContext(PROJECT, tempDir());
      const { callback, memories } = await captureGuard(undefined, undefined, ctx);
      const ignored = "ses_fanout_ignored";
      const cases: ReadonlyArray<readonly [string | undefined, string]> = [
        ["nocturna", "call_ignored_nocturna"],
        ["sicko", "call_ignored_sicko"],
        ["mnemonic", "call_ignored_mnemonic"],
        ["explore", "call_ignored_explore"],
        [undefined, "call_ignored_missing"],
      ];
      for (const [agent, id] of cases) {
        const exit = await Effect.runPromiseExit(callback(spawnEvent(ignored, agent, id)));
        expect(Exit.isSuccess(exit)).toBe(true);
      }
      expect(memories.get(sessionOf(ignored))).toBeUndefined();

      const resumed = "ses_fanout_resumed";
      await Effect.runPromise(callback(spawnEvent(resumed, "spectre", "call_resume_1")));
      await Effect.runPromise(callback(spawnEvent(resumed, "spectre", "call_resume_2")));
      const resume = spawnEvent(resumed, "spectre", "call_resume_3", {
        sessionID: "ses_existing_child",
      });
      const resumeExit = await Effect.runPromiseExit(callback(resume));
      expect(Exit.isSuccess(resumeExit)).toBe(true);
      expect(memories.get(sessionOf(resumed))?.spawns).toBe(2);
      expect(memories.get(sessionOf(resumed))?.spent.has("fanout")).toBe(false);
    });
  });

  test("an exit 0 pack action clears the next spawn", async () => {
    const bin = await packBin();
    await withBinary(bin, async () => {
      const dir = tempDir();
      const ctx = hostContext(PROJECT, dir);
      const { callback, memories } = await captureGuard(undefined, undefined, ctx);
      const name = "ses_fanout_packed";
      const id = sessionOf(name);

      await Effect.runPromise(callback(spawnEvent(name, "spectre", "call_packed_1")));
      await Effect.runPromise(callback(spawnEvent(name, "operator", "call_packed_2")));
      expect(memories.get(id)?.spawns).toBe(2);

      const packed = await Effect.runPromise(
        ripwire(ctx).execute(
          { action: "pack", task: "pack before fan-out", partition: 2 },
          toolContext(name),
        ),
      );
      expect(packed.output).toMatchObject({ action: "pack", status: "packed" });
      expect(memories.get(id)?.packed).toBe(1);

      const next = await Effect.runPromiseExit(
        callback(spawnEvent(name, "wraith", "call_packed_3")),
      );
      expect(Exit.isSuccess(next)).toBe(true);
      expect(memories.get(id)?.spawns).toBe(3);
      expect(memories.get(id)?.spent.has("fanout")).toBe(false);
    });
  });

  test("a native session passes every spawn without counting", async () => {
    const missing = `${tempDir()}/missing-ripwire`;
    await withBinary(missing, async () => {
      const ctx = hostContext(PROJECT, tempDir());
      const { callback, memories } = await captureGuard(undefined, undefined, ctx);
      const name = "ses_fanout_native";
      const id = sessionOf(name);

      for (let index = 0; index < 3; index += 1) {
        const exit = await Effect.runPromiseExit(
          callback(spawnEvent(name, "spectre", `call_native_spawn_${index}`)),
        );
        expect(Exit.isSuccess(exit)).toBe(true);
      }
      expect(memories.get(id)?.spawns ?? 0).toBe(0);
      expect(memories.get(id)?.spent.has("fanout") ?? false).toBe(false);
    });
  });
});
