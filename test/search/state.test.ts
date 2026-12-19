import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Tool } from "@opencode/plugin/effect";
import { Session } from "@opencode/schema/session";
import { decide, type Health, type Memory } from "../../tools/definitions/search/policy";
import {
  markRerouted,
  memoriesOf,
  memoryOf,
  remember,
  reroutedOf,
} from "../../tools/definitions/search/state";

const ready: Health = { kind: "ready", binary: "/bin/ripwire", version: "0.7.2" };

const context = (): Plugin.Context => ({}) as Plugin.Context;

const held = (overrides?: Partial<Memory>): Memory => ({
  search: true,
  touched: 0,
  asked: new Map(),
  reads: 0,
  edited: new Set(),
  editedCode: new Set(),
  mutation: 0,
  measured: { coversSession: false },
  spent: new Set(),
  subagents: 0,
  spawns: 0,
  packed: 0,
  ...overrides,
});

const session = (index: number): Session.ID => Session.ID.make(`ses_state_cap_${index}`);

describe("one Memory per session", () => {
  test("a session keeps one memory, and a second session keeps another", () => {
    const ctx = context();
    const first = Session.ID.make("ses_state_test_a");
    const second = Session.ID.make("ses_state_test_b");
    const created = memoryOf(ctx, first);
    expect(memoryOf(ctx, first)).toBe(created);
    expect(memoryOf(ctx, second)).not.toBe(created);
    created.asked.set("resolveTool", { kind: "pending" });
    expect(memoryOf(ctx, second).asked.size).toBe(0);
    memoriesOf(ctx).delete(first);
    memoriesOf(ctx).delete(second);
  });

  test("an asked pattern stays on the text tool", () => {
    const asked = held({ asked: new Map([["resolveTool", { kind: "pending" as const }]]) });
    expect(
      decide({ surface: "text", id: "ripgrep", ask: { pattern: "resolveTool" } }, asked, {
        health: ready,
      }).verdict,
    ).toEqual({ kind: "pass", why: "already-asked" });
  });

  test("remember replaces the session's memory", () => {
    const ctx = context();
    const id = Session.ID.make("ses_state_test_remember");
    const next = held({ reads: 4 });
    remember(ctx, id, next);
    expect(memoryOf(ctx, id)).toBe(next);
    memoriesOf(ctx).delete(id);
  });

  test("a fresh memory starts with zero edit receipts", () => {
    const ctx = context();
    const id = Session.ID.make("ses_state_test_receipts");
    expect(memoryOf(ctx, id).receipts).toBe(0);
    memoriesOf(ctx).delete(id);
  });

  test("the 65th session evicts the oldest", () => {
    const ctx = context();
    const memories = memoriesOf(ctx);
    memories.clear();
    const oldest = session(0);
    for (let index = 0; index < 64; index++) memoryOf(ctx, session(index));
    expect(memories.size).toBe(64);
    memoryOf(ctx, session(64));
    expect(memories.size).toBe(64);
    expect(memories.has(oldest)).toBe(false);
  });
});

describe("the reroute record", () => {
  test("markRerouted records the call id once, with its origin", () => {
    const ctx = context();
    const call = Tool.CallID.make("state-test-call");
    markRerouted(ctx, call, "grep");
    expect(reroutedOf(ctx).get(call)).toBe("grep");
    markRerouted(ctx, call, "shell");
    expect(reroutedOf(ctx).get(call)).toBe("grep");
    reroutedOf(ctx).delete(call);
  });

  test("the 257th reroute evicts the oldest", () => {
    const ctx = context();
    const rerouted = reroutedOf(ctx);
    rerouted.clear();
    const oldest = Tool.CallID.make("state_call_0");
    for (let index = 0; index < 257; index++)
      markRerouted(ctx, Tool.CallID.make(`state_call_${index}`), "grep");
    expect(rerouted.size).toBe(256);
    expect(rerouted.has(oldest)).toBe(false);
    rerouted.clear();
  });
});
