import { afterEach, describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { Effect } from "effect";
import { attachMeasure, recordPackOnce, recordsOf } from "../../tools/definitions/search/measure";
import {
  endOfWorkSyncedOf,
  memoriesOf,
  memoryOf as stateMemoryOf,
  remember as stateRemember,
} from "../../tools/definitions/search/state";
import {
  type After,
  afterEvent,
  captureAfter,
  captureGuard,
  cleanupDirs,
  failedEvent,
  hostContext,
  locationOf,
  makeBin,
  makeStorage,
  PROJECT,
  READY_BIN,
  toolEvent,
  withBinary,
} from "./host";

/**
 * The usage record: one row per session, written on `tool.execute.after`, capped
 * at 64 and pruned by oldest. A completed search is a lookup and resolves its
 * `asked` entry, which is the fact that rescues the first code read after it.
 */

const records = async (after: After) =>
  Effect.runPromise(recordsOf(makeStorage(after.values), after.project));

const stored = (after: After, session: string) =>
  records(after).then((all) => all.find((one) => one.session === session));

const search = (after: After, session: string, id: string, status: string) =>
  Effect.runPromise(
    after.callback(afterEvent("spectre_search", { query: "decide" }, session, id, { status })),
  );

afterEach(cleanupDirs);
const ctx = hostContext();
const memories = memoriesOf(ctx);
const memoryOf = (id: Session.ID) => stateMemoryOf(ctx, id);

const afterOn = (
  project?: Parameters<typeof captureAfter>[0],
  values?: Parameters<typeof captureAfter>[1],
) => captureAfter(project, values, ctx);

describe("the record is written on execute.after", () => {
  test("an edit and a write count, and a command that is neither writes nothing", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_edit";

      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/a.ts" }, name, "call_m_edit")),
      );
      await Effect.runPromise(
        after.callback(
          afterEvent("write", { path: "src/b.ts", content: "x" }, name, "call_m_write"),
        ),
      );
      await Effect.runPromise(
        after.callback(afterEvent("shell", { command: "git status" }, name, "call_m_other")),
      );

      expect((await stored(after, name))?.edits).toBe(2);
      expect((await records(after)).length).toBe(1);
      memories.delete(Session.ID.make(name));
    });
  });

  test("markdown and outside-root edits or writes do not count as code edits", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_non_code_edit";

      await Effect.runPromise(
        after.callback(
          afterEvent("write", { path: "README.md", content: "docs" }, name, "call_m_doc_write"),
        ),
      );
      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "/elsewhere/report.md" }, name, "call_m_ext_md")),
      );
      await Effect.runPromise(
        after.callback(
          afterEvent(
            "write",
            { path: "/elsewhere/outside.ts", content: "x" },
            name,
            "call_m_ext_ts",
          ),
        ),
      );

      expect(await stored(after, name)).toBeUndefined();
      expect(await records(after)).toEqual([]);

      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "/tmp/src/inside.ts" }, name, "call_m_in_ts")),
      );
      expect((await stored(after, name))?.edits).toBe(1);
      memories.delete(Session.ID.make(name));
    });
  });

  test("a code read is counted, and a doc read is not", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_read";

      await Effect.runPromise(
        after.callback(afterEvent("read", { path: "/tmp/src/decide.ts" }, name, "call_m_code")),
      );
      await Effect.runPromise(
        after.callback(afterEvent("read", { path: "/tmp/README.md" }, name, "call_m_doc")),
      );
      await Effect.runPromise(
        after.callback(afterEvent("read", { path: "/elsewhere/x.ts" }, name, "call_m_out")),
      );

      expect((await stored(after, name))?.reads).toBe(1);
      memories.delete(Session.ID.make(name));
    });
  });

  test("an errored call writes nothing", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_failed";

      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/a.ts" }, name, "call_m_ok")),
      );
      await Effect.runPromise(
        after.callback(failedEvent("edit", { path: "src/b.ts" }, name, "call_m_failed")),
      );

      const all = await records(after);
      expect(all.length).toBe(1);
      expect(all[0]?.session).toBe(name);
      expect(all[0]?.edits).toBe(1);
      memories.delete(Session.ID.make(name));
    });
  });

  test("the 65th session drops the oldest row", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      for (let index = 0; index < 65; index += 1) {
        const name = `ses_measure_cap_${index}`;
        await Effect.runPromise(
          after.callback(afterEvent("edit", { path: "src/a.ts" }, name, `call_m_cap_${index}`)),
        );
        memories.delete(Session.ID.make(name));
      }
      const all = await records(after);
      expect(all.length).toBe(64);
      expect(all.some((one) => one.session === "ses_measure_cap_0")).toBe(false);
      expect(all.some((one) => one.session === "ses_measure_cap_64")).toBe(true);
    });
  });

  test("a stock agent's call writes no row", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();

      await Effect.runPromise(
        after.callback(
          afterEvent(
            "edit",
            { path: "src/a.ts" },
            "ses_measure_stock",
            "call_m_stock",
            undefined,
            "build",
          ),
        ),
      );

      expect(await records(after)).toEqual([]);
      expect(memories.get(Session.ID.make("ses_measure_stock"))).toBeUndefined();
    });
  });

  test("a second project reads none of the first project's rows", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn("prj_measure_a");
      await Effect.runPromise(
        after.callback(
          afterEvent("edit", { path: "src/a.ts" }, "ses_measure_scope", "call_m_scope"),
        ),
      );
      const other = await Effect.runPromise(recordsOf(makeStorage(after.values), "prj_measure_b"));
      expect(other).toEqual([]);
      expect((await records(after)).length).toBe(1);
      memories.delete(Session.ID.make("ses_measure_scope"));
    });
  });
});

