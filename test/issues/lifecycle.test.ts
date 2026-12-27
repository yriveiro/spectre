import { describe, expect, test } from "bun:test";
import {
  applyChecklist,
  closeIssue as closeIssueEffect,
  commentIssue as commentIssueEffect,
  editIssue as editIssueEffect,
  viewIssue as viewIssueEffect,
} from "#tools/definitions/issues/lifecycle";
import { ask, type FakeSpawn } from "../stub-process";

const viewIssue = (repo: string, number: number, run: FakeSpawn) =>
  ask(viewIssueEffect("/repo", repo, number), run);
const editIssue = (repo: string, input: Parameters<typeof editIssueEffect>[2], run: FakeSpawn) =>
  ask(editIssueEffect("/repo", repo, input), run);
const commentIssue = (
  repo: string,
  input: Parameters<typeof commentIssueEffect>[2],
  run: FakeSpawn,
) => ask(commentIssueEffect("/repo", repo, input), run);
const closeIssue = (repo: string, input: Parameters<typeof closeIssueEffect>[2], run: FakeSpawn) =>
  ask(closeIssueEffect("/repo", repo, input), run);

type Reply = { readonly out?: string; readonly err?: string; readonly code?: number };

const scripted = (
  table: ReadonlyArray<readonly [(program: string, args: ReadonlyArray<string>) => boolean, Reply]>,
) => {
  const calls: Array<{
    readonly program: string;
    readonly args: ReadonlyArray<string>;
    readonly stdin: string | undefined;
  }> = [];
  const run: FakeSpawn = async (program, args, stdin) => {
    calls.push({ program, args, stdin });
    for (const [matches, reply] of table) {
      if (!matches(program, args)) continue;
      return { ran: true, out: reply.out ?? "", err: reply.err ?? "", code: reply.code ?? 0 };
    }
    return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
  };
  return { run, calls };
};

const issueJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    number: 7,
    title: "Finish the task",
    state: "OPEN",
    labels: [{ name: "task" }, "tooling"],
    body: "- [ ] one\n- [ ] two",
    url: "https://github.com/o/r/issues/7",
    ...over,
  });

const sub = (subcommand: string) => (program: string, args: ReadonlyArray<string>) =>
  program === "gh" && args[0] === "issue" && args[1] === subcommand;

describe("viewIssue", () => {
  test("returns the issue body and normalized state", async () => {
    const { run, calls } = scripted([[sub("view"), { out: issueJson() }]]);

    const viewed = await viewIssue("o/r", 7, run);
    expect(viewed.ok).toBe(true);
    if (!viewed.ok) return;
    expect(viewed.output).toEqual({
      status: "viewed",
      repo: "o/r",
      number: 7,
      title: "Finish the task",
      state: "open",
      labels: ["task", "tooling"],
      body: "- [ ] one\n- [ ] two",
      url: "https://github.com/o/r/issues/7",
    });
    expect(calls[0]?.args).toEqual([
      "issue",
      "view",
      "7",
      "--repo",
      "o/r",
      "--json",
      "number,title,state,labels,body,url",
    ]);
  });

  test("normalizes a closed state", async () => {
    const { run } = scripted([[sub("view"), { out: issueJson({ state: "CLOSED" }) }]]);
    const viewed = await viewIssue("o/r", 7, run);
    expect(viewed.ok).toBe(true);
    if (!viewed.ok) return;
    expect(viewed.output.state).toBe("closed");
  });

  test("reports a failed view with its message", async () => {
    const { run } = scripted([
      [sub("view"), { code: 1, err: "Could not resolve to an issue with the number of 7" }],
    ]);
    const viewed = await viewIssue("o/r", 7, run);
    expect(viewed.ok).toBe(false);
    if (viewed.ok) return;
    expect(viewed.problems).toContain("number of 7");
  });

  test("reports malformed output", async () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["not JSON", "{"],
      ["not an object", "[]"],
      ["title", issueJson({ title: "" })],
      ["body", issueJson({ body: 1 })],
      ["unknown state", issueJson({ state: "MERGED" })],
      ["returned issue 8", issueJson({ number: 8 })],
    ];
    for (const [expected, out] of cases) {
      const { run } = scripted([[sub("view"), { out }]]);
      const viewed = await viewIssue("o/r", 7, run);
      expect(viewed.ok, expected).toBe(false);
      if (viewed.ok) continue;
      expect(viewed.problems).toContain(expected);
    }
  });
});

