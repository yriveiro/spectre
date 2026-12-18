import { afterEach, describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect, Exit } from "effect";
import { attachCatalogue } from "../../tools/definitions/search/apply";
import { ORIENT_KEY, writeOrient } from "../../tools/definitions/search/handoff";
import { attachSearch } from "../../tools/definitions/search/index";
import { contextRule } from "../../tools/definitions/search/policy";
import { appLayer } from "../../tools/definitions/search/service";
import { orientDueOf } from "../../tools/definitions/search/state";
import { cleanupDirs, makeBin, tempDir, withBinary } from "./host";

const FIXTURE = `${import.meta.dir}/fixtures/handoff-over.xml`;

interface EntryPut {
  readonly sessionID: Session.ID;
  readonly key: string;
  readonly value: unknown;
}

interface EntryRemove {
  readonly sessionID: Session.ID;
  readonly key: string;
}

type EntryMode = "put" | "no-entry" | "no-instructions";

interface HostOptions {
  readonly entry?: EntryMode;
}

interface OrientHost {
  readonly ctx: Plugin.Context;
  readonly context: (event: unknown) => Effect.Effect<void, never>;
  readonly compaction: (event: unknown) => Effect.Effect<void, never>;
  readonly puts: Array<EntryPut>;
  readonly removes: Array<EntryRemove>;
  readonly stored: Map<string, unknown>;
}

const entryStore = (
  mode: EntryMode,
  puts: Array<EntryPut>,
  removes: Array<EntryRemove>,
  stored: Map<string, unknown>,
) => {
  if (mode === "no-instructions") return undefined;
  if (mode === "no-entry") return {};
  return {
    entry: {
      put: (input: EntryPut) =>
        Effect.sync(() => {
          puts.push(input);
          stored.set(`${input.sessionID}:${input.key}`, input.value);
        }),
      remove: (input: EntryRemove) =>
        Effect.sync(() => {
          removes.push(input);
          stored.delete(`${input.sessionID}:${input.key}`);
        }),
    },
  };
};

const orientHost = async (options?: HostOptions): Promise<OrientHost> => {
  const root = tempDir();
  const puts: Array<EntryPut> = [];
  const removes: Array<EntryRemove> = [];
  const stored = new Map<string, unknown>();
  const hooks = new Map<string, (event: unknown) => Effect.Effect<void, never>>();
  const instructions = entryStore(options?.entry ?? "put", puts, removes, stored);
  const ctx = {
    location: { directory: root },
    session: {
      hook: (name: string, callback: (event: unknown) => Effect.Effect<void, never>) => {
        hooks.set(name, callback);
        return Effect.succeed({ dispose: Effect.void });
      },
      get: () => Effect.succeed({ location: { directory: root } }),
      ...(instructions === undefined ? {} : { instructions }),
    },
  } as unknown as Plugin.Context;
  await Effect.runPromise(Effect.scoped(attachCatalogue(ctx)));
  const context = hooks.get("context");
  if (context === undefined) throw new Error("catalogue did not register");
  const compaction = hooks.get("compaction");
  if (compaction === undefined) throw new Error("catalogue did not register compaction");
  return { ctx, context, compaction, puts, removes, stored };
};

type HandoffMode = "fixture" | "exit-1" | "empty" | "sleep";

interface StubSpec {
  readonly log: string;
  readonly version?: string;
  readonly handoff?: HandoffMode;
}

const stubRipwire = async (spec: StubSpec): Promise<string> => {
  const version = spec.version ?? "0.7.2";
  const handoff = spec.handoff ?? "fixture";
  const branch =
    handoff === "fixture"
      ? `cat '${FIXTURE}'\nexit 0`
      : handoff === "exit-1"
        ? `echo "handoff failed" >&2\nexit 1`
        : handoff === "empty"
          ? "exit 0"
          : "exec sleep 3";
  return makeBin(`#!/bin/sh
printf '%s\\n' "$*" >> '${spec.log}'
if [ "$1" = "--version" ]; then
  echo "ripwire ${version} (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--handoff"*)
    ${branch}
    ;;
esac
exit 1
`);
};

const callsOf = async (log: string): Promise<Array<string>> => {
  const file = Bun.file(log);
  if (!(await file.exists())) return [];
  return (await file.text()).split("\n").filter((line) => line !== "");
};

const handoffCallsOf = async (log: string): Promise<Array<string>> =>
  (await callsOf(log)).filter((line) => line.includes("--handoff"));

