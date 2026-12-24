import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Duration, Effect, type Schema, Stream } from "effect";
import type { SkillStatistics } from "../../rpc.ts";
import {
  aggregateSkillStatistics,
  appendSkillLoad,
  attachSkillStatistics,
  decodeSkillStatisticsLedger,
  type SkillStatisticsLedger,
  skillStatisticsKey,
} from "../../skills/statistics.ts";

type Hook = (event: Record<string, unknown>) => Effect.Effect<void, unknown>;

interface FakeSession {
  readonly parentID?: string;
}

const makeHost = (input: {
  readonly store?: Map<string, Schema.Json>;
  readonly sessions?: Map<string, FakeSession>;
  readonly events?: ReadonlyArray<Record<string, unknown>>;
}) => {
  const store = input.store ?? new Map<string, Schema.Json>();
  const sessions = input.sessions ?? new Map<string, FakeSession>();
  const hooks: { tool?: Hook; prompt?: Hook } = {};
  const emitted: Array<{ readonly name: string; readonly data: unknown }> = [];
  const subscribed: Array<ReadonlyArray<string> | undefined> = [];
  let rpc:
    | {
        readonly handlers: {
          readonly skillStatistics: (input: {
            sessionID: string;
          }) => Effect.Effect<SkillStatistics>;
        };
      }
    | undefined;
  const ctx = {
    storage: {
      get: (key: string) => Effect.sync(() => store.get(key)),
      set: (key: string, value: Schema.Json) =>
        Effect.sync(() => {
          store.set(key, value);
        }),
      remove: (key: string) => Effect.sync(() => store.delete(key)),
      scan: () => Effect.succeed({ entries: [] }),
    },
    session: {
      get: ({ sessionID }: { sessionID: string }) => {
        const session = sessions.get(sessionID);
        return session === undefined
          ? Effect.fail({ _tag: "Session.NotFoundError" })
          : Effect.succeed({ id: sessionID, ...session });
      },
      hook: (_name: "prompt", callback: Hook) => {
        hooks.prompt = callback;
        return Effect.succeed({ dispose: () => undefined });
      },
    },
    tool: {
      hook: (_name: "execute.after", callback: Hook) => {
        hooks.tool = callback;
        return Effect.succeed({ dispose: () => undefined });
      },
    },
    event: {
      subscribe: (options?: { readonly types?: ReadonlyArray<string> }) => {
        subscribed.push(options?.types);
        return Stream.fromIterable(input.events ?? []);
      },
    },
    rpc: {
      register: (
        _definition: unknown,
        handlers: {
          readonly skillStatistics: (input: {
            sessionID: string;
          }) => Effect.Effect<SkillStatistics>;
        },
      ) => {
        rpc = { handlers };
        return Effect.succeed({
          dispose: () => undefined,
          events: {
            emit: (name: string, data: unknown) =>
              Effect.sync(() => {
                emitted.push({ name, data });
              }),
          },
        });
      },
    },
  } as unknown as Plugin.Context;
  return {
    ctx,
    store,
    hooks,
    emitted,
    subscribed,
    rpc: () => rpc,
    stats: (sessionID: string): Promise<SkillStatistics> => {
      const handler = rpc?.handlers.skillStatistics;
      if (handler === undefined) throw new Error("rpc not registered");
      return Effect.runPromise(handler({ sessionID }));
    },
  };
};

const attach = (host: ReturnType<typeof makeHost>, waitForEvents = false) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* attachSkillStatistics(host.ctx);
        if (waitForEvents) yield* Effect.sleep(Duration.millis(20));
      }),
    ),
  );

const fire = (hook: Hook | undefined, event: Record<string, unknown>) => {
  if (hook === undefined) throw new Error("hook was not registered");
  return Effect.runPromise(hook(event));
};

