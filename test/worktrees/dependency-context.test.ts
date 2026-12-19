import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { dependencyOf } from "../../tools/definitions/worktrees/read";
import { stubLayer } from "../stub-process";

describe("worktree dependency context (PR number)", () => {
  test("GraphQL stack + queue facts attach to unmerged dependency", async () => {
    const calls: Array<{ command: string; args: ReadonlyArray<string> }> = [];
    const fake = async (_program: string, args: ReadonlyArray<string>) => {
      if (args[0] === "pr" && args[1] === "view") {
        return {
          ran: true as const,
          out: JSON.stringify({
            state: "OPEN",
            headRefName: "feat",
            url: "https://github.com/o/r/pull/42",
          }),
          err: "",
          code: 0,
        };
      }
      if (args[0] === "api" && args[1] === "graphql") {
        return {
          ran: true as const,
          out: JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  stack: { number: 7, size: 3, baseRefName: "main" },
                  stackEntry: { position: 2 },
                  isInMergeQueue: true,
                },
              },
            },
          }),
          err: "",
          code: 0,
        };
      }
      return { ran: true as const, out: "", err: "unexpected", code: 1 };
    };
    const result = await Effect.runPromise(
      dependencyOf("/repo", 42).pipe(Effect.provide(stubLayer(fake as never, calls as never))),
    );
    expect(result.kind).toBe("unmerged");
    if (result.kind === "unmerged") {
      expect(result.stack).toEqual({ number: 7, position: 2, size: 3, base: "main" });
      expect(result.queued).toBe(true);
    }
    const graphqlCalls = calls.filter((c) => c.args[0] === "api" && c.args[1] === "graphql");
    expect(graphqlCalls.length).toBeLessThanOrEqual(1);
  });

  test("malformed GraphQL leaves stack/queued undefined", async () => {
    const fake = async (_program: string, args: ReadonlyArray<string>) => {
      if (args[0] === "pr" && args[1] === "view") {
        return {
          ran: true as const,
          out: JSON.stringify({
            state: "OPEN",
            headRefName: "feat",
            url: "https://github.com/o/r/pull/42",
          }),
          err: "",
          code: 0,
        };
      }
      if (args[0] === "api" && args[1] === "graphql") {
        return { ran: true as const, out: "not json", err: "", code: 0 };
      }
      return { ran: true as const, out: "", err: "unexpected", code: 1 };
    };
    const result = await Effect.runPromise(
      dependencyOf("/repo", 42).pipe(Effect.provide(stubLayer(fake as never))),
    );
    expect(result.kind).toBe("unmerged");
    if (result.kind === "unmerged") {
      expect(result.stack).toBeUndefined();
      expect(result.queued).toBeUndefined();
    }
  });
});
