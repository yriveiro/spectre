import { describe, expect, test } from "bun:test";
import { stackPullRequests } from "../../tools/definitions/pr/stack";
import { ask, type FakeSpawn, type ProcessCall } from "../stub-process";

const pr = (number: number, base: string, head: string) =>
  JSON.stringify({ number, state: "OPEN", isDraft: false, baseRefName: base, headRefName: head });

const stackBody = (number: number, prs: ReadonlyArray<number>) =>
  JSON.stringify({
    number,
    base: { ref: "main" },
    url: `https://github.example/stack/${number}`,
    pull_requests: prs.map((one) => ({ number: one })),
  });

describe("pr stack action", () => {
  test("creates a stack through REST with stdin JSON and read-back order", async () => {
    const calls: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view") {
        const n = Number(args[2]);
        return {
          ran: true,
          out: n === 101 ? pr(101, "main", "feat-a") : pr(102, "feat-a", "feat-b"),
          err: "",
          code: 0,
        };
      }
      if (
        program === "gh" &&
        args[0] === "api" &&
        args.includes("repos/{owner}/{repo}/stacks?pull_request=101")
      )
        return { ran: true, out: "[]", err: "", code: 0 };
      if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks"))
        return { ran: true, out: stackBody(7, [101, 102]), err: "", code: 0 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out).toEqual({
      status: "stacked",
      stack: 7,
      base: "main",
      prs: [101, 102],
      changed: true,
      url: "https://github.example/stack/7",
    });
    const post = calls.find((call) => call.args.includes("-X") && call.args.includes("POST"));
    expect(post?.stdin).toBe(JSON.stringify({ pull_requests: [101, 102] }));
    expect(post?.args).toContain("X-GitHub-Api-Version: 2026-03-10");
  });

  test("a second call is unchanged with no POST", async () => {
    const calls: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view") {
        const n = Number(args[2]);
        return {
          ran: true,
          out: n === 101 ? pr(101, "main", "feat-a") : pr(102, "feat-a", "feat-b"),
          err: "",
          code: 0,
        };
      }
      if (
        program === "gh" &&
        args[0] === "api" &&
        args.some((arg) => arg.includes("stacks?pull_request"))
      )
        return { ran: true, out: JSON.stringify([{ number: 7 }]), err: "", code: 0 };
      if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks/7"))
        return { ran: true, out: stackBody(7, [101, 102]), err: "", code: 0 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out).toMatchObject({ status: "stacked", changed: false });
    expect(calls.some((call) => call.args.includes("POST"))).toBe(false);
  });

  test("wrong base chain refuses before any API call", async () => {
    const calls: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view") {
        const n = Number(args[2]);
        return {
          ran: true,
          out: n === 101 ? pr(101, "main", "feat-a") : pr(102, "other", "feat-b"),
          err: "",
          code: 0,
        };
      }
      return { ran: true, out: "[]", err: "", code: 0 };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out.status).toBe("stack-failed");
    if (out.status === "stack-failed") expect(out.problems).toContain("targets other");
    expect(calls.some((call) => call.args[0] === "api")).toBe(false);
  });

  test("an extension stack appends only the delta", async () => {
    const calls: Array<ProcessCall> = [];
    let readNumber = 0;
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view") {
        const n = Number(args[2]);
        return {
          ran: true,
          out: n === 101 ? pr(101, "main", "feat-a") : pr(102, "feat-a", "feat-b"),
          err: "",
          code: 0,
        };
      }
      if (
        program === "gh" &&
        args[0] === "api" &&
        args.some((arg) => arg.includes("stacks?pull_request"))
      )
        return { ran: true, out: JSON.stringify([{ number: 7 }]), err: "", code: 0 };
      if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks/7")) {
        readNumber += 1;
        return {
          ran: true,
          out: stackBody(7, readNumber === 1 ? [101] : [101, 102]),
          err: "",
          code: 0,
        };
      }
      if (
        program === "gh" &&
        args[0] === "api" &&
        args.some((arg) => arg.includes("/stacks/7/add"))
      )
        return { ran: true, out: stackBody(7, [101, 102]), err: "", code: 0 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out).toMatchObject({ status: "stacked", changed: true });
    const add = calls.find((call) => call.args.some((arg) => arg.includes("/stacks/7/add")));
    expect(add?.stdin).toBe(JSON.stringify({ pull_requests: [102] }));
  });
});
