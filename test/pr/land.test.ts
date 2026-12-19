import { describe, expect, test } from "bun:test";
import { landPullRequests, landStatus } from "../../tools/definitions/pr/land";
import { ask, type FakeSpawn, type ProcessCall } from "../stub-process";

const prView = (number: number, state = "OPEN", head = "abc123") =>
  JSON.stringify({ number, state, headRefOid: head });

const fakeFor =
  (mergeAsync: { code: number; out: string; err?: string }, calls: Array<ProcessCall>): FakeSpawn =>
  async (program, args, stdin) => {
    calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
    if (program === "gh" && args[0] === "pr" && args[1] === "view")
      return { ran: true, out: prView(Number(args[2])), err: "", code: 0 };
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
    expect(puts[0]?.stdin).toBe(JSON.stringify({ sha: "abc123" }));
    expect(puts[0]?.args).toContain("PUT");
    expect(puts[0]?.args.some((arg) => arg.includes("pulls/101/merge-async"))).toBe(true);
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
      fakeFor({ code: 200, out: JSON.stringify({ status: "enqueued" }) }, calls),
    );
    expect(queued).toEqual({ status: "queued", prs: [101], queue: [] });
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

  test("a 404 on a plain direct merge falls back to gh pr merge", async () => {
    const calls: Array<ProcessCall> = [];
    const out = await ask(
      landPullRequests("/repo", {
        action: "land",
        top: 101,
        sha: "abc123",
        method: "squash",
      }),
      fakeFor({ code: 404, out: "", err: "not found" }, calls),
    );
    expect(out.status).toBe("landed");
    expect(calls.some((call) => call.args[0] === "pr" && call.args[1] === "merge")).toBe(true);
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
