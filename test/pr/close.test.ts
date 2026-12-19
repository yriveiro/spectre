import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { pr, prLayer } from "#tools/definitions/pr";
import { closePullRequest, commitAcknowledgement } from "../../tools/definitions/pr/close";
import { allowPermission } from "../permission";
import { ask, type FakeSpawn, stubLayer } from "../stub-process";

type Call = { readonly program: string; readonly args: ReadonlyArray<string> };

const first = "05806f2" + "0".repeat(33);
const second = "a5222e3" + "1".repeat(33);

const basePr = {
  number: 227,
  state: "OPEN",
  title: "refactor(query): typed supervisor",
  url: "https://github.example/pull/227",
  headRefName: "low-level-review",
  baseRefName: "main",
  isDraft: false,
  mergeable: "MERGEABLE",
  commits: [{ oid: first }, { oid: second }],
};

const ghFake = (pr: Record<string, unknown>, calls: Array<Call>): FakeSpawn => {
  return async (program, args) => {
    calls.push({ program, args });
    if (program === "gh" && args[0] === "pr" && args[1] === "view") {
      return { ran: true, out: JSON.stringify(pr), err: "", code: 0 };
    }
    if (program === "gh" && args[0] === "pr" && args[1] === "close") {
      return { ran: true, out: "✓ Closed pull request", err: "", code: 0 };
    }
    return { ran: false, err: `unexpected call ${program} ${args.join(" ")}` };
  };
};

const closeCalls = (calls: Array<Call>) =>
  calls.filter((c) => c.program === "gh" && c.args[0] === "pr" && c.args[1] === "close");

const reason =
  "Superseded by the BDD-first branch. The 05806f2 lineage is kept on low-level-review.";

describe("what an acknowledgement covers", () => {
  test("short prefixes cover full oids", () => {
    expect(commitAcknowledgement([first, second], ["05806f2", second])).toEqual({
      missing: [],
      stray: [],
    });
  });

  test("a prefix shorter than seven characters covers nothing", () => {
    expect(commitAcknowledgement([first], ["058"])).toEqual({ missing: [first], stray: ["058"] });
  });

  test("an entry that matches no commit is stray", () => {
    expect(commitAcknowledgement([first], [first, "deadbee" + "2".repeat(33)])).toEqual({
      missing: [],
      stray: ["deadbee" + "2".repeat(33)],
    });
  });

  test("no entries leaves every commit missing", () => {
    expect(commitAcknowledgement([first, second], undefined)).toEqual({
      missing: [first, second],
      stray: [],
    });
  });
});