describe("a completed search is a lookup", () => {
  test("it counts, records its last outcome, and resolves the pattern it asked", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_search";
      await Effect.runPromise(
        after.callback(
          afterEvent("spectre_search", { pattern: "resolveTool" }, name, "call_m_search", {
            status: "answered",
          }),
        ),
      );

      const memory = memories.get(Session.ID.make(name));
      expect(memory?.touched).toBe(1);
      expect(memory?.asked.get("resolveTool")).toEqual({ kind: "answered", outcome: "answered" });
      expect((await stored(after, name))?.lookups).toBe(1);
      expect((await stored(after, name))?.outcome).toBe("answered");
      memories.delete(Session.ID.make(name));
    });
  });

  test("a refused answer still counts the reach and resolves the ask", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_refused";
      await search(after, name, "call_m_refused", "refused");

      const memory = memories.get(Session.ID.make(name));
      expect(memory?.touched).toBe(1);
      expect(memory?.asked.get("decide")).toEqual({ kind: "answered", outcome: "refused" });
      expect((await stored(after, name))?.lookups).toBe(1);
      expect((await stored(after, name))?.outcome).toBe("refused");
      memories.delete(Session.ID.make(name));
    });
  });

  test("a search passes the next code read as already-used", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_rescue";
      await search(after, name, "call_m_rescue", "answered");
      expect(memoryOf(Session.ID.make(name)).touched).toBe(1);

      const { callback } = await captureGuard(undefined, undefined, ctx);
      await Effect.runPromise(
        callback(toolEvent("read", { path: "/tmp/src/decide.ts" }, name, "call_m_rescue_read")),
      );

      const memory = memories.get(Session.ID.make(name));
      expect(memory?.reads).toBe(1);
      expect(memory?.spent.has("read")).toBe(false);
      memories.delete(Session.ID.make(name));
    });
  });
});

describe("a graph search records its selector text", () => {
  test("each graph key stores its symbol or location as the asked text", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const cases: ReadonlyArray<{
        readonly key: string;
        readonly input: Record<string, string>;
        readonly selector: string;
      }> = [
        { key: "impact", input: { impact: "parseAffected" }, selector: "parseAffected" },
        { key: "uses", input: { uses: "parseAffected" }, selector: "parseAffected" },
        { key: "around", input: { around: "parseAffected" }, selector: "parseAffected" },
        { key: "at", input: { at: "src/a.ts:12" }, selector: "src/a.ts:12" },
      ];
      for (const entry of cases) {
        const name = `ses_measure_graph_${entry.key}`;
        await Effect.runPromise(
          after.callback(
            afterEvent("spectre_search", entry.input, name, `call_m_graph_${entry.key}`, {
              status: "answered",
            }),
          ),
        );

        const memory = memories.get(Session.ID.make(name));
        expect(memory?.touched).toBe(1);
        expect(memory?.asked.get(entry.selector)).toEqual({
          kind: "answered",
          outcome: "answered",
        });
        expect((await stored(after, name))?.lookups).toBe(1);
        expect((await stored(after, name))?.outcome).toBe("answered");
        memories.delete(Session.ID.make(name));
      }
    });
  });
});

