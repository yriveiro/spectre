import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Tool } from "@opencode/plugin/effect";
import { Cause, Effect, Exit } from "effect";
import { agentIds } from "../../agents";
import {
  attachRoutingGuard,
  DELEGATION_KEY,
  ESCALATION_SENTINEL,
  PROFILE_ATTACHMENT_KEY,
  rememberChoice,
  SUBAGENT_MODEL_DESCRIPTION,
} from "../../tools/definitions/routing";
import { useTempDirs } from "../fixture";

const temp = useTempDirs("routing-guard");

interface ContextEvent {
  readonly agent: string;
  tools: Record<string, { description: string; input: unknown }>;
}

interface BeforeEvent {
  tool: string;
  readonly sessionID: string;
  readonly agent: string;
  readonly messageID: string;
  readonly id: string;
  input: unknown;
}

interface AfterEvent {
  tool: string;
  readonly sessionID: string;
  readonly agent: string;
  readonly messageID: string;
  readonly id: string;
  readonly input?: unknown;
  readonly status: "completed" | "error";
  readonly result?: unknown;
}

interface SessionOverride {
  readonly directory?: string;
  readonly parentID?: string;
  readonly metadata?: Record<string, unknown>;
  readonly model?: { readonly providerID: string; readonly id: string };
}

const attachmentMetadata = (
  current: Record<string, unknown>,
  history: ReadonlyArray<Record<string, unknown>> = [],
): Record<string, unknown> => ({
  [PROFILE_ATTACHMENT_KEY]: { current, history },
});

type GuardHandlers = {
  contextHandler?: (event: ContextEvent) => Effect.Effect<void>;
  beforeHandler?: (event: BeforeEvent) => Effect.Effect<void, Tool.Error>;
  afterHandler?: (event: AfterEvent) => Effect.Effect<void>;
};

const sessionView = (
  sessionID: string,
  row: SessionOverride | undefined,
  directory: string,
  sessionDirectory: string | undefined,
) => {
  if (row === undefined) {
    return sessionDirectory === undefined
      ? undefined
      : { location: { directory: sessionDirectory } };
  }
  return {
    id: sessionID,
    location: { directory: row.directory ?? sessionDirectory ?? directory },
    ...(row.parentID === undefined ? {} : { parentID: row.parentID }),
    ...(row.metadata === undefined ? {} : { metadata: row.metadata }),
    ...(row.model === undefined ? {} : { model: row.model }),
  };
};

const buildGuardContext = (
  directory: string,
  sessionDirectory?: string,
  models?: ReadonlyArray<unknown>,
  sessionOverrides?: Record<string, SessionOverride>,
) => {
  const handlers: GuardHandlers = {};
  const sessions: Record<string, SessionOverride> = { ...(sessionOverrides ?? {}) };
  const ctx = {
    location: { directory },
    ...(models === undefined ? {} : { model: { list: () => Effect.succeed({ data: models }) } }),
    session: {
      hook: (name: string, cb: (event: ContextEvent) => Effect.Effect<void>) => {
        if (name === "context") handlers.contextHandler = cb;
        return Effect.void;
      },
      get: ({ sessionID }: { readonly sessionID: string }) =>
        Effect.succeed(sessionView(sessionID, sessions[sessionID], directory, sessionDirectory)),
      update: ({
        sessionID,
        metadata,
      }: {
        readonly sessionID: string;
        readonly metadata?: Record<string, unknown>;
      }) => {
        const row = sessions[sessionID];
        if (row !== undefined && metadata !== undefined) sessions[sessionID] = { ...row, metadata };
        return Effect.void;
      },
    },
    tool: {
      hook: (name: string, cb: (event: BeforeEvent) => Effect.Effect<void, Tool.Error>) => {
        if (name === "execute.before") handlers.beforeHandler = cb;
        if (name === "execute.after")
          handlers.afterHandler = cb as unknown as GuardHandlers["afterHandler"];
        return Effect.void;
      },
    },
  };
  return { ctx, handlers, sessions };
};

const setupRoutingGuard = async (
  directory: string,
  sessionDirectory?: string,
  models?: ReadonlyArray<unknown>,
  sessionOverrides?: Record<string, SessionOverride>,
) => {
  const { ctx, handlers, sessions } = buildGuardContext(
    directory,
    sessionDirectory,
    models,
    sessionOverrides,
  );
  await Effect.runPromise(Effect.scoped(attachRoutingGuard(ctx as never)));
  if (handlers.contextHandler === undefined || handlers.beforeHandler === undefined) {
    throw new Error("routing guard hooks did not register");
  }
  return {
    contextHandler: handlers.contextHandler,
    beforeHandler: handlers.beforeHandler,
    afterHandler: handlers.afterHandler,
    sessions,
  };
};

beforeEach(() => {
  rememberChoice("ses_guard", undefined);
});