const toolEvent = (overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> => ({
  tool: "skill",
  status: "completed",
  codemode: false,
  sessionID: "ses_root",
  messageID: "msg_1",
  id: "call_1",
  input: { id: "tdd" },
  result: { metadata: { name: "TDD" } },
  ...overrides,
});

const promptEvent = (
  messageID: string,
  skills: ReadonlyArray<{ readonly id: string; readonly name?: string }>,
): Record<string, unknown> => ({
  sessionID: "ses_root",
  messageID,
  prompt: { skills },
});

describe("skill statistics ledger", () => {
  test("appendSkillLoad counts a trigger once per key and keeps the display name", () => {
    const ledger: SkillStatisticsLedger = {
      version: 1,
      root: "ses_root",
      updatedAt: 0,
      sessions: [],
    };
    const first = appendSkillLoad(
      ledger,
      {
        sessionID: "ses_root",
        origin: "primary",
        skillID: "tdd",
        name: "TDD",
        trigger: "tool",
        key: "tool:msg_1:call_1",
      },
      10,
    );
    expect(first.changed).toBe(true);
    const duplicate = appendSkillLoad(
      first.ledger,
      {
        sessionID: "ses_root",
        origin: "primary",
        skillID: "tdd",
        trigger: "tool",
        key: "tool:msg_1:call_1",
      },
      11,
    );
    expect(duplicate.changed).toBe(false);
    const second = appendSkillLoad(
      duplicate.ledger,
      {
        sessionID: "ses_root",
        origin: "primary",
        skillID: "tdd",
        trigger: "prompt",
        key: "prompt:msg_2:tdd",
      },
      12,
    );
    const stored = second.ledger.sessions[0];
    expect(stored?.skills[0]).toEqual({
      id: "tdd",
      name: "TDD",
      counts: { tool: 1, prompt: 1, direct: 0 },
    });
    expect(stored?.seen).toEqual(["tool:msg_1:call_1", "prompt:msg_2:tdd"]);
  });

  test("aggregateSkillStatistics splits primary and subagent counts per skill", () => {
    const ledger: SkillStatisticsLedger = {
      version: 1,
      root: "ses_root",
      updatedAt: 3,
      sessions: [
        {
          sessionID: "ses_root",
          origin: "primary",
          skills: [
            { id: "tdd", name: "TDD", counts: { tool: 1, prompt: 0, direct: 0 } },
            { id: "how", counts: { tool: 0, prompt: 1, direct: 0 } },
          ],
          seen: [],
        },
        {
          sessionID: "ses_child",
          origin: "subagent",
          skills: [{ id: "tdd", counts: { tool: 2, prompt: 0, direct: 1 } }],
          seen: [],
        },
      ],
    };
    expect(aggregateSkillStatistics(ledger)).toEqual({
      root: "ses_root",
      skills: [
        {
          id: "how",
          primary: { tool: 0, prompt: 1, direct: 0 },
          subagent: { tool: 0, prompt: 0, direct: 0 },
        },
        {
          id: "tdd",
          name: "TDD",
          primary: { tool: 1, prompt: 0, direct: 0 },
          subagent: { tool: 2, prompt: 0, direct: 1 },
        },
      ],
    });
  });

  test("tool and prompt hooks record loads and ignore duplicates and failures", async () => {
    const sessions = new Map<string, FakeSession>([["ses_root", {}]]);
    const host = makeHost({ sessions });
    await attach(host);
    expect(host.subscribed).toEqual([["session.skill.activated"]]);

    await fire(host.hooks.tool, toolEvent());
    await fire(host.hooks.tool, toolEvent());
    await fire(host.hooks.tool, toolEvent({ id: "call_2", status: "error" }));
    await fire(host.hooks.tool, toolEvent({ id: "call_3", codemode: true }));
    await fire(
      host.hooks.prompt,
      promptEvent("msg_2", [{ id: "tdd", name: "TDD" }, { id: "tdd" }]),
    );
    await fire(host.hooks.prompt, promptEvent("msg_2", [{ id: "tdd" }]));

    expect(await host.stats("ses_root")).toEqual({
      root: "ses_root",
      skills: [
        {
          id: "tdd",
          name: "TDD",
          primary: { tool: 1, prompt: 1, direct: 0 },
          subagent: { tool: 0, prompt: 0, direct: 0 },
        },
      ],
    });
    expect(host.emitted).toEqual([
      { name: "skillStatisticsChanged", data: { rootSessionID: "ses_root" } },
      { name: "skillStatisticsChanged", data: { rootSessionID: "ses_root" } },
    ]);
  });

  test("subagent sessions keep their own ledger entry and roll up to the root", async () => {
    const sessions = new Map<string, FakeSession>([
      ["ses_root", {}],
      ["ses_child", { parentID: "ses_root" }],
      ["ses_grand", { parentID: "ses_child" }],
    ]);
    const events = [
      {
        id: "evt_1",
        type: "session.skill.activated",
        created: 5,
        data: { sessionID: "ses_grand", id: "how", name: "How", text: "body" },
      },
    ];
    const host = makeHost({ sessions, events });
    await attach(host, true);

    await fire(
      host.hooks.tool,
      toolEvent({ sessionID: "ses_root", messageID: "msg_1", id: "call_1", input: { id: "tdd" } }),
    );
    await fire(
      host.hooks.tool,
      toolEvent({ sessionID: "ses_child", messageID: "msg_2", id: "call_2", input: { id: "tdd" } }),
    );

    expect(await host.stats("ses_child")).toEqual({
      root: "ses_root",
      skills: [
        {
          id: "how",
          name: "How",
          primary: { tool: 0, prompt: 0, direct: 0 },
          subagent: { tool: 0, prompt: 0, direct: 1 },
        },
        {
          id: "tdd",
          name: "TDD",
          primary: { tool: 1, prompt: 0, direct: 0 },
          subagent: { tool: 1, prompt: 0, direct: 0 },
        },
      ],
    });
    const ledger = decodeSkillStatisticsLedger(host.store.get(skillStatisticsKey("ses_root")));
    expect(
      ledger?.sessions.map((session) => [session.sessionID, session.origin]).toSorted(),
    ).toEqual([
      ["ses_child", "subagent"],
      ["ses_grand", "subagent"],
      ["ses_root", "primary"],
    ]);
  });

  test("stored statistics survive a plugin reload and an empty message page", async () => {
    const store = new Map<string, Schema.Json>();
    const sessions = new Map<string, FakeSession>([["ses_root", {}]]);
    const first = makeHost({ store, sessions });
    await attach(first);
    await fire(first.hooks.tool, toolEvent());

    const second = makeHost({ store, sessions });
    await attach(second);
    expect(await second.stats("ses_root")).toEqual({
      root: "ses_root",
      skills: [
        {
          id: "tdd",
          name: "TDD",
          primary: { tool: 1, prompt: 0, direct: 0 },
          subagent: { tool: 0, prompt: 0, direct: 0 },
        },
      ],
    });
  });
});