describe("applyChecklist", () => {
  test("checks and unchecks matching items while preserving other lines", () => {
    const body = "# Plan\n\n- [ ] ground\n- [x] build\n* [ ] verify\n\nDone.";
    const applied = applyChecklist(body, ["ground", "VERIFY"], ["build"]);
    expect(applied).toEqual({
      ok: true,
      body: "# Plan\n\n- [x] ground\n- [ ] build\n* [x] verify\n\nDone.",
      changed: true,
    });
  });

  test("leaves an item with the requested state alone", () => {
    const body = "- [x] ground\n";
    const applied = applyChecklist(body, ["ground"], []);
    expect(applied).toEqual({ ok: true, body, changed: false });
  });

  test("reports a selector that matches no item with the available items", () => {
    const applied = applyChecklist("- [ ] ground\n- [ ] build\n", ["ship"], []);
    expect(applied.ok).toBe(false);
    if (applied.ok) return;
    expect(applied.problems).toContain("matches no checklist item");
    expect(applied.problems).toContain("ground");
  });

  test("reports an ambiguous selector with the matching items", () => {
    const applied = applyChecklist("- [ ] run tests\n- [ ] run tests twice\n", ["run tests"], []);
    expect(applied.ok).toBe(false);
    if (applied.ok) return;
    expect(applied.problems).toContain("matches 2 checklist items");
  });

  test("reports check and uncheck selectors that target the same item", () => {
    const applied = applyChecklist("- [ ] ship it\n", ["ship"], ["ship it"]);
    expect(applied.ok).toBe(false);
    if (applied.ok) return;
    expect(applied.problems).toContain("conflicts");
  });

  test("reports a body without task-list items", () => {
    const applied = applyChecklist("just prose", ["x"], []);
    expect(applied.ok).toBe(false);
    if (applied.ok) return;
    expect(applied.problems).toContain("no task-list items");
  });

  test("preserves CRLF line endings", () => {
    const applied = applyChecklist("- [ ] one\r\n- [ ] two\r\n", ["one"], []);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.body).toBe("- [x] one\r\n- [ ] two\r\n");
  });
});

describe("editIssue", () => {
  test("replaces the body through stdin", async () => {
    const { run, calls } = scripted([[sub("edit"), { out: "" }]]);

    const edited = await editIssue("o/r", { action: "edit", number: 7, body: "new body\n" }, run);
    expect(edited).toEqual({
      ok: true,
      output: { status: "edited", repo: "o/r", number: 7 },
    });
    expect(calls[0]?.args).toEqual(["issue", "edit", "7", "--repo", "o/r", "--body-file", "-"]);
    expect(calls[0]?.stdin).toBe("new body\n");
  });

  test("checks checklist items by rewriting the body", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson({ body: "- [ ] one\n- [ ] two" }) }],
      [sub("edit"), { out: "" }],
    ]);

    const edited = await editIssue("o/r", { action: "edit", number: 7, check: ["one"] }, run);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.output.status).toBe("edited");
    expect(calls[1]?.stdin).toBe("- [x] one\n- [ ] two");
  });

  test("skips the edit when every item already has the requested state", async () => {
    const { run, calls } = scripted([[sub("view"), { out: issueJson({ body: "- [x] one" }) }]]);

    const edited = await editIssue("o/r", { action: "edit", number: 7, check: ["one"] }, run);
    expect(edited).toEqual({
      ok: true,
      output: { status: "unchanged", repo: "o/r", number: 7 },
    });
    expect(calls).toHaveLength(1);
  });

  test("refuses conflicting or empty edits before spawning", async () => {
    const { run, calls } = scripted([]);
    const mixed = await editIssue(
      "o/r",
      { action: "edit", number: 7, body: "x", check: ["one"] },
      run,
    );
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.problems).toContain("not both");

    const empty = await editIssue("o/r", { action: "edit", number: 7 }, run);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.problems).toContain("needs");
    expect(calls).toHaveLength(0);
  });

  test("reports a failed edit", async () => {
    const { run } = scripted([[sub("edit"), { code: 1, err: "permission denied" }]]);
    const edited = await editIssue("o/r", { action: "edit", number: 7, body: "x" }, run);
    expect(edited.ok).toBe(false);
    if (edited.ok) return;
    expect(edited.problems).toContain("permission denied");
  });
});