const runContextFor = async (
  contextHandler: (event: ContextEvent) => Effect.Effect<void>,
  agent: string,
) => {
  const model = { type: "string", description: "Original model description" };
  const event: ContextEvent = {
    agent,
    tools: {
      subagent: {
        description: "Original subagent description",
        input: { type: "object", properties: { model } },
      },
    },
  };
  await Effect.runPromise(contextHandler(event));
  return model.description;
};

const beforeEvent = (overrides: Partial<BeforeEvent> = {}): BeforeEvent => ({
  tool: "subagent",
  sessionID: "ses_guard",
  agent: "spectre",
  messageID: "msg_guard",
  id: "call_guard",
  input: {
    agent: "operator",
    description: "Run task",
    prompt: "Do work",
  },
  ...overrides,
});

const errorOf = (exit: Exit.Exit<void, Tool.Error>): Tool.Error => {
  const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
  expect(error).toBeInstanceOf(Tool.Error);
  return error as Tool.Error;
};

const afterEvent = (overrides: Partial<AfterEvent> = {}): AfterEvent => ({
  ...beforeEvent(),
  status: "completed",
  ...overrides,
});

const simpleConfig = JSON.stringify({
  models: { sonnet: "github-copilot/claude-sonnet-4.6" },
});

const twoModelConfig = JSON.stringify({
  models: {
    sonnet: "github-copilot/claude-sonnet-4.6",
    gemini: "github-copilot/gemini-2.5-pro",
  },
  priority: ["sonnet", "gemini"],
});