describe("closing a pull request as superseded", () => {
  test("a covered acknowledgement closes with the reason as the comment", async () => {
    const calls: Array<Call> = [];
    const out = await ask(
      closePullRequest("/repo", {
        action: "close",
        number: 227,
        supersedeReason: reason,
        acknowledgedCommits: ["05806f2", second],
      }),
      ghFake(basePr, calls),
    );
    expect(out).toEqual({
      status: "closed",
      number: 227,
      url: "https://github.example/pull/227",
      headRefName: "low-level-review",
      title: "refactor(query): typed supervisor",
    });
    expect(closeCalls(calls)).toHaveLength(1);
    expect(closeCalls(calls)[0]?.args).toContain("--comment");
    expect(closeCalls(calls)[0]?.args).toContain(reason);
  });

  test("a missing acknowledgement fails naming the commit and closes nothing", async () => {
    const calls: Array<Call> = [];
    const out = await ask(
      closePullRequest("/repo", {
        action: "close",
        number: 227,
        supersedeReason: reason,
        acknowledgedCommits: ["05806f2"],
      }),
      ghFake(basePr, calls),
    );
    expect(out.status).toBe("failed");
    if (out.status === "failed") {
      expect(out.problems).toContain(second);
      expect(out.problems).toContain("Nothing was closed");
    }
    expect(closeCalls(calls)).toHaveLength(0);
  });

  test("a blank reason fails before any gh call", async () => {
    const calls: Array<Call> = [];
    const out = await ask(
      closePullRequest("/repo", {
        action: "close",
        number: 227,
        supersedeReason: "  ",
        acknowledgedCommits: [first, second],
      }),
      ghFake(basePr, calls),
    );
    expect(out.status).toBe("failed");
    expect(calls).toHaveLength(0);
  });

  test("an already merged pull request is not closed again", async () => {
    const calls: Array<Call> = [];
    const out = await ask(
      closePullRequest("/repo", {
        action: "close",
        number: 227,
        supersedeReason: reason,
        acknowledgedCommits: [first, second],
      }),
      ghFake({ ...basePr, state: "MERGED" }, calls),
    );
    expect(out.status).toBe("failed");
    if (out.status === "failed") expect(out.problems).toContain("already merged");
    expect(closeCalls(calls)).toHaveLength(0);
  });

  test("closing a stacked pull request warns without refusing", async () => {
    const calls: Array<Call> = [];
    const fake: FakeSpawn = async (program, args, _stdin) => {
      calls.push({ program, args });
      if (program === "gh" && args[0] === "pr" && args[1] === "view")
        return { ran: true, out: JSON.stringify(basePr), err: "", code: 0 };
      if (program === "gh" && args[0] === "pr" && args[1] === "close")
        return { ran: true, out: "closed", err: "", code: 0 };
      if (program === "gh" && args[0] === "api" && args.some((arg) => arg.includes("/pulls/227")))
        return {
          ran: true,
          out: JSON.stringify({ stack: { number: 7, position: 2 } }),
          err: "",
          code: 0,
        };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(
      closePullRequest("/repo", {
        action: "close",
        number: 227,
        supersedeReason: reason,
        acknowledgedCommits: [first, second],
      }),
      fake,
    );
    expect(out.status).toBe("closed");
    if (out.status === "closed") {
      expect(out.problems).toContain("stack #7");
      expect(out.problems).toContain("position 2");
    }
    expect(calls.filter((call) => call.program === "gh" && call.args[0] === "api")).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  test("an unavailable stack read does not retry or fail the close", async () => {
    const calls: Array<Call> = [];
    const fake: FakeSpawn = async (program, args) => {
      calls.push({ program, args });
      if (program === "gh" && args[0] === "pr" && args[1] === "view")
        return { ran: true, out: JSON.stringify(basePr), err: "", code: 0 };
      if (program === "gh" && args[0] === "pr" && args[1] === "close")
        return { ran: true, out: "closed", err: "", code: 0 };
      if (program === "gh" && args[0] === "api")
        return { ran: true, out: "", err: "HTTP 404", code: 1 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(
      closePullRequest("/repo", {
        action: "close",
        number: 227,
        supersedeReason: reason,
        acknowledgedCommits: [first, second],
      }),
      fake,
    );
    expect(out.status).toBe("closed");
    if (out.status === "closed") expect(out.problems).toBeUndefined();
    expect(calls.filter((call) => call.program === "gh" && call.args[0] === "api")).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  test("the tool boundary closes through the durable path", async () => {
    const calls: Array<Call> = [];
    const fakeCtx = {
      permission: allowPermission(),
      location: { directory: "/repo" },
    } as never;
    const done = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const built = yield* Layer.build(
            prLayer(fakeCtx).pipe(Layer.provideMerge(stubLayer(ghFake(basePr, calls)))),
          );
          const tool = pr(fakeCtx, built);
          return yield* tool.execute(
            {
              action: "close",
              number: 227,
              supersedeReason: reason,
              acknowledgedCommits: ["05806f2", "a5222e3"],
            },
            {
              sessionID: "ses_test",
              agent: "spectre",
              messageID: "msg_test",
              id: "call_test",
              progress: () => Effect.void,
            } as never,
          );
        }),
      ),
    );
    expect(done.output?.status).toBe("closed");
    expect(closeCalls(calls)).toHaveLength(1);
  });
});
