import { beforeEach, describe, expect, test } from "bun:test";
import { Tool } from "@opencode/plugin/effect";
import { Effect, Exit } from "effect";
import { attachRoutingGuard, type Page, routing } from "../../tools/definitions/routing";
import {
  mechanicalShellBucketOf,
  mechanicalShellMetrics,
  resetMechanicalShellMetrics,
} from "../../tools/definitions/routing/metrics";
import { context, useScratch } from "./fixture";

const scratch = useScratch();

const CONFIG = JSON.stringify({
  models: { light: "acme/falcon-mini" },
  priority: ["light"],
  profiles: { explorer: { effort: "high", match: "one named file", why: "w" } },
});

const ZERO_BUCKETS = {
  test: 0,
  typecheck: 0,
  lint: 0,
  build: 0,
  format: 0,
  other: 0,
};

interface BeforeEvent {
  readonly tool: string;
  readonly sessionID: string;
  readonly agent: string;
  readonly messageID: string;
  readonly id: string;
  readonly input: unknown;
}

interface SessionRow {
  readonly parentID?: string;
  readonly directory?: string;
}

const beforeEvent = (overrides: Partial<BeforeEvent> = {}): BeforeEvent => ({
  tool: "shell",
  sessionID: "ses_root",
  agent: "spectre",
  messageID: "msg_shell_guard",
  id: "call_shell_guard",
  input: { command: "bun test" },
  ...overrides,
});

const setupGuard = async (
  directory: string,
  sessions: Record<string, SessionRow> = { ses_root: {} },
) => {
  let beforeHandler: ((event: BeforeEvent) => Effect.Effect<void, Tool.Error>) | undefined;
  const ctx = {
    location: { directory },
    session: {
      hook: () => Effect.void,
      get: ({ sessionID }: { readonly sessionID: string }) => {
        const row = sessions[sessionID];
        if (row === undefined) return Effect.succeed(undefined);
        return Effect.succeed({
          id: sessionID,
          ...(row.parentID === undefined ? {} : { parentID: row.parentID }),
          location: { directory: row.directory ?? directory },
        });
      },
    },
    tool: {
      hook: (name: string, cb: (event: BeforeEvent) => Effect.Effect<void, Tool.Error>) => {
        if (name === "execute.before") beforeHandler = cb;
        return Effect.void;
      },
    },
  };
  await Effect.runPromise(Effect.scoped(attachRoutingGuard(ctx as never)));
  if (beforeHandler === undefined) throw new Error("routing guard did not register execute.before");
  return { beforeHandler };
};

const failureOf = (exit: Exit.Exit<void, Tool.Error>): Tool.Error => {
  if (!Exit.isFailure(exit)) throw new Error("expected failure");
  const failReason = exit.cause.reasons.find((reason) => reason._tag === "Fail");
  if (failReason === undefined) throw new Error("expected Fail reason");
  return failReason.error as Tool.Error;
};

const resolvedAnswer = async (directory: string): Promise<Page> => {
  const ctx = context(directory, undefined, { ses_project: directory });
  const run = routing(ctx).execute as unknown as (
    given: { readonly profile?: string },
    call: { readonly sessionID: string; readonly agent: string },
  ) => Effect.Effect<{ readonly output: Page }>;
  return (
    await Effect.runPromise(
      run({ profile: "explorer" }, { sessionID: "ses_project", agent: "build" }),
    )
  ).output;
};

beforeEach(() => {
  resetMechanicalShellMetrics();
});