describe("a batch search records its payload text", () => {
  test("stores the joined verb:arg payload as the asked text and counts one lookup", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_batch";
      const queries = [
        { verb: "for", arg: "decide" },
        { verb: "impact", arg: "parseAffected" },
      ];
      await Effect.runPromise(
        after.callback(
          afterEvent("spectre_search", { queries }, name, "call_m_batch", { status: "answered" }),
        ),
      );

      const memory = memories.get(Session.ID.make(name));
      expect(memory?.touched).toBe(1);
      expect(memory?.asked.size).toBe(1);
      expect(memory?.asked.get("for:decide\nimpact:parseAffected")).toEqual({
        kind: "answered",
        outcome: "answered",
      });
      expect((await stored(after, name))?.lookups).toBe(1);
      expect((await stored(after, name))?.outcome).toBe("answered");
      memories.delete(Session.ID.make(name));
    });
  });
});

describe("a ripwire lookup records its measurement", () => {
  test("a shell ripwire delta counts a lookup and leaves measured unchanged", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_delta";
      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/a.ts" }, name, "call_m_d1")),
      );
      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/b.ts" }, name, "call_m_d2")),
      );
      await Effect.runPromise(
        after.callback(
          afterEvent("shell", { command: "ripwire . --quality-delta" }, name, "call_m_delta", {
            output: "clean",
          }),
        ),
      );

      const row = await stored(after, name);
      expect(row?.edits).toBe(2);
      expect(row?.lookups).toBe(1);
      expect(row?.measured).toEqual({});
      memories.delete(Session.ID.make(name));
    });
  });

  test("a shell ripwire test-gate counts a lookup and leaves measured unchanged", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_test_gate";
      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/a.ts" }, name, "call_m_tg1")),
      );
      await Effect.runPromise(
        after.callback(
          afterEvent(
            "shell",
            { command: "ripwire . --test-gate=src/a.ts --json" },
            name,
            "call_m_test_gate",
            { output: "clean" },
          ),
        ),
      );

      const row = await stored(after, name);
      expect(row?.edits).toBe(1);
      expect(row?.lookups).toBe(1);
      expect(row?.measured).toEqual({});
      memories.delete(Session.ID.make(name));
    });
  });

  test("a shell pack-task counts a lookup and leaves packed at zero", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_pack_shell";
      await Effect.runPromise(
        after.callback(
          afterEvent(
            "shell",
            { command: 'ripwire . --pack-task="map" --partition=2' },
            name,
            "call_m_pack_shell",
            { output: "core" },
          ),
        ),
      );

      const row = await stored(after, name);
      expect(row?.lookups).toBe(1);
      expect(row?.packed).toBe(0);
      memories.delete(Session.ID.make(name));
    });
  });

  test("a help call is recorded and is not a lookup", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_help";
      await Effect.runPromise(
        after.callback(afterEvent("shell", { command: "ripwire --help" }, name, "call_m_help")),
      );

      const row = await stored(after, name);
      expect(row?.lookups).toBe(0);
      expect(row?.measured).toEqual({});
      memories.delete(Session.ID.make(name));
    });
  });
});

describe("recordPackOnce is idempotent per checkID", () => {
  test("recording the same checkID twice increments packed and lookups once", async () => {
    const values = new Map();
    const storage = makeStorage(values);
    const session = Session.ID.make("ses_measure_pack_once");
    const first = await Effect.runPromise(
      recordPackOnce(storage, PROJECT, session, "check_pack_once"),
    );
    const second = await Effect.runPromise(
      recordPackOnce(storage, PROJECT, session, "check_pack_once"),
    );
    const rows = await Effect.runPromise(recordsOf(storage, PROJECT));

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.session).toBe(session);
    expect(rows[0]?.packed).toBe(1);
    expect(rows[0]?.lookups).toBe(1);
  });
});