interface ContextEvent {
  readonly sessionID: Session.ID;
  readonly agent: string;
  system: Array<{ type: "text"; text: string }>;
  tools: Record<string, { description: string; input: unknown }>;
}

const contextEvent = (
  sessionID: Session.ID,
  agent: string = "spectre",
  system: Array<{ type: "text"; text: string }> = [{ type: "text", text: "agent system prompt" }],
): ContextEvent => ({
  sessionID,
  agent,
  system,
  tools: { spectre_search: { description: "search", input: {} } },
});

const compactionEvent = (sessionID: Session.ID, agent: string) => ({ sessionID, agent });

afterEach(cleanupDirs);

describe("compaction handoff to spectre.orient", () => {
  test("a Spectre compaction sets the orient bit and writes no entry", async () => {
    const log = `${tempDir()}/argv.log`;
    const bin = await stubRipwire({ log });
    await withBinary(bin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_compaction");
      expect(orientDueOf(host.ctx).has(session)).toBe(false);
      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      expect(orientDueOf(host.ctx).has(session)).toBe(true);
      expect(host.puts).toEqual([]);
      expect(host.removes).toEqual([]);
      expect(await callsOf(log)).toEqual([]);
    });
  });

  test("a non-Spectre compaction sets nothing and a non-Spectre context writes nothing", async () => {
    const log = `${tempDir()}/argv.log`;
    const bin = await stubRipwire({ log });
    await withBinary(bin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_stock");
      await Effect.runPromise(host.compaction(compactionEvent(session, "build")));
      expect(orientDueOf(host.ctx).has(session)).toBe(false);

      const stock = contextEvent(session, "build");
      await Effect.runPromise(host.context(stock));
      expect(stock.system).toEqual([{ type: "text", text: "agent system prompt" }]);
      expect(host.puts).toEqual([]);
      expect(await callsOf(log)).toEqual([]);

      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      expect(orientDueOf(host.ctx).has(session)).toBe(true);
      await Effect.runPromise(host.context(contextEvent(session, "build")));
      expect(host.puts).toEqual([]);
      expect(orientDueOf(host.ctx).has(session)).toBe(true);
      expect(await callsOf(log)).toEqual([]);
    });
  });

  test("the next context after a compaction puts the handoff once under spectre.orient", async () => {
    const log = `${tempDir()}/argv.log`;
    const bin = await stubRipwire({ log });
    await withBinary(bin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_write");
      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      expect(host.puts).toEqual([]);

      await Effect.runPromise(host.context(contextEvent(session)));

      const fixture = (await Bun.file(FIXTURE).text()).trim();
      expect(ORIENT_KEY).toBe("spectre.orient");
      expect(host.puts).toEqual([{ sessionID: session, key: "spectre.orient", value: fixture }]);
      expect(host.stored.get(`${session}:spectre.orient`)).toBe(fixture);
      const value = host.puts[0]?.value;
      if (typeof value !== "string") throw new Error("orient value is not a string");
      expect(value).toBe(fixture);
      expect(value).toContain('over_ceiling="1"');
      expect(value).toContain('withheld="1"');
      expect(value).toContain('withheld_rows="4"');
      expect(await handoffCallsOf(log)).toEqual([". --handoff --token-budget=400"]);
      expect(host.removes).toEqual([]);
    });
  });

  test("absent and stale health spawn no handoff, write nothing, consume the bit, and a later ready context writes nothing", async () => {
    const missing = `${tempDir()}/missing-ripwire`;
    const absentSession = Session.ID.make("ses_orient_absent");
    const fixedAbsentLog = `${tempDir()}/fixed-absent.log`;
    const fixedAbsentBin = await stubRipwire({ log: fixedAbsentLog });
    await withBinary(missing, async () => {
      const host = await orientHost();
      await Effect.runPromise(host.compaction(compactionEvent(absentSession, "spectre")));
      expect(orientDueOf(host.ctx).has(absentSession)).toBe(true);
      const asked = contextEvent(absentSession);
      await Effect.runPromise(host.context(asked));
      expect(host.puts).toEqual([]);
      expect(orientDueOf(host.ctx).has(absentSession)).toBe(false);
      expect(asked.system.at(-1)?.text).toBe(contextRule({ kind: "absent", why: "missing" }));

      await withBinary(fixedAbsentBin, async () => {
        const later = contextEvent(absentSession);
        await Effect.runPromise(host.context(later));
        expect(host.puts).toEqual([]);
        expect(await handoffCallsOf(fixedAbsentLog)).toEqual([]);
        expect(later.system.at(-1)?.text).toBe(
          contextRule({ kind: "ready", binary: fixedAbsentBin, version: "0.7.2" }),
        );
      });
    });

    const staleLog = `${tempDir()}/stale.log`;
    const staleBin = await stubRipwire({ version: "0.7.1", log: staleLog });
    const staleSession = Session.ID.make("ses_orient_stale");
    const fixedStaleLog = `${tempDir()}/fixed-stale.log`;
    const fixedStaleBin = await stubRipwire({ log: fixedStaleLog });
    await withBinary(staleBin, async () => {
      const host = await orientHost();
      await Effect.runPromise(host.compaction(compactionEvent(staleSession, "spectre")));
      expect(orientDueOf(host.ctx).has(staleSession)).toBe(true);
      const asked = contextEvent(staleSession);
      await Effect.runPromise(host.context(asked));
      expect(host.puts).toEqual([]);
      expect(orientDueOf(host.ctx).has(staleSession)).toBe(false);
      expect(asked.system.at(-1)?.text).toBe(
        contextRule({ kind: "stale", binary: staleBin, version: "0.7.1" }),
      );
      expect(await callsOf(staleLog)).toEqual(["--version"]);
      expect(await handoffCallsOf(staleLog)).toEqual([]);

      await withBinary(fixedStaleBin, async () => {
        const later = contextEvent(staleSession);
        await Effect.runPromise(host.context(later));
        expect(host.puts).toEqual([]);
        expect(await handoffCallsOf(fixedStaleLog)).toEqual([]);
        expect(later.system.at(-1)?.text).toBe(
          contextRule({ kind: "ready", binary: fixedStaleBin, version: "0.7.2" }),
        );
      });
    });
  });

  test("a failed, empty, timed out, or entry-less handoff puts nothing and throws nothing", async () => {
    for (const handoff of ["exit-1", "empty"] as const) {
      const log = `${tempDir()}/argv-${handoff}.log`;
      const bin = await stubRipwire({ log, handoff });
      await withBinary(bin, async () => {
        const host = await orientHost();
        const session = Session.ID.make(`ses_orient_${handoff}`);
        await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
        const asked = contextEvent(session);
        const exit = await Effect.runPromiseExit(host.context(asked));
        expect(Exit.isSuccess(exit)).toBe(true);
        expect(host.puts).toEqual([]);
        expect(orientDueOf(host.ctx).has(session)).toBe(false);
        expect(asked.system).toEqual([
          { type: "text", text: "agent system prompt" },
          {
            type: "text",
            text: contextRule({ kind: "ready", binary: bin, version: "0.7.2" }),
          },
        ]);
        expect(await handoffCallsOf(log)).toEqual([". --handoff --token-budget=400"]);
      });
    }

    const sleepLog = `${tempDir()}/argv-sleep.log`;
    const sleepBin = await stubRipwire({ log: sleepLog, handoff: "sleep" });
    await withBinary(sleepBin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_timeout");
      const started = performance.now();
      const exit = await Effect.runPromiseExit(
        writeOrient(
          host.ctx,
          session,
          { kind: "ready", binary: sleepBin, version: "0.7.2" },
          { timeoutMs: 20 },
        ).pipe(Effect.provide(appLayer(host.ctx))),
      );
      expect(Exit.isSuccess(exit)).toBe(true);
      expect(performance.now() - started).toBeLessThan(1_000);
      expect(host.puts).toEqual([]);
    });

    for (const entry of ["no-entry", "no-instructions"] as const) {
      const log = `${tempDir()}/argv-${entry}.log`;
      const bin = await stubRipwire({ log });
      await withBinary(bin, async () => {
        const host = await orientHost({ entry });
        const session = Session.ID.make(`ses_orient_${entry}`);
        await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
        const asked = contextEvent(session);
        const exit = await Effect.runPromiseExit(host.context(asked));
        expect(Exit.isSuccess(exit)).toBe(true);
        expect(host.puts).toEqual([]);
        expect(orientDueOf(host.ctx).has(session)).toBe(false);
        expect(asked.system).toEqual([
          { type: "text", text: "agent system prompt" },
          {
            type: "text",
            text: contextRule({ kind: "ready", binary: bin, version: "0.7.2" }),
          },
        ]);
      });
    }
  });

  test("a second context after a write does not put again", async () => {
    const log = `${tempDir()}/argv.log`;
    const bin = await stubRipwire({ log });
    await withBinary(bin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_once");
      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      await Effect.runPromise(host.context(contextEvent(session)));
      expect(host.puts).toHaveLength(1);
      await Effect.runPromise(host.context(contextEvent(session)));
      expect(host.puts).toHaveLength(1);
      expect(await handoffCallsOf(log)).toEqual([". --handoff --token-budget=400"]);
    });
  });

  test("a second compaction sets the bit again and the next context puts again", async () => {
    const log = `${tempDir()}/argv.log`;
    const bin = await stubRipwire({ log });
    await withBinary(bin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_twice");
      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      await Effect.runPromise(host.context(contextEvent(session)));
      expect(host.puts).toHaveLength(1);
      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      await Effect.runPromise(host.context(contextEvent(session)));
      const fixture = (await Bun.file(FIXTURE).text()).trim();
      expect(host.puts).toEqual([
        { sessionID: session, key: "spectre.orient", value: fixture },
        { sessionID: session, key: "spectre.orient", value: fixture },
      ]);
      expect(await handoffCallsOf(log)).toEqual([
        ". --handoff --token-budget=400",
        ". --handoff --token-budget=400",
      ]);
    });
  });

  test("event.system equals contextRule before and after compaction and orient writes, within the rule bounds", async () => {
    const readyLog = `${tempDir()}/ready.log`;
    const readyBin = await stubRipwire({ log: readyLog });
    await withBinary(readyBin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_system_ready");
      const first = contextEvent(session, "spectre", []);
      await Effect.runPromise(host.context(first));
      const readyRule = contextRule({ kind: "ready", binary: readyBin, version: "0.7.2" });
      expect(first.system).toEqual([{ type: "text", text: readyRule }]);
      expect(Buffer.byteLength(first.system.at(-1)?.text ?? "", "utf8")).toBe(
        Buffer.byteLength(readyRule, "utf8"),
      );
      expect(Buffer.byteLength(readyRule, "utf8")).toBeLessThanOrEqual(1089);
      const baseline = JSON.stringify(first.system);

      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      const second = contextEvent(session, "spectre", []);
      await Effect.runPromise(host.context(second));
      expect(host.puts).toHaveLength(1);
      expect(second.system).toEqual([{ type: "text", text: readyRule }]);
      expect(JSON.stringify(second.system)).toBe(baseline);
      expect(Buffer.byteLength(second.system.at(-1)?.text ?? "", "utf8")).toBeLessThanOrEqual(1089);
    });

    const nativeLog = `${tempDir()}/native.log`;
    const nativeBin = await stubRipwire({ log: nativeLog, version: "0.7.1" });
    await withBinary(nativeBin, async () => {
      const host = await orientHost();
      const session = Session.ID.make("ses_orient_system_native");
      const first = contextEvent(session, "spectre", []);
      await Effect.runPromise(host.context(first));
      const nativeRule = contextRule({ kind: "stale", binary: nativeBin, version: "0.7.1" });
      expect(first.system).toEqual([{ type: "text", text: nativeRule }]);
      expect(Buffer.byteLength(first.system.at(-1)?.text ?? "", "utf8")).toBeLessThanOrEqual(475);
      const baseline = JSON.stringify(first.system);

      await Effect.runPromise(host.compaction(compactionEvent(session, "spectre")));
      const second = contextEvent(session, "spectre", []);
      await Effect.runPromise(host.context(second));
      expect(host.puts).toEqual([]);
      expect(second.system).toEqual([{ type: "text", text: nativeRule }]);
      expect(JSON.stringify(second.system)).toBe(baseline);
      expect(Buffer.byteLength(second.system.at(-1)?.text ?? "", "utf8")).toBeLessThanOrEqual(475);
    });
  });

  test("attachSearch registers context, compaction, and both tool hooks in order", async () => {
    const names: Array<string> = [];
    const hook =
      (surface: string) =>
      (name: string): Effect.Effect<{ dispose: Effect.Effect<void> }, never> => {
        names.push(`${surface}:${name}`);
        return Effect.succeed({ dispose: Effect.void });
      };
    const ctx = {
      session: { hook: hook("session") },
      tool: { hook: hook("tool") },
      storage: { get: () => Effect.succeed(undefined) },
    } as unknown as Plugin.Context;

    await Effect.runPromise(Effect.scoped(attachSearch(ctx)));
    expect(names).toEqual([
      "session:context",
      "session:compaction",
      "tool:execute.before",
      "tool:execute.after",
    ]);
  });
});
