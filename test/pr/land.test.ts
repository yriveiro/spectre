import { describe, expect, test } from "bun:test";
import { landPullRequests, landStatus } from "../../tools/definitions/pr/land";
import { ask, type FakeSpawn, type ProcessCall } from "../stub-process";

const prView = (number: number, state = "OPEN", head = "abc123") =>
  JSON.stringify({ number, state, headRefOid: head });

const queueReply = (enabled: boolean, base = "main") =>
  JSON.stringify({
    data: { repository: { pullRequest: { baseRefName: base, isMergeQueueEnabled: enabled } } },
  });

const fakeFor =
  (
    mergeAsync: { code: number; out: string; err?: string },
    calls: Array<ProcessCall>,
    queueEnabled = false,
  ): FakeSpawn =>
  async (program, args, stdin) => {
    calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
    if (program === "gh" && args[0] === "repo" && args[1] === "view")
      return { ran: true, out: "acme/repo", err: "", code: 0 };
    if (program === "gh" && args[0] === "pr" && args[1] === "view")
      return { ran: true, out: prView(Number(args[2])), err: "", code: 0 };
    if (program === "gh" && args[0] === "api" && args[1] === "graphql")
      return { ran: true, out: queueReply(queueEnabled), err: "", code: 0 };
    if (
      program === "gh" &&
      args[0] === "api" &&
      args.includes("PUT") &&
      args.some((arg) => arg.includes("/merge-async"))
    )
      return { ran: true, out: mergeAsync.out, err: mergeAsync.err ?? "", code: mergeAsync.code };
    if (program === "gh" && args[0] === "api" && args.some((arg) => arg.includes("/merge-async/")))
      return { ran: true, out: mergeAsync.out, err: mergeAsync.err ?? "", code: mergeAsync.code };
    if (program === "gh" && args[0] === "pr" && args[1] === "merge")
      return { ran: true, out: "merged", err: "", code: 0 };
    return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
  };

const putBody = (calls: Array<ProcessCall>): Record<string, unknown> => {
  const put = calls.find((call) => call.args.includes("PUT"));
  return JSON.parse(put?.stdin ?? "{}") as Record<string, unknown>;
};

const readsQueue = (calls: Array<ProcessCall>): boolean =>
  calls.some(
    (call) =>
      call.args[0] === "repo" && call.args[1] === "view" && call.args.includes("nameWithOwner"),
  ) &&
  calls.some(
    (call) =>
      call.args[0] === "api" &&
      call.args[1] === "graphql" &&
      call.args.some((arg) => arg.includes("isMergeQueueEnabled")),
  );