describe("a spawn is counted and a follow-up is not", () => {
  test("a worker spawn increments Memory.subagents and seeds the child's parent", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      for (const [index, agent] of ["spectre", "spectre-lean", "operator", "wraith"].entries()) {
        const name = `ses_measure_spawn_${index}`;
        const childId = `ses_measure_child_${index}`;
        await Effect.runPromise(
          after.callback(
            afterEvent("subagent", { agent, prompt: "x" }, name, `call_m_spawn_${index}`, {
              sessionID: childId,
              status: "completed",
              output: "done",
            }),
          ),
        );

        expect(memoryOf(Session.ID.make(name)).subagents).toBe(1);
        expect((await stored(after, name))?.subagents).toBe(1);
        const child = await stored(after, childId);
        expect(child?.parent).toBe(name);
        expect(child?.edits).toBe(0);
        memories.delete(Session.ID.make(name));
      }
    });
  });

  test("explore and mnemonic spawns write no row, count or seed", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      for (const [index, agent] of ["explore", "mnemonic"].entries()) {
        const name = `ses_measure_stock_spawn_${index}`;
        const child = `ses_measure_stock_child_${index}`;
        await Effect.runPromise(
          after.callback(
            afterEvent("subagent", { agent, prompt: "x" }, name, `call_m_stock_spawn_${index}`, {
              sessionID: child,
              status: "completed",
              output: "done",
            }),
          ),
        );

        expect((await stored(after, name))?.subagents).toBeUndefined();
        expect(await stored(after, child)).toBeUndefined();
        expect(memories.get(Session.ID.make(name))).toBeUndefined();
        memories.delete(Session.ID.make(name));
      }
      expect(await records(after)).toEqual([]);
    });
  });

  test("nocturna and sicko spawns do not count as slice-fanout subagents", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_auditor_spawn";

      for (const [idx, agent] of ["nocturna", "sicko"].entries()) {
        await Effect.runPromise(
          after.callback(
            afterEvent("subagent", { agent, prompt: "audit" }, name, `call_m_audit_${idx}`, {
              sessionID: `ses_measure_audit_child_${idx}`,
              status: "completed",
              output: "done",
            }),
          ),
        );
      }

      expect(memories.get(Session.ID.make(name))).toBeUndefined();
      expect(await records(after)).toEqual([]);
    });
  });

  test("a follow-up names a child and is not a spawn", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_follow";
      const child = "ses_measure_follow_child";

      await Effect.runPromise(
        after.callback(
          afterEvent("subagent", { agent: "spectre", prompt: "x" }, name, "call_m_follow_spawn", {
            sessionID: child,
            status: "completed",
            output: "done",
          }),
        ),
      );
      expect(memoryOf(Session.ID.make(name)).subagents).toBe(1);

      await Effect.runPromise(
        after.callback(
          afterEvent("subagent", { sessionID: child, prompt: "more" }, name, "call_m_follow", {
            sessionID: child,
            status: "completed",
            output: "more",
          }),
        ),
      );

      expect(memoryOf(Session.ID.make(name)).subagents).toBe(1);
      expect((await stored(after, name))?.subagents).toBe(1);
      expect((await records(after)).length).toBe(2);
      expect((await stored(after, child))?.parent).toBe(name);
      memories.delete(Session.ID.make(name));
    });
  });
});

describe("execute.after reconciles spectre.end-of-work after Code Mode ripwire check", () => {
  test("removes spectre.end-of-work on execute.after once memory is measured and skips duplicate removes", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      let callback: ((event: unknown) => Effect.Effect<void>) | undefined;
      const removes: Array<{ readonly sessionID: Session.ID; readonly key: string }> = [];
      const ctx = {
        location: locationOf(PROJECT),
        storage: makeStorage(new Map()),
        tool: {
          hook: (_name: string, cb: (event: unknown) => Effect.Effect<void>) => {
            callback = cb;
            return Effect.succeed({ dispose: Effect.void });
          },
        },
        session: {
          instructions: {
            entry: {
              put: () => Effect.void,
              remove: (input: { readonly sessionID: Session.ID; readonly key: string }) =>
                Effect.sync(() => {
                  removes.push(input);
                }),
            },
          },
        },
      } as unknown as Plugin.Context;

      await Effect.runPromise(Effect.scoped(attachMeasure(ctx)));
      if (callback === undefined) throw new Error("measure did not register");

      const name = "ses_measure_eow";
      const id = Session.ID.make(name);
      const base = stateMemoryOf(ctx, id);
      stateRemember(ctx, id, {
        ...base,
        mutation: 1,
        edited: new Set(["src/a.ts"]),
        editedCode: new Set(["src/a.ts"]),
        measured: { delta: 1, testGate: 1, coversSession: true },
      });
      endOfWorkSyncedOf(ctx).add(id);

      await Effect.runPromise(
        callback(
          afterEvent("spectre_ripwire", { action: "check" }, name, "call_m_ripwire", {
            status: "ok",
          }),
        ),
      );
      expect(removes).toEqual([{ sessionID: id, key: "spectre.end-of-work" }]);

      await Effect.runPromise(
        callback(afterEvent("execute", { code: "return 1" }, name, "call_m_exec", {})),
      );
      expect(removes).toHaveLength(1);

      memoriesOf(ctx).delete(id);
      endOfWorkSyncedOf(ctx).delete(id);
    });
  });
});