describe("mechanical shell guard", () => {
  test("refuses the first mechanical shell in a root spectre session once and records privacy-safe metrics", async () => {
    const directory = scratch.projectDir();
    await scratch.writeProject(CONFIG);
    const { beforeHandler } = await setupGuard(directory);
    const secret = "sk_live_FAKE_SECRET_9f3a";
    const command = `FOO=1 bun test test/routing/guard.test.ts --token=${secret} && git status`;

    const first = await Effect.runPromiseExit(
      beforeHandler(beforeEvent({ id: "call_first", input: { command } })),
    );
    const error = failureOf(first);
    expect(error).toBeInstanceOf(Tool.Error);
    expect(error.message.startsWith("[spectre:mechanical-shell]")).toBe(true);
    expect(error.message).toContain('tools.spectre.routing({ profile: "mechanical" })');
    expect(error.message).toContain("Scope/Invariants/Verification/Stop");
    expect(error.message).toContain("same child sessionID");
    expect(error.message).toContain("repeat this exact command");
    expect(mechanicalShellMetrics()).toEqual({
      refused: 1,
      allowedAfterRefusal: 0,
      eventsByBucket: { ...ZERO_BUCKETS, test: 1 },
    });

    const afterRefusal = await resolvedAnswer(directory);
    expect(afterRefusal.status).toBe("resolved");
    if (afterRefusal.status === "resolved") {
      expect(afterRefusal.metrics).toEqual(mechanicalShellMetrics());
      expect(JSON.stringify(afterRefusal.metrics)).not.toContain(secret);
      expect(JSON.stringify(afterRefusal.metrics)).not.toContain("guard.test.ts");
    }

    const repeat = await Effect.runPromiseExit(
      beforeHandler(beforeEvent({ id: "call_repeat", input: { command } })),
    );
    expect(Exit.isSuccess(repeat)).toBe(true);
    expect(mechanicalShellMetrics()).toEqual({
      refused: 1,
      allowedAfterRefusal: 1,
      eventsByBucket: { ...ZERO_BUCKETS, test: 2 },
    });

    const afterRepeat = await resolvedAnswer(directory);
    expect(afterRepeat.status).toBe("resolved");
    if (afterRepeat.status === "resolved") {
      expect(afterRepeat.metrics).toEqual(mechanicalShellMetrics());
      expect(JSON.stringify(afterRepeat.metrics)).not.toContain(secret);
    }
  });

  test("passes non-mechanical shell commands without metrics", async () => {
    const directory = scratch.projectDir();
    await scratch.writeProject(CONFIG);
    const { beforeHandler } = await setupGuard(directory);

    const exit = await Effect.runPromiseExit(
      beforeHandler(beforeEvent({ input: { command: "git status --short" } })),
    );
    expect(Exit.isSuccess(exit)).toBe(true);
    expect(mechanicalShellMetrics()).toEqual({
      refused: 0,
      allowedAfterRefusal: 0,
      eventsByBucket: ZERO_BUCKETS,
    });
  });

  test("exempts child sessions, non-spectre agents, and unknown sessions", async () => {
    const directory = scratch.projectDir();
    await scratch.writeProject(CONFIG);
    const { beforeHandler } = await setupGuard(directory, {
      ses_root: {},
      ses_child: { parentID: "ses_root" },
    });

    for (const event of [
      beforeEvent({ sessionID: "ses_child", id: "call_child" }),
      beforeEvent({ sessionID: "ses_missing", id: "call_missing" }),
      beforeEvent({ sessionID: "ses_root", agent: "operator", id: "call_operator" }),
      beforeEvent({ sessionID: "ses_root", agent: "build", id: "call_build" }),
    ]) {
      const exit = await Effect.runPromiseExit(beforeHandler(event));
      expect(Exit.isSuccess(exit)).toBe(true);
    }
    expect(mechanicalShellMetrics()).toEqual({
      refused: 0,
      allowedAfterRefusal: 0,
      eventsByBucket: ZERO_BUCKETS,
    });
  });

  test("suppresses refusal in setup and problems routing states", async () => {
    const directory = scratch.projectDir();
    await scratch.writeProject(JSON.stringify({ setup: "declined" }));
    const { beforeHandler } = await setupGuard(directory);

    const declined = await Effect.runPromiseExit(
      beforeHandler(beforeEvent({ id: "call_declined", input: { command: "bun run typecheck" } })),
    );
    expect(Exit.isSuccess(declined)).toBe(true);

    await scratch.writeProject("{ broken");
    const problems = await Effect.runPromiseExit(
      beforeHandler(beforeEvent({ id: "call_problems", input: { command: "cargo test" } })),
    );
    expect(Exit.isSuccess(problems)).toBe(true);
    expect(mechanicalShellMetrics()).toEqual({
      refused: 0,
      allowedAfterRefusal: 0,
      eventsByBucket: ZERO_BUCKETS,
    });
  });

  test("accepts the observed shell input shape with extra host fields and ignores malformed input", async () => {
    const directory = scratch.projectDir();
    await scratch.writeProject(CONFIG);
    const { beforeHandler } = await setupGuard(directory);

    const observed = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          id: "call_observed",
          input: {
            command: "bun run typecheck --noEmit",
            workdir: "tools",
            timeout: 30_000,
            background: false,
          },
        }),
      ),
    );
    expect(Exit.isFailure(observed)).toBe(true);
    expect(mechanicalShellMetrics()).toEqual({
      refused: 1,
      allowedAfterRefusal: 0,
      eventsByBucket: { ...ZERO_BUCKETS, typecheck: 1 },
    });

    for (const input of [{ command: 42 }, { command: "   " }, { workdir: "tools" }]) {
      const exit = await Effect.runPromiseExit(
        beforeHandler(beforeEvent({ id: "call_malformed", input })),
      );
      expect(Exit.isSuccess(exit)).toBe(true);
    }
    expect(mechanicalShellMetrics()).toEqual({
      refused: 1,
      allowedAfterRefusal: 0,
      eventsByBucket: { ...ZERO_BUCKETS, typecheck: 1 },
    });
  });

  test("refuses the same command independently in a second root session", async () => {
    const directory = scratch.projectDir();
    await scratch.writeProject(CONFIG);
    const { beforeHandler } = await setupGuard(directory, {
      ses_root: {},
      ses_second_root: {},
    });
    const command = "bun test session.test.ts";

    const first = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          sessionID: "ses_root",
          id: "call_first_session",
          input: { command },
        }),
      ),
    );
    expect(Exit.isFailure(first)).toBe(true);
    expect(mechanicalShellMetrics()).toEqual({
      refused: 1,
      allowedAfterRefusal: 0,
      eventsByBucket: { ...ZERO_BUCKETS, test: 1 },
    });

    const second = await Effect.runPromiseExit(
      beforeHandler(
        beforeEvent({
          sessionID: "ses_second_root",
          id: "call_second_session",
          input: { command },
        }),
      ),
    );
    expect(Exit.isFailure(second)).toBe(true);
    expect(mechanicalShellMetrics()).toEqual({
      refused: 2,
      allowedAfterRefusal: 0,
      eventsByBucket: { ...ZERO_BUCKETS, test: 2 },
    });
  });

  test("maps mechanical command heads through the bucket tables", () => {
    const cases = [
      ["eslint .", "lint"],
      ["bunx biome check .", "lint"],
      ["cargo build", "build"],
      ["bun run build", "build"],
      ["prettier --check .", "format"],
      ["bun run fmt", "format"],
      ["tsc --noEmit", "typecheck"],
      ["bun run check", "typecheck"],
      ["cargo check", "typecheck"],
      ["make check", "typecheck"],
      ["just check", "typecheck"],
      ["git status", "other"],
    ] as const;

    for (const [command, bucket] of cases) {
      expect(mechanicalShellBucketOf(command)).toBe(bucket);
    }
  });
});
