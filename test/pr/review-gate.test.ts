import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { pr, prLayer } from "#tools/definitions/pr";
import { allowPermission } from "../permission";
import { fields } from "../pr-fields";
import { type ProcessCall, stubLayer } from "../stub-process";

const input = (reviewers?: ReadonlyArray<string>) =>
  fields(reviewers === undefined ? {} : { reviewers }) as never;

type ReviewerState =
  | "unreadable"
  | {
      readonly parentID?: string;
      readonly outcome?: "succeeded" | "failed" | "interrupted";
      readonly time: {
        readonly busy?: unknown;
        readonly idle?: unknown;
      };
    };

const host = (
  states: Readonly<Record<string, ReviewerState>> = {},
  listMode: "success" | "failure" | "missing" = "success",
) => {
  const sessionReads: Array<string> = [];
  const listCalls: Array<unknown> = [];
  const ctx = {
    permission: allowPermission(),
    location: { directory: "/repo" },
    session: {
      get: ({ sessionID }: { readonly sessionID: string }) => {
        sessionReads.push(sessionID);
        if (sessionID === "ses_caller") {
          return Effect.succeed({ location: { directory: "/repo" } });
        }
        const state = states[sessionID];
        if (state === undefined || state === "unreadable") {
          return Effect.fail(new Error(`session ${sessionID} is unreadable`));
        }
        return Effect.succeed({ id: sessionID, ...state });
      },
      ...(listMode === "missing"
        ? {}
        : {
            list: (input: unknown) => {
              listCalls.push(input);
              if (listMode === "failure") return Effect.fail(new Error("session list unreadable"));
              return Effect.succeed({
                data: Object.entries(states)
                  .filter(([, state]) => state !== "unreadable")
                  .map(([id, state]) =>
                    state === "unreadable" ? { id } : { id, parentID: "ses_caller", ...state },
                  ),
                cursor: {},
              });
            },
          }),
    },
  } as never;
  return { ctx, sessionReads, listCalls };
};

const execute = async (
  ctx: never,
  reviewers: ReadonlyArray<string> | undefined,
  seen: Array<ProcessCall>,
) => {
  const stub = stubLayer(async (program, args) => {
    if (program === "git" && args[0] === "rev-parse") {
      return { ran: true, out: "pr-review-gate", err: "", code: 0 };
    }
    if (program === "gh" && args[0] === "pr" && args[1] === "create") {
      return {
        ran: true,
        out: "https://github.example/pull/1",
        err: "",
        code: 0,
      };
    }
    if (program === "gh" && args[0] === "pr" && args[1] === "view") {
      return {
        ran: true,
        out: JSON.stringify({
          number: 1,
          url: "https://github.example/pull/1",
          title: "title",
          body: "body",
          isDraft: false,
        }),
        err: "",
        code: 0,
      };
    }
    return { ran: true, out: "", err: "", code: 0 };
  }, seen);
  const built = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        return yield* Layer.build(prLayer(ctx).pipe(Layer.provideMerge(stub)));
      }),
    ),
  );
  const tool = pr(ctx, built);
  return await Effect.runPromise(
    tool.execute(input(reviewers), {
      sessionID: "ses_caller",
      agent: "spectre",
      messageID: "msg_gate",
      id: "call_gate",
      progress: () => Effect.void,
    } as never),
  );
};

const expectBlocked = (output: Awaited<ReturnType<typeof execute>>["output"], id: string) => {
  expect(output).toMatchObject({
    status: "failed",
    pushed: false,
    draft: false,
    committed: false,
    directory: "/repo",
  });
  if (output?.status === "failed") expect(output.problems).toContain(id);
};

