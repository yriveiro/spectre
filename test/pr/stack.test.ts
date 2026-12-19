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

  test("a divergent stack reorder or remove refuses without POST", async () => {
    for (const current of [
      [101, 102, 103],
      [102, 101],
    ]) {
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
          return { ran: true, out: stackBody(7, current), err: "", code: 0 };
        return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
      };
      const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
      expect(out.status).toBe("stack-failed");
      if (out.status === "stack-failed") {
        expect(out.problems).toContain("would reorder or remove stack #7");
        expect(out.problems).toContain(`current order is ${current.join(", ")}`);
      }
      expect(calls.some((call) => call.args.includes("POST"))).toBe(false);
    }
  });

  test("a failed or malformed create response converges by reading back the stack", async () => {
    for (const created of [
      { code: 1, out: "", err: "gateway timeout" },
      { code: 0, out: "not json", err: "" },
    ]) {
      const calls: Array<ProcessCall> = [];
      let memberships = 0;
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
          args.some((arg) => arg.includes("stacks?pull_request=101"))
        ) {
          memberships += 1;
          return {
            ran: true,
            out: memberships === 1 ? "[]" : JSON.stringify([{ number: 7 }]),
            err: "",
            code: 0,
          };
        }
        if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks"))
          return { ran: true, out: created.out, err: created.err, code: created.code };
        if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks/7"))
          return { ran: true, out: stackBody(7, [101, 102]), err: "", code: 0 };
        return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
      };
      const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
      expect(out).toMatchObject({
        status: "stacked",
        stack: 7,
        prs: [101, 102],
        changed: true,
      });
      const posts = calls.filter((call) => call.args.includes("POST"));
      expect(posts).toHaveLength(1);
    }
  });

  test("a create response whose read-back lacks the requested order is stack-failed", async () => {
    const calls: Array<ProcessCall> = [];
    let memberships = 0;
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
        args.some((arg) => arg.includes("stacks?pull_request=101"))
      ) {
        memberships += 1;
        return {
          ran: true,
          out: memberships === 1 ? "[]" : JSON.stringify([{ number: 7 }]),
          err: "",
          code: 0,
        };
      }
      if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks"))
        return { ran: true, out: "", err: "server error", code: 1 };
      if (program === "gh" && args[0] === "api" && args.includes("repos/{owner}/{repo}/stacks/7"))
        return { ran: true, out: stackBody(7, [101]), err: "", code: 0 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out.status).toBe("stack-failed");
    if (out.status === "stack-failed") {
      expect(out.problems).toContain("stack create failed");
      expect(out.problems).toContain("read-back shows");
      expect(out.problems).toContain("101");
    }
    expect(calls.filter((call) => call.args.includes("POST"))).toHaveLength(1);
  });

  test("a lost add response converges by reading back the current stack", async () => {
    const calls: Array<ProcessCall> = [];
    let stackReads = 0;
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
        stackReads += 1;
        return {
          ran: true,
          out: stackBody(7, stackReads === 1 ? [101] : [101, 102]),
          err: "",
          code: 0,
        };
      }
      if (
        program === "gh" &&
        args[0] === "api" &&
        args.some((arg) => arg.includes("/stacks/7/add"))
      )
        return { ran: true, out: "", err: "gateway timeout", code: 1 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out).toMatchObject({ status: "stacked", stack: 7, prs: [101, 102], changed: true });
    expect(
      calls.filter((call) => call.args.some((arg) => arg.includes("/stacks/7/add"))),
    ).toHaveLength(1);
  });

  test("a lost add response whose read-back is unchanged is stack-failed", async () => {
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
        return { ran: true, out: stackBody(7, [101]), err: "", code: 0 };
      if (
        program === "gh" &&
        args[0] === "api" &&
        args.some((arg) => arg.includes("/stacks/7/add"))
      )
        return { ran: true, out: "", err: "gateway timeout", code: 1 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out.status).toBe("stack-failed");
    if (out.status === "stack-failed") {
      expect(out.problems).toContain("stack add failed");
      expect(out.problems).toContain("101");
    }
    expect(
      calls.filter((call) => call.args.some((arg) => arg.includes("/stacks/7/add"))),
    ).toHaveLength(1);
  });

  test("a 404 on the stacks endpoint names the host or repository", async () => {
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
        return { ran: true, out: "", err: "Not Found", code: 404 };
      return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
    };
    const out = await ask(stackPullRequests("/repo", { action: "stack", prs: [101, 102] }), fake);
    expect(out.status).toBe("stack-failed");
    if (out.status === "stack-failed") {
      expect(out.problems).toContain("not available on this host or repository (404)");
      expect(out.problems).toContain("nothing was linked");
    }
    expect(calls.some((call) => call.args.includes("POST"))).toBe(false);
  });

  test("stack guards refuse 1 PR, 101 PRs, and duplicates before any process", async () => {
    const cases: Array<{ prs: Array<number>; problem: string }> = [
      { prs: [101], problem: "2 to 100" },
      {
        prs: Array.from({ length: 101 }, (_, index) => index + 1),
        problem: "2 to 100",
      },
      { prs: [101, 101], problem: "duplicate" },
    ];
    for (const one of cases) {
      const calls: Array<ProcessCall> = [];
      const fake: FakeSpawn = async (program, args, stdin) => {
        calls.push({ command: program, args, cwd: "/repo", env: undefined, stdin });
        return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
      };
      const out = await ask(stackPullRequests("/repo", { action: "stack", prs: one.prs }), fake);
      expect(out.status).toBe("stack-failed");
      if (out.status === "stack-failed") expect(out.problems).toContain(one.problem);
      expect(calls).toHaveLength(0);
    }
  });
});