describe("cue and first-touch are optional record fields", () => {
  test("legacy rows decode without cue or firstTouch and keep their subagents count", async () => {
    const values = new Map();
    values.set(
      `usage:${PROJECT}`,
      JSON.stringify({
        records: [
          {
            session: "ses_measure_legacy",
            project: PROJECT,
            lookups: 1,
            reads: 0,
            edits: 0,
            subagents: 2,
            packed: 0,
            measured: {},
          },
        ],
      }),
    );
    const rows = await Effect.runPromise(recordsOf(makeStorage(values), PROJECT));
    expect(rows[0]?.session).toBe("ses_measure_legacy");
    expect(rows[0]?.subagents).toBe(2);
    expect(rows[0]?.cue).toBeUndefined();
    expect(rows[0]?.firstTouch).toBeUndefined();
  });

  test("the first code read sets firstTouch once, read-first without a lookup and lookup-first after one", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const readFirst = "ses_measure_first_read";
      const lookupFirst = "ses_measure_first_lookup";

      await Effect.runPromise(
        after.callback(afterEvent("read", { path: "/tmp/src/decide.ts" }, readFirst, "call_ft_r1")),
      );
      await Effect.runPromise(
        after.callback(
          afterEvent("spectre_search", { query: "decide" }, readFirst, "call_ft_s1", {
            status: "answered",
          }),
        ),
      );
      await Effect.runPromise(
        after.callback(afterEvent("read", { path: "/tmp/src/a.ts" }, readFirst, "call_ft_r2")),
      );
      expect((await stored(after, readFirst))?.firstTouch).toBe("read-first");

      await Effect.runPromise(
        after.callback(
          afterEvent("spectre_search", { query: "decide" }, lookupFirst, "call_ft_s2", {
            status: "answered",
          }),
        ),
      );
      await Effect.runPromise(
        after.callback(
          afterEvent("read", { path: "/tmp/src/decide.ts" }, lookupFirst, "call_ft_r3"),
        ),
      );
      expect((await stored(after, lookupFirst))?.firstTouch).toBe("lookup-first");

      memories.delete(Session.ID.make(readFirst));
      memories.delete(Session.ID.make(lookupFirst));
    });
  });

  test("a later write preserves an existing cue when no ready cue is defined", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const after = await afterOn();
      const name = "ses_measure_cue_preserved";
      after.values.set(
        `usage:${after.project}`,
        JSON.stringify({
          records: [
            {
              session: name,
              project: after.project,
              lookups: 0,
              reads: 0,
              edits: 0,
              subagents: 0,
              packed: 0,
              measured: {},
              cue: true,
            },
          ],
        }),
      );

      await Effect.runPromise(
        after.callback(afterEvent("edit", { path: "src/a.ts" }, name, "call_cue_preserved")),
      );
      const row = await stored(after, name);
      expect(row?.edits).toBe(1);
      expect(row?.cue).toBe(true);
      memories.delete(Session.ID.make(name));
    });
  });

  test("recordPackOnce accepts an optional cue and writes it", async () => {
    const values = new Map();
    const storage = makeStorage(values);
    const session = Session.ID.make("ses_measure_pack_cue");
    await Effect.runPromise(recordPackOnce(storage, PROJECT, session, "check_pack_cue", true));
    const rows = await Effect.runPromise(recordsOf(storage, PROJECT));
    expect(rows[0]?.cue).toBe(true);
  });
});