describe("the PR review gate", () => {
  test("a running reviewer blocks opening before git or gh work", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, listCalls } = host({
      ses_reviewer_running: {
        parentID: "ses_caller",
        outcome: undefined,
        time: { busy: { epochMillis: 10 }, idle: undefined },
      },
    });

    const res = await execute(ctx, ["ses_reviewer_running"], seen);

    expectBlocked(res.output, "ses_reviewer_running");
    if (res.output?.status === "failed") expect(res.output.problems).toContain("not finished");
    expect(listCalls).toEqual([
      { parentID: "ses_caller", archived: false, order: "desc", limit: 100 },
    ]);
    expect(seen).toHaveLength(0);
  });

  test("a successful reviewer allows opening", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, sessionReads } = host({
      ses_reviewer_done: {
        parentID: "ses_caller",
        outcome: "succeeded",
        time: { busy: { epochMillis: 10 }, idle: { epochMillis: 20 } },
      },
    });

    const res = await execute(ctx, ["ses_reviewer_done"], seen);

    expect(res.output?.status).toBe("created");
    expect(sessionReads).toContain("ses_reviewer_done");
    expect(seen.some((call) => call.command === "gh" && call.args[1] === "create")).toBe(true);
  });

  test("explicit reviewers do not bypass a current direct subagent", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, listCalls } = host({
      ses_reviewer_done: {
        parentID: "ses_caller",
        outcome: "succeeded",
        time: { busy: { epochMillis: 10 }, idle: { epochMillis: 20 } },
      },
      ses_reviewer_running: {
        parentID: "ses_caller",
        outcome: undefined,
        time: { busy: { epochMillis: 10 }, idle: undefined },
      },
    });

    const res = await execute(ctx, ["ses_reviewer_done"], seen);

    expectBlocked(res.output, "ses_reviewer_running");
    if (res.output?.status === "failed") expect(res.output.problems).toContain("not finished");
    expect(listCalls).toEqual([
      { parentID: "ses_caller", archived: false, order: "desc", limit: 100 },
    ]);
    expect(seen).toHaveLength(0);
  });

  test("a failed reviewer blocks opening before git or gh work", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx } = host({
      ses_reviewer_failed: {
        parentID: "ses_caller",
        outcome: "failed",
        time: { busy: { epochMillis: 10 }, idle: { epochMillis: 20 } },
      },
    });

    const res = await execute(ctx, ["ses_reviewer_failed"], seen);

    expectBlocked(res.output, "ses_reviewer_failed");
    if (res.output?.status === "failed") expect(res.output.problems).toContain("failed");
    expect(seen).toHaveLength(0);
  });

  test("a successful session owned by another parent is not a reviewer", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx } = host({
      ses_reviewer_other: {
        parentID: "ses_other",
        outcome: "succeeded",
        time: { busy: { epochMillis: 10 }, idle: { epochMillis: 20 } },
      },
    });

    const res = await execute(ctx, ["ses_reviewer_other"], seen);

    expectBlocked(res.output, "ses_reviewer_other");
    if (res.output?.status === "failed") expect(res.output.problems).toContain("another session");
    expect(seen).toHaveLength(0);
  });

  test("an unreadable reviewer blocks opening before git or gh work", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx } = host({ ses_reviewer_missing: "unreadable" });

    const res = await execute(ctx, ["ses_reviewer_missing"], seen);

    expectBlocked(res.output, "ses_reviewer_missing");
    if (res.output?.status === "failed") expect(res.output.problems).toContain("missing");
    expect(seen).toHaveLength(0);
  });

  test("omitting reviewers preserves no-review opening when no child session runs", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, sessionReads, listCalls } = host();

    const res = await execute(ctx, undefined, seen);

    expect(res.output?.status).toBe("created");
    expect(sessionReads).toEqual(["ses_caller"]);
    expect(listCalls).toEqual([
      { parentID: "ses_caller", archived: false, order: "desc", limit: 100 },
    ]);
    expect(seen.some((call) => call.command === "gh" && call.args[1] === "create")).toBe(true);
  });

  test("omitting reviewers blocks while a direct subagent is running", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, sessionReads, listCalls } = host({
      ses_reviewer_current: {
        parentID: "ses_caller",
        outcome: undefined,
        time: { busy: { epochMillis: 10 }, idle: undefined },
      },
    });

    const res = await execute(ctx, undefined, seen);

    expectBlocked(res.output, "ses_reviewer_current");
    if (res.output?.status === "failed") expect(res.output.problems).toContain("not finished");
    expect(listCalls).toEqual([
      { parentID: "ses_caller", archived: false, order: "desc", limit: 100 },
    ]);
    expect(sessionReads).toContain("ses_reviewer_current");
    expect(seen).toHaveLength(0);
  });

  test("omitting reviewers fails closed when listing children fails", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, sessionReads, listCalls } = host({}, "failure");

    const res = await execute(ctx, undefined, seen);

    expectBlocked(res.output, "ses_caller");
    if (res.output?.status === "failed")
      expect(res.output.problems).toContain("could not be listed");
    expect(listCalls).toEqual([
      { parentID: "ses_caller", archived: false, order: "desc", limit: 100 },
    ]);
    expect(sessionReads).toEqual(["ses_caller"]);
    expect(seen).toHaveLength(0);
  });

  test("omitting reviewers fails closed when the host lacks session listing", async () => {
    const seen: Array<ProcessCall> = [];
    const { ctx, sessionReads, listCalls } = host({}, "missing");

    const res = await execute(ctx, undefined, seen);

    expectBlocked(res.output, "ses_caller");
    if (res.output?.status === "failed")
      expect(res.output.problems).toContain("could not be listed");
    expect(listCalls).toEqual([]);
    expect(sessionReads).toEqual(["ses_caller"]);
    expect(seen).toHaveLength(0);
  });

  test("empty and malformed reviewer lists fail lint before review reads", async () => {
    for (const [reviewers, rule] of [
      [[], "reviewers-empty"],
      [["reviewer_missing_prefix"], "reviewers-format"],
    ] as const) {
      const seen: Array<ProcessCall> = [];
      const { ctx, sessionReads } = host();
      const res = await execute(ctx, [...reviewers], seen);

      expect(res.output?.status).toBe("lint-failed");
      if (res.output?.status === "lint-failed") expect(res.output.problems).toContain(rule);
      expect(sessionReads).toEqual(["ses_caller"]);
      expect(seen).toHaveLength(0);
    }
  });
});