describe("commentIssue", () => {
  test("posts the comment through stdin and returns its URL", async () => {
    const { run, calls } = scripted([
      [sub("comment"), { out: "https://github.com/o/r/issues/7#issuecomment-9\n" }],
    ]);

    const commented = await commentIssue(
      "o/r",
      { action: "comment", number: 7, body: "done" },
      run,
    );
    expect(commented).toEqual({
      ok: true,
      output: {
        status: "commented",
        repo: "o/r",
        number: 7,
        url: "https://github.com/o/r/issues/7#issuecomment-9",
      },
    });
    expect(calls[0]?.args).toEqual(["issue", "comment", "7", "--repo", "o/r", "--body-file", "-"]);
    expect(calls[0]?.stdin).toBe("done");
  });

  test("refuses a blank comment body", async () => {
    const { run, calls } = scripted([]);
    const commented = await commentIssue("o/r", { action: "comment", number: 7, body: "   " }, run);
    expect(commented.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test("reports a failed comment", async () => {
    const { run } = scripted([[sub("comment"), { code: 1, err: "locked issue" }]]);
    const commented = await commentIssue(
      "o/r",
      { action: "comment", number: 7, body: "done" },
      run,
    );
    expect(commented.ok).toBe(false);
    if (commented.ok) return;
    expect(commented.problems).toContain("locked issue");
  });
});

describe("closeIssue", () => {
  test("closes an open issue with a comment and reason", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson() }],
      [sub("close"), { out: "" }],
    ]);

    const closed = await closeIssue(
      "o/r",
      { action: "close", number: 7, comment: "Shipped in #12", reason: "completed" },
      run,
    );
    expect(closed).toEqual({
      ok: true,
      output: { status: "closed", repo: "o/r", number: 7, changed: true },
    });
    expect(calls[1]?.args).toEqual([
      "issue",
      "close",
      "7",
      "--repo",
      "o/r",
      "--reason",
      "completed",
      "--comment",
      "Shipped in #12",
    ]);
  });

  test("maps not-planned to gh's reason value", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson() }],
      [sub("close"), { out: "" }],
    ]);

    const closed = await closeIssue(
      "o/r",
      { action: "close", number: 7, reason: "not-planned" },
      run,
    );
    expect(closed.ok).toBe(true);
    expect(calls[1]?.args).toContain("not planned");
  });

  test("posts the comment on an already closed issue instead of closing again", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson({ state: "CLOSED" }) }],
      [sub("comment"), { out: "https://github.com/o/r/issues/7#issuecomment-2" }],
    ]);

    const closed = await closeIssue(
      "o/r",
      { action: "close", number: 7, comment: "Retro summary" },
      run,
    );
    expect(closed).toEqual({
      ok: true,
      output: { status: "closed", repo: "o/r", number: 7, changed: false },
    });
    expect(calls.map((call) => call.args[1])).toEqual(["view", "comment"]);
    expect(calls[1]?.stdin).toBe("Retro summary");
  });

  test("does nothing when the issue is already closed without a comment", async () => {
    const { run, calls } = scripted([[sub("view"), { out: issueJson({ state: "CLOSED" }) }]]);
    const closed = await closeIssue("o/r", { action: "close", number: 7 }, run);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.output.changed).toBe(false);
    expect(calls).toHaveLength(1);
  });

  test("reports a failed close and warns the comment may be posted", async () => {
    const { run } = scripted([
      [sub("view"), { out: issueJson() }],
      [sub("close"), { code: 1, err: "GraphQL: server error" }],
    ]);
    const closed = await closeIssue("o/r", { action: "close", number: 7, comment: "done" }, run);
    expect(closed.ok).toBe(false);
    if (closed.ok) return;
    expect(closed.problems).toContain("server error");
    expect(closed.problems).toContain("may already be posted");
  });

  test("refuses a blank closing comment before spawning", async () => {
    const { run, calls } = scripted([]);
    const closed = await closeIssue("o/r", { action: "close", number: 7, comment: "   " }, run);
    expect(closed.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

const RATE_LIMITED = "GraphQL: API rate limit already exceeded for user ID 1.";

const apiCall =
  (...fragments: ReadonlyArray<string>) =>
  (program: string, args: ReadonlyArray<string>) =>
    program === "gh" && args[0] === "api" && fragments.every((fragment) => args.includes(fragment));

describe("REST fallback when GraphQL is rate-limited", () => {
  test("view reads the issue through the REST API", async () => {
    const { run, calls } = scripted([
      [sub("view"), { code: 1, err: RATE_LIMITED }],
      [
        apiCall("repos/o/r/issues/7"),
        {
          out: issueJson({
            state: "open",
            labels: [{ name: "task" }],
            html_url: "https://github.com/o/r/issues/7",
          }),
        },
      ],
    ]);

    const viewed = await viewIssue("o/r", 7, run);
    expect(viewed.ok).toBe(true);
    if (!viewed.ok) return;
    expect(viewed.output).toEqual({
      status: "viewed",
      repo: "o/r",
      number: 7,
      title: "Finish the task",
      state: "open",
      labels: ["task"],
      body: "- [ ] one\n- [ ] two",
      url: "https://github.com/o/r/issues/7",
    });
    expect(calls[1]?.args).toEqual(["api", "repos/o/r/issues/7"]);
  });

  test("view reports both failures when the REST read also fails", async () => {
    const { run } = scripted([
      [sub("view"), { code: 1, err: RATE_LIMITED }],
      [apiCall("repos/o/r/issues/7"), { code: 1, err: "REST is down" }],
    ]);

    const viewed = await viewIssue("o/r", 7, run);
    expect(viewed.ok).toBe(false);
    if (viewed.ok) return;
    expect(viewed.problems).toContain("rate limit");
    expect(viewed.problems).toContain("REST fallback failed");
    expect(viewed.problems).toContain("REST is down");
  });

  test("a non-rate-limit view failure does not fall back", async () => {
    const { run, calls } = scripted([[sub("view"), { code: 1, err: "Could not resolve issue" }]]);

    const viewed = await viewIssue("o/r", 7, run);
    expect(viewed.ok).toBe(false);
    expect(calls).toHaveLength(1);
  });

  test("body replacement falls back to a REST PATCH", async () => {
    const { run, calls } = scripted([
      [sub("edit"), { code: 1, err: RATE_LIMITED }],
      [apiCall("PATCH", "repos/o/r/issues/7"), { out: "{}" }],
    ]);

    const edited = await editIssue("o/r", { action: "edit", number: 7, body: "new body\n" }, run);
    expect(edited).toEqual({
      ok: true,
      output: { status: "edited", repo: "o/r", number: 7 },
    });
    expect(calls[1]?.args).toEqual([
      "api",
      "--method",
      "PATCH",
      "repos/o/r/issues/7",
      "--input",
      "-",
    ]);
    expect(calls[1]?.stdin).toBe(JSON.stringify({ body: "new body\n" }));
  });

  test("checklist edits survive a rate-limited body write", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson({ body: "- [ ] one\n- [ ] two" }) }],
      [sub("edit"), { code: 1, err: RATE_LIMITED }],
      [apiCall("PATCH", "repos/o/r/issues/7"), { out: "{}" }],
    ]);

    const edited = await editIssue("o/r", { action: "edit", number: 7, check: ["one"] }, run);
    expect(edited.ok).toBe(true);
    expect(calls[2]?.stdin).toBe(JSON.stringify({ body: "- [x] one\n- [ ] two" }));
  });

  test("comment posts through the REST API", async () => {
    const { run, calls } = scripted([
      [sub("comment"), { code: 1, err: RATE_LIMITED }],
      [
        apiCall("POST", "repos/o/r/issues/7/comments"),
        { out: JSON.stringify({ html_url: "https://github.com/o/r/issues/7#issuecomment-11" }) },
      ],
    ]);

    const commented = await commentIssue(
      "o/r",
      { action: "comment", number: 7, body: "done" },
      run,
    );
    expect(commented).toEqual({
      ok: true,
      output: {
        status: "commented",
        repo: "o/r",
        number: 7,
        url: "https://github.com/o/r/issues/7#issuecomment-11",
      },
    });
    expect(calls[1]?.stdin).toBe(JSON.stringify({ body: "done" }));
  });

  test("close falls back to a REST PATCH and still posts its comment", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson() }],
      [sub("close"), { code: 1, err: RATE_LIMITED }],
      [apiCall("PATCH", "repos/o/r/issues/7"), { out: "{}" }],
      [sub("comment"), { out: "https://github.com/o/r/issues/7#issuecomment-12" }],
    ]);

    const closed = await closeIssue("o/r", { action: "close", number: 7, comment: "Shipped" }, run);
    expect(closed).toEqual({
      ok: true,
      output: { status: "closed", repo: "o/r", number: 7, changed: true },
    });
    expect(calls[2]?.stdin).toBe(JSON.stringify({ state: "closed", state_reason: "completed" }));
    expect(calls[3]?.args[1]).toBe("comment");
    expect(calls[3]?.stdin).toBe("Shipped");
  });

  test("close maps not-planned to the REST state_reason", async () => {
    const { run, calls } = scripted([
      [sub("view"), { out: issueJson() }],
      [sub("close"), { code: 1, err: RATE_LIMITED }],
      [apiCall("PATCH", "repos/o/r/issues/7"), { out: "{}" }],
    ]);

    const closed = await closeIssue(
      "o/r",
      { action: "close", number: 7, reason: "not-planned" },
      run,
    );
    expect(closed.ok).toBe(true);
    expect(calls[2]?.stdin).toBe(JSON.stringify({ state: "closed", state_reason: "not_planned" }));
  });
});