describe("pr land action", () => {
  test("202 returns pending plus UUID immediately with no polling", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123" }),
      fakeFor(
        { code: 202, out: JSON.stringify({ status: "pending", details: { uuid: "u-1" } }) },
        calls,
      ),
    );
    expect(out).toEqual({ status: "pending", prs: [101], uuid: "u-1" });
    const puts = calls.filter((call) => call.args.includes("PUT"));
    expect(puts).toHaveLength(1);
    expect(puts[0]?.stdin).toBe(JSON.stringify({ sha: "abc123", merge_action: "direct_merge" }));
    expect(puts[0]?.args).toContain("PUT");
    expect(puts[0]?.args.some((arg) => arg.includes("pulls/101/merge-async"))).toBe(true);
    expect(readsQueue(calls)).toBe(true);
  });

  test("409 adopts the existing UUID and never submits a second request", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123" }),
      fakeFor(
        { code: 409, out: JSON.stringify({ status: "pending", details: { uuid: "existing" } }) },
        calls,
      ),
    );
    expect(out).toEqual({ status: "pending", prs: [101], uuid: "existing" });
    expect(calls.filter((call) => call.args.includes("PUT"))).toHaveLength(1);
  });

  test("200 merged and enqueued map to distinct results", async () => {
    const calls: Array<ProcessCall> = [];
    const merged = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123" }),
      fakeFor(
        { code: 200, out: JSON.stringify({ status: "merged", details: { sha: "dead" } }) },
        calls,
      ),
    );
    expect(merged).toEqual({ status: "landed", prs: [101], mergeCommit: "dead" });
    const queued = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123", into: "queue" }),
      fakeFor({ code: 200, out: JSON.stringify({ status: "enqueued" }) }, calls, true),
    );
    expect(queued).toEqual({ status: "queued", prs: [101], queue: [] });
  });

  test("default into resolves to queue when the base requires a merge queue", async () => {
    for (const input of [
      { action: "land" as const, top: 101, sha: "abc123", method: "squash" as const },
      {
        action: "land" as const,
        top: 101,
        sha: "abc123",
        method: "squash" as const,
        into: "default" as const,
      },
    ]) {
      const calls: Array<ProcessCall> = [];
      const out = await ask(
        landPullRequests("/repo", input),
        fakeFor({ code: 200, out: JSON.stringify({ status: "enqueued" }) }, calls, true),
      );
      expect(out).toEqual({ status: "queued", prs: [101], queue: [] });
      expect(readsQueue(calls)).toBe(true);
      expect(putBody(calls)).toEqual({ sha: "abc123", merge_action: "merge_queue" });
    }
  });

  test("default into resolves to direct when the base has no merge queue", async () => {
    for (const input of [
      { action: "land" as const, top: 101, sha: "abc123", method: "squash" as const },
      {
        action: "land" as const,
        top: 101,
        sha: "abc123",
        method: "squash" as const,
        into: "default" as const,
      },
    ]) {
      const calls: Array<ProcessCall> = [];
      const out = await ask(
        landPullRequests("/repo", input),
        fakeFor(
          { code: 200, out: JSON.stringify({ status: "merged", details: { sha: "dead" } }) },
          calls,
          false,
        ),
      );
      expect(out).toEqual({ status: "landed", prs: [101], mergeCommit: "dead" });
      expect(readsQueue(calls)).toBe(true);
      expect(putBody(calls)).toEqual({
        sha: "abc123",
        merge_action: "direct_merge",
        merge_method: "squash",
      });
    }
  });

  test("queue preflight refuses a missing queue and a queue-required direct merge", async () => {
    const queueCalls: Array<ProcessCall> = [];
    const noQueue = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123", into: "queue" }),
      fakeFor({ code: 202, out: "{}" }, queueCalls, false),
    );
    expect(noQueue.status).toBe("land-failed");
    if (noQueue.status === "land-failed")
      expect(noQueue.problems).toContain("merge queue is not enabled");
    expect(queueCalls.some((call) => call.args.includes("PUT"))).toBe(false);

    const directCalls: Array<ProcessCall> = [];
    const requiresQueue = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123", into: "direct" }),
      fakeFor({ code: 202, out: "{}" }, directCalls, true),
    );
    expect(requiresQueue.status).toBe("land-failed");
    if (requiresQueue.status === "land-failed")
      expect(requiresQueue.problems).toContain("requires a merge queue");
    expect(directCalls.some((call) => call.args.includes("PUT"))).toBe(false);
  });

  test("an unreadable queue preflight refuses instead of guessing", async () => {
    const calls: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (program === "gh" && args[0] === "repo" && args[1] === "view")
        return { ran: true, out: "acme/repo", err: "", code: 0 };
      if (program === "gh" && args[0] === "pr" && args[1] === "view")
        return { ran: true, out: prView(101), err: "", code: 0 };
      if (program === "gh" && args[0] === "api" && args[1] === "graphql")
        return {
          ran: true,
          out: JSON.stringify({ data: { repository: { pullRequest: { baseRefName: "main" } } } }),
          err: "",
          code: 0,
        };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "abc123" }),
      fake,
    );
    expect(out.status).toBe("land-failed");
    if (out.status === "land-failed") expect(out.problems).toContain("malformed");
    expect(calls.some((call) => call.args.includes("PUT"))).toBe(false);
  });

  test("a stale SHA refuses before the PUT", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landPullRequests("/repo", { action: "land", top: 101, sha: "wrong" }),
      fakeFor({ code: 202, out: "{}" }, calls),
    );
    expect(out.status).toBe("land-failed");
    if (out.status === "land-failed") expect(out.problems).toContain("stale-head");
    expect(calls.some((call) => call.args.includes("PUT"))).toBe(false);
  });

  test("a 404 on an explicit direct merge falls back to gh pr merge", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landPullRequests("/repo", {
        action: "land",
        top: 101,
        sha: "abc123",
        method: "squash",
        into: "direct",
      }),
      fakeFor({ code: 404, out: "", err: "not found" }, calls, false),
    );
    expect(out.status).toBe("landed");
    expect(calls.some((call) => call.args[0] === "pr" && call.args[1] === "merge")).toBe(true);
  });

  test("a 404 with default or omitted into never falls back to gh pr merge", async () => {
    for (const input of [
      { action: "land" as const, top: 101, sha: "abc123", method: "squash" as const },
      {
        action: "land" as const,
        top: 101,
        sha: "abc123",
        method: "squash" as const,
        into: "default" as const,
      },
    ]) {
      const calls: Array<ProcessCall> = [];
      const out = await ask(
        landPullRequests("/repo", input),
        fakeFor({ code: 404, out: "", err: "not found" }, calls, false),
      );
      expect(out.status).toBe("land-failed");
      expect(calls.some((call) => call.args[0] === "pr" && call.args[1] === "merge")).toBe(false);
    }
  });

  test("when ready arms stack auto-merge through GraphQL includeStack, not merge-async", async () => {
    const calls: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view")
        return { ran: true, out: prView(101), err: "", code: 0 };
      if (program === "gh" && args[0] === "api" && args.some((arg) => arg.endsWith("/pulls/101")))
        return {
          ran: true,
          out: JSON.stringify({ node_id: "PR_101", stack: { number: 7, position: 2 } }),
          err: "",
          code: 0,
        };
      if (program === "gh" && args[0] === "api" && args[1] === "graphql")
        return {
          ran: true,
          out: JSON.stringify({
            data: {
              enablePullRequestAutoMerge: {
                pullRequest: {
                  number: 101,
                  autoMergeRequest: null,
                  stackAutoMerge: { enabledAt: "2026-12-19T00:00:00Z", mergeMethod: "SQUASH" },
                },
              },
            },
          }),
          err: "",
          code: 0,
        };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(
      landPullRequests("/repo", {
        action: "land",
        top: 101,
        sha: "abc123",
        method: "squash",
        when: "ready",
      }),
      fake,
    );
    expect(out).toEqual({
      status: "armed",
      prs: [101],
      method: "SQUASH",
      stackScoped: true,
    });
    expect(calls.some((call) => call.args.includes("PUT"))).toBe(false);
    const graphql = calls.find((call) => call.args[0] === "api" && call.args[1] === "graphql");
    expect(graphql?.args).toContain("includeStack=true");
    expect(graphql?.args).toContain("method=SQUASH");
  });

  test("land rejects ambiguous scope inputs", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landPullRequests("/repo", {
        action: "land",
        stackNumber: 7,
        prs: [101],
        sha: "abc123",
      }),
      fakeFor({ code: 202, out: "{}" }, calls),
    );
    expect(out.status).toBe("land-failed");
    expect(calls).toHaveLength(0);
  });
});