describe("routing guard", () => {
  test("context hook rewrites subagent.input.properties.model.description for spectre only", async () => {
    const dir = temp();
    const { contextHandler } = await setupRoutingGuard(dir);

    expect(await runContextFor(contextHandler, "build")).toBe("Original model description");
    expect(await runContextFor(contextHandler, "operator")).toBe("Original model description");
    expect(await runContextFor(contextHandler, "spectre")).toBe(SUBAGENT_MODEL_DESCRIPTION);
  });

  test("execute.before allows an allowed provider/model#variant on new spawn", async () => {
    const dir = temp();
    await Bun.write(
      join(dir, "spectre.json"),
      JSON.stringify({
        models: {
          sonnet: "github-copilot/claude-sonnet-4.6",
        },
      }),
    );

    const { beforeHandler } = await setupRoutingGuard(dir);
    rememberChoice("ses_guard", {
      profile: "sonnet",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
    });
    const exit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          input: {
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "github-copilot/claude-sonnet-4.6#medium",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(exit)).toBe(true);
  });

  test("execute.before rejects a non-Spectre agent from a Spectre caller", async () => {
    const dir = temp();
    await Bun.write(
      join(dir, "spectre.json"),
      JSON.stringify({
        models: {
          sonnet: "github-copilot/claude-sonnet-4.6",
        },
      }),
    );

    const { beforeHandler } = await setupRoutingGuard(dir);

    for (const agent of ["general", "build", "plan", "explore", "custom-agent"]) {
      const exit = await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            input: {
              agent,
              description: "Run task",
              prompt: "Do work",
            },
          }),
        ),
      );
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        const failReason = exit.cause.reasons.find((r) => r._tag === "Fail");
        if (failReason === undefined) throw new Error("expected Fail reason");
        expect(failReason.error).toBeInstanceOf(Tool.Error);
        expect((failReason.error as Tool.Error).message).toContain(
          `Agent "${agent}" is not a Spectre agent`,
        );
      }
    }

    for (const agent of agentIds) {
      rememberChoice("ses_guard", {
        profile: "sonnet",
        agent,
        ref: "github-copilot/claude-sonnet-4.6#medium",
      });
      const exit = await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            input: {
              agent,
              description: "Run task",
              prompt: "Do work",
              model: "github-copilot/claude-sonnet-4.6#medium",
            },
          }),
        ),
      );
      expect(Exit.isSuccess(exit)).toBe(true);
    }

    const resumeExit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          input: {
            sessionID: "ses_existing",
            agent: "general",
            prompt: "Continue",
          },
        }),
      ),
    );
    expect(Exit.isFailure(resumeExit)).toBe(true);

    const otherCallerExit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          agent: "build",
          input: {
            agent: "general",
            description: "Run task",
            prompt: "Do work",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(otherCallerExit)).toBe(true);
  });

  test("execute.before rejects an unallowed provider/unapproved-model with Tool.Error", async () => {
    const dir = temp();
    await Bun.write(
      join(dir, "spectre.json"),
      JSON.stringify({
        models: {
          sonnet: "github-copilot/claude-sonnet-4.6",
        },
      }),
    );

    const { beforeHandler } = await setupRoutingGuard(dir);
    const exit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          input: {
            agent: "spectre",
            description: "Run task",
            prompt: "Do work",
            model: "provider/unapproved-model",
          },
        }),
      ),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      const failReason = exit.cause.reasons.find((r) => r._tag === "Fail");
      if (failReason === undefined) throw new Error("expected Fail reason");
      expect(failReason.error).toBeInstanceOf(Tool.Error);
      expect((failReason.error as Tool.Error).message).toContain(
        'Model "provider/unapproved-model" is not in spectre.json models allowlist (github-copilot/claude-sonnet-4.6).',
      );
    }
  });

  test("execute.before allows sessionID follow-up calls and declined or unconfigured directories", async () => {
    const configuredDir = temp();
    await Bun.write(
      join(configuredDir, "spectre.json"),
      JSON.stringify({
        models: {
          sonnet: "github-copilot/claude-sonnet-4.6",
        },
      }),
    );
    const { beforeHandler: configuredBefore } = await setupRoutingGuard(
      configuredDir,
      undefined,
      undefined,
      {
        ses_existing: {
          directory: configuredDir,
          metadata: attachmentMetadata({
            profile: "sonnet",
            agent: "operator",
            ref: "provider/unapproved-model",
            crosscheck: false,
          }),
        },
      },
    );
    const resumeExit = await Effect.runPromiseExit(
      configuredBefore(
        beforeEvent({
          input: {
            sessionID: "ses_existing",
            agent: "operator",
            prompt: "Continue",
            model: "provider/unapproved-model",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(resumeExit)).toBe(true);

    const declinedDir = temp();
    await Bun.write(join(declinedDir, "spectre.json"), JSON.stringify({ setup: "declined" }));
    const { beforeHandler: declinedBefore } = await setupRoutingGuard(declinedDir);
    rememberChoice("ses_guard", {
      profile: "sonnet",
      agent: "operator",
      ref: "provider/unapproved-model",
    });
    const declinedExit = await Effect.runPromiseExit(
      declinedBefore(
        beforeEvent({
          input: {
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "provider/unapproved-model",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(declinedExit)).toBe(true);

    const emptyDir = temp();
    const { beforeHandler: emptyBefore } = await setupRoutingGuard(emptyDir);
    rememberChoice("ses_guard", {
      profile: "sonnet",
      agent: "operator",
      ref: "provider/unapproved-model",
    });
    const emptyExit = await Effect.runPromiseExit(
      emptyBefore(
        beforeEvent({
          input: {
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "provider/unapproved-model",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(emptyExit)).toBe(true);
  });

  test("attachRoutingGuard enforces pinned #variant entries, rejects empty sessionID bypasses, and allows fallback when zero allowlist models are spendable", async () => {
    const dir = temp();
    await Bun.write(
      join(dir, "spectre.json"),
      JSON.stringify({ models: { pinned: "github-copilot/claude-sonnet-4.6#low" } }),
    );
    const { beforeHandler } = await setupRoutingGuard(dir);
    rememberChoice("ses_guard", {
      profile: "pinned",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#low",
    });

    const exactExit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          input: {
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "github-copilot/claude-sonnet-4.6#low",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(exactExit)).toBe(true);

    const wrongVariantExit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          input: {
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "github-copilot/claude-sonnet-4.6#max",
          },
        }),
      ),
    );
    expect(Exit.isFailure(wrongVariantExit)).toBe(true);

    const emptySessionExit = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          input: {
            sessionID: "   ",
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "provider/unapproved-model",
          },
        }),
      ),
    );
    expect(Exit.isFailure(emptySessionExit)).toBe(true);

    const { beforeHandler: fallbackBefore } = await setupRoutingGuard(dir, undefined, [
      {
        providerID: "other-provider",
        id: "fallback-model",
        name: "Fallback",
        family: "other",
        variants: [{ id: "high" }],
        cost: [{ input: 1, output: 2 }],
        enabled: true,
        status: "active",
        capabilities: { tools: true },
      },
    ]);
    rememberChoice("ses_guard", {
      profile: "pinned",
      agent: "operator",
      ref: "other-provider/fallback-model#high",
    });
    const fallbackExit = await Effect.runPromiseExit(
      fallbackBefore(
        beforeEvent({
          input: {
            agent: "operator",
            description: "Run task",
            prompt: "Do work",
            model: "other-provider/fallback-model#high",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(fallbackExit)).toBe(true);
  });

  test("attachRoutingGuard degrades gracefully on partial ctx mocks", async () => {
    const dir = temp();
    const exit = await Effect.runPromiseExit(
      Effect.scoped(attachRoutingGuard({ location: { directory: dir } } as never)),
    );
    expect(Exit.isSuccess(exit)).toBe(true);
  });

  test("context hook decorates STATUS: ESCALATE messages for spectre without mutating system", async () => {
    const dir = temp();
    const { contextHandler } = await setupRoutingGuard(dir);
    const system = [{ type: "text", text: "Static system prompt" }];
    const makeMessages = () => [
      {
        role: "user",
        metadata: { source: "subagent" },
        content: [
          {
            type: "text",
            text: `<background-result kind="subagent" sessionID="ses_child" state="completed" description="Work">
STATUS: ESCALATE
REASON: AMBIGUITY
BLOCKER: Two options exist.
</background-result>`,
          },
        ],
      },
    ];

    const operatorMessages = makeMessages();
    await Effect.runPromise(
      contextHandler({
        agent: "operator",
        tools: {},
        system,
        messages: operatorMessages,
      } as never),
    );
    expect(operatorMessages[0]?.content[0]?.text).not.toContain(ESCALATION_SENTINEL);

    const spectreMessages = makeMessages();
    await Effect.runPromise(
      contextHandler({
        agent: "spectre",
        tools: {},
        system,
        messages: spectreMessages,
      } as never),
    );
    expect(spectreMessages[0]?.content[0]?.text).toContain(ESCALATION_SENTINEL);
    expect(system).toEqual([{ type: "text", text: "Static system prompt" }]);
  });

  test("execute.after and prompt hooks sync DELEGATION_KEY for root spectre sessions only", async () => {
    const dir = temp();
    const puts: Array<{ sessionID: string; key: string; value: string }> = [];
    const removes: Array<{ sessionID: string; key: string }> = [];
    let promptHandler: ((event: { sessionID: string }) => Effect.Effect<void>) | undefined;
    let afterHandler:
      | ((event: {
          tool: string;
          sessionID: string;
          agent: string;
          messageID: string;
          id: string;
          input: unknown;
          status: "completed" | "error";
        }) => Effect.Effect<void>)
      | undefined;

    const ctx = {
      location: { directory: dir },
      session: {
        hook: (name: string, cb: (event: never) => Effect.Effect<void>) => {
          if (name === "prompt") promptHandler = cb as typeof promptHandler;
          return Effect.void;
        },
        get: ({ sessionID }: { sessionID: string }) =>
          Effect.succeed({
            id: sessionID,
            parentID: sessionID === "ses_child" ? "ses_root" : undefined,
            location: { directory: dir },
          }),
        instructions: {
          entry: {
            put: (args: { sessionID: string; key: string; value: string }) => {
              puts.push(args);
              return Effect.void;
            },
            remove: (args: { sessionID: string; key: string }) => {
              removes.push(args);
              return Effect.void;
            },
          },
        },
      },
      tool: {
        hook: (name: string, cb: (event: never) => Effect.Effect<void>) => {
          if (name === "execute.after") afterHandler = cb as typeof afterHandler;
          return Effect.void;
        },
      },
    };

    await Effect.runPromise(Effect.scoped(attachRoutingGuard(ctx as never)));
    if (promptHandler === undefined || afterHandler === undefined) {
      throw new Error("expected prompt and execute.after hooks");
    }

    for (let i = 1; i <= 4; i += 1) {
      await Effect.runPromise(
        afterHandler({
          tool: "read",
          sessionID: "ses_child",
          agent: "spectre",
          messageID: "m1",
          id: `c${i}`,
          input: { path: `child_${i}.ts` },
          status: "completed",
        }),
      );
    }
    expect(puts).toHaveLength(0);

    await Effect.runPromise(
      afterHandler({
        tool: "shell",
        sessionID: "ses_root",
        agent: "spectre",
        messageID: "m2",
        id: "s1",
        input: { command: "bun test" },
        status: "completed",
      }),
    );
    expect(puts).toHaveLength(0);

    await Effect.runPromise(
      afterHandler({
        tool: "shell",
        sessionID: "ses_root",
        agent: "spectre",
        messageID: "m3",
        id: "s2",
        input: { command: "bun run typecheck" },
        status: "completed",
      }),
    );
    expect(puts).toHaveLength(1);
    expect(puts[0]?.sessionID).toBe("ses_root");
    expect(puts[0]?.key).toBe(DELEGATION_KEY);

    await Effect.runPromise(promptHandler({ sessionID: "ses_root" }));
    expect(removes).toEqual([{ sessionID: "ses_root", key: DELEGATION_KEY }]);

    const declinedDir = temp();
    await Bun.write(join(declinedDir, "spectre.json"), JSON.stringify({ setup: "declined" }));
    const declinedPuts: Array<unknown> = [];
    let declinedAfter: typeof afterHandler | undefined;
    await Effect.runPromise(
      Effect.scoped(
        attachRoutingGuard({
          location: { directory: declinedDir },
          session: {
            hook: () => Effect.void,
            get: () => Effect.succeed({ id: "ses_dec", location: { directory: declinedDir } }),
            instructions: {
              entry: {
                put: (args: unknown) => {
                  declinedPuts.push(args);
                  return Effect.void;
                },
                remove: () => Effect.void,
              },
            },
          },
          tool: {
            hook: (name: string, cb: (event: never) => Effect.Effect<void>) => {
              if (name === "execute.after") declinedAfter = cb as NonNullable<typeof afterHandler>;
              return Effect.void;
            },
          },
        } as never),
      ),
    );
    if (declinedAfter === undefined) {
      throw new Error("expected execute.after hook");
    }
    for (let i = 1; i <= 2; i += 1) {
      await Effect.runPromise(
        declinedAfter({
          tool: "shell",
          sessionID: "ses_dec",
          agent: "spectre",
          messageID: "m4",
          id: `d${i}`,
          input: { command: "bun test" },
          status: "completed",
        }),
      );
    }
    expect(declinedPuts).toHaveLength(0);
  });

  test("execute.after counts ripgrep and glob sweeps toward search drift and resets on subagent", async () => {
    const dir = temp();
    const puts: Array<{ sessionID: string; key: string; value: string }> = [];
    const removes: Array<{ sessionID: string; key: string }> = [];
    let afterHandler:
      | ((event: {
          tool: string;
          sessionID: string;
          agent: string;
          messageID: string;
          id: string;
          input: unknown;
          status: "completed" | "error";
        }) => Effect.Effect<void>)
      | undefined;

    await Effect.runPromise(
      Effect.scoped(
        attachRoutingGuard({
          location: { directory: dir },
          session: {
            hook: () => Effect.void,
            get: () => Effect.succeed({ id: "ses_sweep", location: { directory: dir } }),
            instructions: {
              entry: {
                put: (args: { sessionID: string; key: string; value: string }) => {
                  puts.push(args);
                  return Effect.void;
                },
                remove: (args: { sessionID: string; key: string }) => {
                  removes.push(args);
                  return Effect.void;
                },
              },
            },
          },
          tool: {
            hook: (name: string, cb: (event: never) => Effect.Effect<void>) => {
              if (name === "execute.after") afterHandler = cb as typeof afterHandler;
              return Effect.void;
            },
          },
        } as never),
      ),
    );
    if (afterHandler === undefined) throw new Error("expected execute.after hook");

    const calls = [
      { tool: "glob", input: { pattern: "**/*.ts" } },
      { tool: "ripgrep", input: { pattern: "alpha", path: "tools" } },
      { tool: "ripgrep", input: { pattern: "beta", path: "tools" } },
      { tool: "read", input: { path: "tools/a.ts" } },
    ];
    for (const [i, call] of calls.entries()) {
      await Effect.runPromise(
        afterHandler({
          tool: call.tool,
          sessionID: "ses_sweep",
          agent: "spectre",
          messageID: "m1",
          id: `sw${i}`,
          input: call.input,
          status: "completed",
        }),
      );
    }
    expect(puts).toHaveLength(1);
    expect(puts[0]?.value).toContain("Delegation drift:");

    await Effect.runPromise(
      afterHandler({
        tool: "subagent",
        sessionID: "ses_sweep",
        agent: "spectre",
        messageID: "m2",
        id: "sub1",
        input: { agent: "operator" },
        status: "completed",
      }),
    );
    expect(removes).toEqual([{ sessionID: "ses_sweep", key: DELEGATION_KEY }]);

    for (let i = 1; i <= 3; i += 1) {
      await Effect.runPromise(
        afterHandler({
          tool: "edit",
          sessionID: "ses_sweep",
          agent: "spectre",
          messageID: "m3",
          id: `ed${i}`,
          input: { path: `file_${i}.ts` },
          status: "completed",
        }),
      );
    }
    expect(puts).toHaveLength(2);
    expect(puts[1]?.value).toContain("3 files mutated inline");
  });

  test("execute.before enforces cross-family diversity for spectre review/crosscheck spawns", async () => {
    const dir = temp();
    await Bun.write(
      join(dir, "spectre.json"),
      JSON.stringify({
        models: {
          claude: "github-copilot/claude-sonnet-4.6",
          gemini: "github-copilot/gemini-2.5-pro",
        },
        crosscheck: ["gemini", "claude"],
      }),
    );

    const models = [
      {
        providerID: "github-copilot",
        id: "claude-sonnet-4.6",
        name: "Claude Sonnet 4.6",
        family: "claude",
        variants: [{ id: "medium" }],
        cost: [{ input: 3, output: 15 }],
        enabled: true,
        status: "active",
        capabilities: { tools: true },
      },
      {
        providerID: "github-copilot",
        id: "gemini-2.5-pro",
        name: "Gemini 2.5 Pro",
        family: "gemini",
        variants: [{ id: "high" }],
        cost: [{ input: 2, output: 10 }],
        enabled: true,
        status: "active",
        capabilities: { tools: true },
      },
    ];

    let beforeHandler: ((event: BeforeEvent) => Effect.Effect<void, Tool.Error>) | undefined;
    await Effect.runPromise(
      Effect.scoped(
        attachRoutingGuard({
          location: { directory: dir },
          model: { list: () => Effect.succeed({ data: models }) },
          session: {
            hook: () => Effect.void,
            get: () =>
              Effect.succeed({
                id: "ses_parent",
                location: { directory: dir },
                model: { providerID: "github-copilot", id: "claude-sonnet-4.6" },
              }),
          },
          tool: {
            hook: (name: string, cb: (event: BeforeEvent) => Effect.Effect<void, Tool.Error>) => {
              if (name === "execute.before") beforeHandler = cb;
              return Effect.void;
            },
          },
        } as never),
      ),
    );
    if (beforeHandler === undefined) throw new Error("expected execute.before hook");

    const sameFamilyReview = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          agent: "spectre",
          input: {
            agent: "operator",
            description: "Run adversarial review on guard changes",
            prompt: "Review diff",
            model: "github-copilot/claude-sonnet-4.6#medium",
          },
        }),
      ),
    );
    expect(Exit.isFailure(sameFamilyReview)).toBe(true);
    if (Exit.isFailure(sameFamilyReview)) {
      const failReason = sameFamilyReview.cause.reasons.find((r) => r._tag === "Fail");
      if (failReason === undefined) throw new Error("expected Fail reason");
      expect(failReason.error).toBeInstanceOf(Tool.Error);
      expect((failReason.error as Tool.Error).message).toContain("github-copilot/gemini-2.5-pro");
    }

    rememberChoice("ses_guard", {
      profile: "review",
      agent: "operator",
      ref: "github-copilot/gemini-2.5-pro#high",
    });
    const diffFamilyReview = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          agent: "spectre",
          input: {
            agent: "operator",
            description: "Run crosscheck on guard changes",
            prompt: "Review diff",
            model: "github-copilot/gemini-2.5-pro#high",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(diffFamilyReview)).toBe(true);

    rememberChoice("ses_guard", {
      profile: "review",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
    });
    const sameFamilyNonReview = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          agent: "spectre",
          input: {
            agent: "operator",
            description: "Implement guard changes",
            prompt: "Edit file",
            model: "github-copilot/claude-sonnet-4.6#medium",
          },
        }),
      ),
    );
    expect(Exit.isSuccess(sameFamilyNonReview)).toBe(true);
  });

  test("execute.before refuses a new spawn without a pending routing choice", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const { beforeHandler } = await setupRoutingGuard(dir);
    const error = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            input: {
              agent: "operator",
              description: "Run task",
              prompt: "Do work",
              model: "github-copilot/claude-sonnet-4.6#medium",
            },
          }),
        ),
      ),
    );
    expect(error.message).toContain("Forbidden profile attachment");
    expect(error.message).toContain("tools.spectre.routing");
    expect(error.message).toContain("profile.model.ref");
  });

  test("execute.before refuses a new spawn with no model ref", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const { beforeHandler } = await setupRoutingGuard(dir);
    const error = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            input: { agent: "operator", description: "Run task", prompt: "Do work" },
          }),
        ),
      ),
    );
    expect(error.message).toContain("Forbidden profile attachment");
    expect(error.message).toContain("no model ref");
    expect(error.message).toContain("tools.spectre.routing");
  });

  test("exact primary claim succeeds and execute.after writes child metadata", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const { beforeHandler, afterHandler, sessions } = await setupRoutingGuard(
      dir,
      undefined,
      undefined,
      {
        ses_child: { directory: dir, metadata: { unrelated: "keep" } },
      },
    );
    if (afterHandler === undefined) throw new Error("expected execute.after hook");
    rememberChoice("ses_guard", {
      profile: "sonnet",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
      crosscheck: "github-copilot/gemini-2.5-pro#high",
    });
    const call = beforeEvent({
      id: "call_attach",
      input: {
        agent: "operator",
        description: "Run task",
        prompt: "Do work",
        model: "github-copilot/claude-sonnet-4.6#medium",
      },
    });
    expect(Exit.isSuccess(await Effect.runPromiseExit(beforeHandler(call)))).toBe(true);
    await Effect.runPromise(
      afterHandler(
        afterEvent({
          id: "call_attach",
          input: call.input,
          result: {
            output: { sessionID: "ses_child", status: "running", output: "started" },
            metadata: { sessionID: "ses_child" },
          },
        }),
      ),
    );
    expect(sessions.ses_child?.metadata).toEqual({
      unrelated: "keep",
      [PROFILE_ATTACHMENT_KEY]: {
        current: {
          profile: "sonnet",
          agent: "operator",
          ref: "github-copilot/claude-sonnet-4.6#medium",
          crosscheck: false,
        },
        history: [],
      },
    });
  });

  test("execute.before rejects agent and model mismatches without consuming the pending choice", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const { beforeHandler } = await setupRoutingGuard(dir);
    rememberChoice("ses_guard", {
      profile: "sonnet",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
    });
    const agentError = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            id: "call_agent_mismatch",
            input: {
              agent: "spectre",
              description: "Run task",
              prompt: "Do work",
              model: "github-copilot/claude-sonnet-4.6#medium",
            },
          }),
        ),
      ),
    );
    expect(agentError.message).toContain("Forbidden profile attachment");
    expect(agentError.message).toContain('targets agent "operator", not "spectre"');
    const modelError = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            id: "call_model_mismatch",
            input: {
              agent: "operator",
              description: "Run task",
              prompt: "Do work",
              model: "github-copilot/claude-sonnet-4.6#high",
            },
          }),
        ),
      ),
    );
    expect(modelError.message).toContain("Forbidden profile attachment");
    expect(modelError.message).toContain("does not offer model");
    expect(
      Exit.isSuccess(
        await Effect.runPromiseExit(
          beforeHandler(
            beforeEvent({
              id: "call_after_mismatch",
              input: {
                agent: "operator",
                description: "Run task",
                prompt: "Do work",
                model: "github-copilot/claude-sonnet-4.6#medium",
              },
            }),
          ),
        ),
      ),
    ).toBe(true);
  });

  test("execute.before refuses reuse of an already consumed pending side", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const { beforeHandler } = await setupRoutingGuard(dir);
    rememberChoice("ses_guard", {
      profile: "sonnet",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
    });
    const input = {
      agent: "operator",
      description: "Run task",
      prompt: "Do work",
      model: "github-copilot/claude-sonnet-4.6#medium",
    };
    expect(
      Exit.isSuccess(
        await Effect.runPromiseExit(beforeHandler(beforeEvent({ id: "call_first", input }))),
      ),
    ).toBe(true);
    const error = errorOf(
      await Effect.runPromiseExit(beforeHandler(beforeEvent({ id: "call_reuse", input }))),
    );
    expect(error.message).toContain("Forbidden profile attachment");
    expect(error.message).toContain("already consumed");
  });

  test("one routing choice attaches a primary and its crosscheck independently", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), twoModelConfig);
    const { beforeHandler, afterHandler, sessions } = await setupRoutingGuard(
      dir,
      undefined,
      undefined,
      {
        ses_primary: { directory: dir, metadata: { primaryKeep: true } },
        ses_reviewer: { directory: dir, metadata: { reviewerKeep: true } },
      },
    );
    if (afterHandler === undefined) throw new Error("expected execute.after hook");
    rememberChoice("ses_guard", {
      profile: "review",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
      crosscheck: "github-copilot/gemini-2.5-pro#high",
    });
    const primary = beforeEvent({
      id: "call_primary",
      input: {
        agent: "operator",
        description: "Run task",
        prompt: "Do work",
        model: "github-copilot/claude-sonnet-4.6#medium",
      },
    });
    const reviewer = beforeEvent({
      id: "call_reviewer",
      input: {
        agent: "operator",
        description: "Run task",
        prompt: "Review work",
        model: "github-copilot/gemini-2.5-pro#high",
      },
    });
    expect(Exit.isSuccess(await Effect.runPromiseExit(beforeHandler(primary)))).toBe(true);
    expect(Exit.isSuccess(await Effect.runPromiseExit(beforeHandler(reviewer)))).toBe(true);
    const reuse = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(beforeEvent({ id: "call_reuse", input: primary.input })),
      ),
    );
    expect(reuse.message).toContain("already consumed");
    await Effect.runPromise(
      afterHandler(
        afterEvent({
          id: "call_primary",
          result: { output: { sessionID: "ses_primary", status: "running", output: "ok" } },
        }),
      ),
    );
    await Effect.runPromise(
      afterHandler(
        afterEvent({
          id: "call_reviewer",
          result: { metadata: { sessionID: "ses_reviewer" } },
        }),
      ),
    );
    expect(sessions.ses_primary?.metadata?.[PROFILE_ATTACHMENT_KEY]).toEqual({
      current: {
        profile: "review",
        agent: "operator",
        ref: "github-copilot/claude-sonnet-4.6#medium",
        crosscheck: false,
      },
      history: [],
    });
    expect(sessions.ses_reviewer?.metadata?.[PROFILE_ATTACHMENT_KEY]).toEqual({
      current: {
        profile: "review",
        agent: "operator",
        ref: "github-copilot/gemini-2.5-pro#high",
        crosscheck: true,
      },
      history: [],
    });
  });

  test("execute.before allows a plain resume of an attached child without a new choice", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const attached = {
      profile: "sonnet",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
      crosscheck: false,
    };
    const { beforeHandler } = await setupRoutingGuard(dir, undefined, undefined, {
      ses_child: { directory: dir, metadata: attachmentMetadata(attached) },
    });
    const omitted = beforeEvent({
      input: { sessionID: "ses_child", agent: "operator", prompt: "Continue" },
    });
    expect(Exit.isSuccess(await Effect.runPromiseExit(beforeHandler(omitted)))).toBe(true);
    const equal = beforeEvent({
      input: {
        sessionID: "ses_child",
        agent: "operator",
        prompt: "Continue",
        model: "github-copilot/claude-sonnet-4.6#medium",
      },
    });
    expect(Exit.isSuccess(await Effect.runPromiseExit(beforeHandler(equal)))).toBe(true);
  });

  test("execute.before refuses a resume of a child without a valid attachment", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), simpleConfig);
    const { beforeHandler } = await setupRoutingGuard(dir, undefined, undefined, {
      ses_missing: { directory: dir, metadata: { other: "value" } },
      ses_invalid: {
        directory: dir,
        metadata: {
          [PROFILE_ATTACHMENT_KEY]: {
            current: {
              profile: "sonnet",
              agent: "operator",
              ref: "github-copilot/claude-sonnet-4.6#medium",
              crosscheck: false,
            },
            history: "not-an-array",
          },
        },
      },
    });
    for (const sessionID of ["ses_missing", "ses_invalid"]) {
      const error = errorOf(
        await Effect.runPromiseExit(
          beforeHandler(
            beforeEvent({
              input: { sessionID, agent: "operator", prompt: "Continue" },
            }),
          ),
        ),
      );
      expect(error.message).toContain("Forbidden profile attachment");
      expect(error.message).toContain("has no valid attached routed profile");
      expect(error.message).toContain("tools.spectre.routing");
    }
  });

  test("a resume switch requires a new claimed choice and appends prior history", async () => {
    const dir = temp();
    await Bun.write(join(dir, "spectre.json"), twoModelConfig);
    const oldCurrent = {
      profile: "old",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#medium",
      crosscheck: false,
    };
    const older = {
      profile: "older",
      agent: "operator",
      ref: "github-copilot/claude-sonnet-4.6#low",
      crosscheck: true,
    };
    const { beforeHandler, afterHandler, sessions } = await setupRoutingGuard(
      dir,
      undefined,
      undefined,
      {
        ses_child: {
          directory: dir,
          metadata: {
            unrelated: "keep",
            [PROFILE_ATTACHMENT_KEY]: { current: oldCurrent, history: [older] },
          },
        },
      },
    );
    if (afterHandler === undefined) throw new Error("expected execute.after hook");
    const noRoute = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            id: "call_agent_switch_no_route",
            input: { sessionID: "ses_child", agent: "spectre", prompt: "Continue" },
          }),
        ),
      ),
    );
    expect(noRoute.message).toContain("switches agent");
    expect(noRoute.message).toContain("without a model ref");
    const noChoice = errorOf(
      await Effect.runPromiseExit(
        beforeHandler(
          beforeEvent({
            id: "call_switch_no_choice",
            input: {
              sessionID: "ses_child",
              agent: "operator",
              prompt: "Continue",
              model: "github-copilot/gemini-2.5-pro#high",
            },
          }),
        ),
      ),
    );
    expect(noChoice.message).toContain("no pending routed choice");
    expect(noChoice.message).toContain("tools.spectre.routing");
    rememberChoice("ses_guard", {
      profile: "review",
      agent: "operator",
      ref: "github-copilot/gemini-2.5-pro#high",
    });
    const switched = beforeEvent({
      id: "call_switch",
      input: {
        sessionID: "ses_child",
        agent: "operator",
        prompt: "Continue",
        model: "github-copilot/gemini-2.5-pro#high",
      },
    });
    expect(Exit.isSuccess(await Effect.runPromiseExit(beforeHandler(switched)))).toBe(true);
    await Effect.runPromise(
      afterHandler(
        afterEvent({
          id: "call_switch",
          input: switched.input,
          result: { output: { sessionID: "ses_child", status: "running", output: "ok" } },
        }),
      ),
    );
    expect(sessions.ses_child?.metadata).toEqual({
      unrelated: "keep",
      [PROFILE_ATTACHMENT_KEY]: {
        current: {
          profile: "review",
          agent: "operator",
          ref: "github-copilot/gemini-2.5-pro#high",
          crosscheck: false,
        },
        history: [oldCurrent, older],
      },
    });
  });

  test("prompt hook neutralizes accidental YubiKey ModHex OTP touches and sets queue delivery", async () => {
    const dir = temp();
    let promptHandler:
      | ((event: {
          sessionID: string;
          prompt: { text: string };
          delivery: "steer" | "queue";
        }) => Effect.Effect<void>)
      | undefined;

    await Effect.runPromise(
      Effect.scoped(
        attachRoutingGuard({
          location: { directory: dir },
          session: {
            hook: (name: string, cb: (event: never) => Effect.Effect<void>) => {
              if (name === "prompt") promptHandler = cb as typeof promptHandler;
              return Effect.void;
            },
            get: () => Effect.succeed({ id: "ses_yubi", location: { directory: dir } }),
          },
          tool: { hook: () => Effect.void },
        } as never),
      ),
    );
    if (promptHandler === undefined) throw new Error("expected prompt hook");

    const otpEvent = {
      sessionID: "ses_yubi",
      prompt: { text: "  ccccccbcdefghijklnrtuvbcdefghijklnrtuvbcdefghi  " },
      delivery: "steer" as const,
    };
    await Effect.runPromise(promptHandler(otpEvent));
    expect(otpEvent.prompt.text).toBe(
      "[spectre:yubikey-otp-ignored] Accidental YubiKey OTP input detected; reply with 'Ignored accidental YubiKey touch.' and take no action.",
    );
    expect(otpEvent.delivery as string).toBe("queue");

    const normalEvent = {
      sessionID: "ses_yubi",
      prompt: { text: "Please run the test suite" },
      delivery: "steer" as const,
    };
    await Effect.runPromise(promptHandler(normalEvent));
    expect(normalEvent.prompt.text).toBe("Please run the test suite");
    expect(normalEvent.delivery).toBe("steer");
  });
});