describe("pr land-status action", () => {
  test("reads one result and maps merged, enqueued, pending, failed", async () => {
    const calls: Array<ProcessCall> = [];
    const merged = await ask(
      landStatus("/repo", {
        action: "land-status",
        pr: 101,
        uuid: "11111111-2222-3333-4444-555555555555",
      }),
      fakeFor(
        { code: 200, out: JSON.stringify({ status: "merged", details: { sha: "dead" } }) },
        calls,
      ),
    );
    expect(merged).toEqual({ status: "landed", prs: [101], mergeCommit: "dead" });
    const failed = await ask(
      landStatus("/repo", {
        action: "land-status",
        pr: 101,
        uuid: "11111111-2222-3333-4444-555555555555",
      }),
      fakeFor(
        { code: 200, out: JSON.stringify({ status: "failed", details: { message: "rule" } }) },
        calls,
      ),
    );
    expect(failed.status).toBe("land-failed");
  });

  test("a 404 reports land-expired and never resubmits", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landStatus("/repo", {
        action: "land-status",
        pr: 101,
        uuid: "11111111-2222-3333-4444-555555555555",
      }),
      fakeFor({ code: 404, out: "", err: "not found" }, calls),
    );
    expect(out.status).toBe("land-expired");
    expect(calls.some((call) => call.args.includes("PUT"))).toBe(false);
  });
});
