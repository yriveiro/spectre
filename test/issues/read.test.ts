import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { issues, issuesLayer } from "#tools/definitions/issues";
import { parseRemote, resolveTarget as resolveTargetEffect } from "#tools/definitions/issues/forge";
import {
  listLabels as listLabelsEffect,
  searchIssues as searchIssuesEffect,
} from "#tools/definitions/issues/read";
import { ask, type FakeSpawn, type ProcessCall, stubLayer } from "../stub-process";

const resolveTarget = (cwd: string, repo: string | undefined, run: FakeSpawn) =>
  ask(resolveTargetEffect(cwd, repo), run);
const searchIssues = (
  cwd: string,
  input: Parameters<typeof searchIssuesEffect>[1],
  run: FakeSpawn,
) => ask(searchIssuesEffect(cwd, input), run);
const listLabels = (cwd: string, input: Parameters<typeof listLabelsEffect>[1], run: FakeSpawn) =>
  ask(listLabelsEffect(cwd, input), run);

type Reply = { readonly out?: string; readonly err?: string; readonly code?: number };

const scripted = (
  table: ReadonlyArray<readonly [(program: string, args: ReadonlyArray<string>) => boolean, Reply]>,
) => {
  const calls: Array<{ readonly program: string; readonly args: ReadonlyArray<string> }> = [];
  const run: FakeSpawn = async (program, args) => {
    calls.push({ program, args });
    for (const [matches, reply] of table) {
      if (!matches(program, args)) continue;
      return { ran: true, out: reply.out ?? "", err: reply.err ?? "", code: reply.code ?? 0 };
    }
    return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
  };
  return { run, calls };
};

const remote = (url: string) =>
  [
    [
      (program: string, args: ReadonlyArray<string>) => program === "git" && args[0] === "remote",
      { out: url },
    ],
  ] as const;

const github = "git@github.com:yriveiro/spectre.git";
const gitlab = "ssh://git@gitlab.com/group/sub/project.git";

describe("parseRemote", () => {
  test("reads the forge and slug from scp-like, HTTPS, and ssh remotes", () => {
    expect(parseRemote("git@github.com:yriveiro/spectre.git")).toEqual({
      forge: "github",
      repo: "yriveiro/spectre",
    });
    expect(parseRemote("https://github.com/yriveiro/spectre.git")).toEqual({
      forge: "github",
      repo: "yriveiro/spectre",
    });
    expect(parseRemote("https://gitlab.com/group/sub/project.git")).toEqual({
      forge: "gitlab",
      repo: "group/sub/project",
    });
    expect(parseRemote("ssh://git@gitlab.example.com/group/project.git")).toEqual({
      forge: "gitlab",
      repo: "group/project",
    });
    expect(parseRemote("https://github.example.com/owner/name.git")).toEqual({
      forge: "github",
      repo: "owner/name",
    });
  });

  test("returns undefined for an unsupported host or a slug the forge cannot hold", () => {
    expect(parseRemote("https://bitbucket.org/owner/name.git")).toBeUndefined();
    expect(parseRemote("https://mygithub.example.com/owner/name.git")).toBeUndefined();
    expect(parseRemote("https://notgithub.com/owner/name.git")).toBeUndefined();
    expect(parseRemote("https://github.com/only")).toBeUndefined();
    expect(parseRemote("not a remote")).toBeUndefined();
  });
});

describe("resolveTarget", () => {
  test("takes the forge from origin and accepts an explicit repo for that forge", async () => {
    const { run } = scripted([...remote("git@gitlab.com:group/sub/project.git")]);
    const target = await resolveTarget("/repo", "group/other", run);
    expect(target).toEqual({ ok: true, target: { forge: "gitlab", repo: "group/other" } });
  });

  test("takes both forge and slug from origin when repo is omitted", async () => {
    const { run } = scripted([...remote(github)]);
    const target = await resolveTarget("/repo", undefined, run);
    expect(target).toEqual({ ok: true, target: { forge: "github", repo: "yriveiro/spectre" } });
  });

  test("normalizes an explicit repo before validating it", async () => {
    const { run } = scripted([...remote(github)]);
    const target = await resolveTarget("/repo", " /owner/repo.git ", run);
    expect(target).toEqual({ ok: true, target: { forge: "github", repo: "owner/repo" } });
  });

  test("redacts credentials from an unsupported origin", async () => {
    const { run } = scripted([
      ...remote("https://oauth2:glpat-secret@git.company.com/group/project.git"),
    ]);
    const target = await resolveTarget("/repo", undefined, run);
    expect(target.ok).toBe(false);
    if (target.ok) return;
    expect(target.problems).not.toContain("glpat-secret");
    expect(target.problems).toContain("git.company.com");
  });

  test("rejects an explicit repo that the origin forge cannot hold", async () => {
    const { run } = scripted([...remote(gitlab)]);
    const target = await resolveTarget("/repo", "only", run);
    expect(target.ok).toBe(false);
    if (target.ok) return;
    expect(target.problems).toContain("group/namespace/project");
  });

  test("reports a failed origin read", async () => {
    const { run } = scripted([
      [(_p, args) => args[0] === "remote", { code: 2, err: "No such remote 'origin'" }],
    ]);
    const target = await resolveTarget("/repo", undefined, run);
    expect(target.ok).toBe(false);
    if (target.ok) return;
    expect(target.problems).toContain("No such remote");
  });

  test("reports an unsupported origin host", async () => {
    const { run } = scripted([...remote("https://bitbucket.org/owner/name.git")]);
    const target = await resolveTarget("/repo", undefined, run);
    expect(target.ok).toBe(false);
    if (target.ok) return;
    expect(target.problems).toContain("not GitHub or GitLab");
  });
});

describe("searchIssues", () => {
  test("maps a GitHub issue list to the shared row shape and passes the query", async () => {
    const rows = JSON.stringify([
      {
        number: 12,
        title: "Bump effect",
        state: "OPEN",
        labels: [{ name: "dependencies" }, { name: "bug" }],
        url: "https://github.com/yriveiro/spectre/issues/12",
      },
    ]);
    const { run, calls } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "issue", { out: rows }],
    ]);

    const found = await searchIssues(
      "/repo",
      { query: "effect Layer", state: "all", limit: 5 },
      run,
    );
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output).toEqual({
      status: "searched",
      repo: "yriveiro/spectre",
      rows: [
        {
          number: 12,
          title: "Bump effect",
          state: "open",
          labels: ["dependencies", "bug"],
          url: "https://github.com/yriveiro/spectre/issues/12",
        },
      ],
    });

    const listed = calls.find((call) => call.program === "gh" && call.args[0] === "issue");
    expect(listed?.args).toEqual([
      "issue",
      "list",
      "--repo",
      "yriveiro/spectre",
      "--state",
      "all",
      "--search",
      "effect Layer",
      "--limit",
      "5",
      "--json",
      "number,title,state,labels,url",
    ]);
  });

  test("maps a GitLab issue list, including subgroups and the opened state", async () => {
    const rows = JSON.stringify([
      {
        iid: 7,
        title: "Layer leak",
        state: "opened",
        labels: ["bug", { name: "dependencies" }],
        web_url: "https://gitlab.com/group/sub/project/-/issues/7",
      },
    ]);
    const { run, calls } = scripted([
      ...remote(gitlab),
      [(program, args) => program === "glab" && args[0] === "issue", { out: rows }],
    ]);

    const found = await searchIssues("/repo", { query: "Layer", state: "all", limit: 5 }, run);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output.rows).toEqual([
      {
        number: 7,
        title: "Layer leak",
        state: "open",
        labels: ["bug", "dependencies"],
        url: "https://gitlab.com/group/sub/project/-/issues/7",
      },
    ]);

    const listed = calls.find((call) => call.program === "glab" && call.args[0] === "issue");
    expect(listed?.args).toEqual([
      "issue",
      "list",
      "--repo",
      "group/sub/project",
      "--all",
      "--search",
      "Layer",
      "--per-page",
      "5",
      "--output",
      "json",
    ]);
  });

  test("uses --closed for a closed GitLab search and no state flag for open", async () => {
    const { run, calls } = scripted([
      ...remote("https://gitlab.com/group/project.git"),
      [(program, args) => program === "glab" && args[0] === "issue", { out: "[]" }],
    ]);

    await searchIssues("/repo", { query: "x", state: "closed" }, run);
    await searchIssues("/repo", { query: "x", state: "open" }, run);

    const lists = calls.filter((call) => call.program === "glab" && call.args[0] === "issue");
    expect(lists[0]?.args).toContain("--closed");
    expect(lists[1]?.args).not.toContain("--all");
    expect(lists[1]?.args).not.toContain("--closed");
  });

  test("lists every issue in the state when the query is blank", async () => {
    const { run, calls } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "issue", { out: "[]" }],
    ]);
    const found = await searchIssues("/repo", { query: "  " }, run);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output.rows).toEqual([]);

    const listed = calls.find((call) => call.program === "gh" && call.args[0] === "issue");
    expect(listed?.args).not.toContain("--search");
    expect(listed?.args).toContain("--state");
  });

  test("includes the issue body only when withBody is true", async () => {
    const row = {
      number: 4,
      title: "Task",
      state: "OPEN",
      labels: [],
      url: "https://github.com/yriveiro/spectre/issues/4",
      body: "- [ ] item",
    };
    const { run, calls } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "issue", { out: JSON.stringify([row]) }],
    ]);
    const found = await searchIssues("/repo", { state: "open", withBody: true }, run);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output.rows[0]?.body).toBe("- [ ] item");

    const listed = calls.find((call) => call.program === "gh" && call.args[0] === "issue");
    expect(listed?.args).toContain("number,title,state,labels,url,body");
  });

  test("reads a GitLab issue body from description", async () => {
    const rows = JSON.stringify([
      {
        iid: 8,
        title: "Task",
        state: "opened",
        labels: [],
        web_url: "https://gitlab.com/group/project/-/issues/8",
        description: "body text",
      },
    ]);
    const { run } = scripted([
      ...remote(gitlab),
      [(program, args) => program === "glab" && args[0] === "issue", { out: rows }],
    ]);
    const found = await searchIssues("/repo", { state: "open", withBody: true }, run);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output.rows[0]?.body).toBe("body text");
  });

  test("reports a row that lacks a requested body", async () => {
    const rows = JSON.stringify([
      {
        number: 4,
        title: "Task",
        state: "OPEN",
        labels: [],
        url: "https://github.com/yriveiro/spectre/issues/4",
      },
    ]);
    const { run } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "issue", { out: rows }],
    ]);
    const found = await searchIssues("/repo", { withBody: true }, run);
    expect(found.ok).toBe(false);
    if (found.ok) return;
    expect(found.problems).toContain("no body");
  });

  test("reports a CLI failure with its message", async () => {
    const { run } = scripted([
      ...remote(github),
      [
        (program, args) => program === "gh" && args[0] === "issue",
        { code: 1, err: "gh: not authenticated" },
      ],
    ]);
    const found = await searchIssues("/repo", { query: "x" }, run);
    expect(found.ok).toBe(false);
    if (found.ok) return;
    expect(found.problems).toContain("not authenticated");
  });

  test("reports output that is not a JSON array", async () => {
    const { run } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "issue", { out: '{"not":"a list"}' }],
    ]);
    const found = await searchIssues("/repo", { query: "x" }, run);
    expect(found.ok).toBe(false);
    if (found.ok) return;
    expect(found.problems).toContain("JSON");
  });

  test("reports output that is not JSON syntax", async () => {
    const { run } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "issue", { out: "{" }],
    ]);
    const found = await searchIssues("/repo", { query: "x" }, run);
    expect(found.ok).toBe(false);
    if (found.ok) return;
    expect(found.problems).toContain("not JSON");
  });

  test("rejects a malformed issue row with the field it lacks", async () => {
    const cases: ReadonlyArray<readonly [string, unknown, string]> = [
      ["a non-object row", 1, "not an object"],
      ["a missing number", { title: "t", state: "open", labels: [], url: "u" }, "number"],
      ["a missing title", { number: 1, state: "open", labels: [], url: "u" }, "title"],
      ["an empty state", { number: 1, title: "t", state: "", labels: [], url: "u" }, "state"],
      ["a missing label list", { number: 1, title: "t", state: "open", url: "u" }, "label list"],
      ["a missing URL", { number: 1, title: "t", state: "open", labels: [] }, "URL"],
    ];

    for (const [name, row, expected] of cases) {
      const { run } = scripted([
        ...remote(github),
        [
          (program, args) => program === "gh" && args[0] === "issue",
          { out: JSON.stringify([row]) },
        ],
      ]);
      const found = await searchIssues("/repo", { query: "x" }, run);
      expect(found.ok, name).toBe(false);
      if (found.ok) continue;
      expect(found.problems).toContain(expected);
      expect(found.problems).toContain("issue row 1");
    }
  });

  test("falls back to the REST search API when GraphQL is rate-limited", async () => {
    const payload = JSON.stringify({
      total_count: 2,
      items: [
        {
          number: 9,
          title: "Bump effect",
          state: "open",
          labels: [{ name: "dependencies" }],
          body: null,
          html_url: "https://github.com/yriveiro/spectre/issues/9",
        },
        {
          number: 10,
          title: "A pull request",
          state: "open",
          labels: [],
          body: "pr body",
          pull_request: { url: "https://api.github.com/repos/yriveiro/spectre/pulls/10" },
          html_url: "https://github.com/yriveiro/spectre/pull/10",
        },
      ],
    });
    const { run, calls } = scripted([
      ...remote(github),
      [
        (program, args) => program === "gh" && args[0] === "issue",
        { code: 1, err: "GraphQL: API rate limit already exceeded for user ID 1." },
      ],
      [
        (program, args) => program === "gh" && args[0] === "api" && args.includes("search/issues"),
        { out: payload },
      ],
    ]);

    const found = await searchIssues(
      "/repo",
      { query: "effect", state: "open", withBody: true },
      run,
    );
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output.rows).toEqual([
      {
        number: 9,
        title: "Bump effect",
        state: "open",
        labels: ["dependencies"],
        url: "https://github.com/yriveiro/spectre/issues/9",
        body: "",
      },
    ]);

    const searched = calls.find((call) => call.args[0] === "api");
    expect(searched?.args).toContain("q=repo:yriveiro/spectre is:issue is:open effect");
  });

  test("falls back to the REST list API for an unqueried state", async () => {
    const payload = JSON.stringify([
      {
        number: 3,
        title: "List me",
        state: "closed",
        labels: [],
        html_url: "https://github.com/yriveiro/spectre/issues/3",
      },
    ]);
    const { run, calls } = scripted([
      ...remote(github),
      [
        (program, args) => program === "gh" && args[0] === "issue",
        { code: 1, err: "GraphQL: API rate limit already exceeded for user ID 1." },
      ],
      [
        (program, args) =>
          program === "gh" && args[0] === "api" && args.includes("repos/yriveiro/spectre/issues"),
        { out: payload },
      ],
    ]);

    const found = await searchIssues("/repo", { state: "closed" }, run);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.output.rows).toHaveLength(1);
    expect(found.output.rows[0]?.number).toBe(3);

    const listed = calls.find((call) => call.args[0] === "api");
    expect(listed?.args).toContain("state=closed");
  });

  test("reports both failures when the REST search also fails", async () => {
    const { run } = scripted([
      ...remote(github),
      [
        (program, args) => program === "gh" && args[0] === "issue",
        { code: 1, err: "GraphQL: API rate limit already exceeded for user ID 1." },
      ],
      [(program, args) => program === "gh" && args[0] === "api", { code: 1, err: "REST is down" }],
    ]);

    const found = await searchIssues("/repo", { query: "x" }, run);
    expect(found.ok).toBe(false);
    if (found.ok) return;
    expect(found.problems).toContain("rate limit");
    expect(found.problems).toContain("REST fallback failed");
    expect(found.problems).toContain("REST is down");
  });
});

describe("listLabels", () => {
  test("returns GitHub labels with the command that produced them", async () => {
    const rows = JSON.stringify([
      { name: "bug", description: "Something is not working", color: "d73a4a" },
      { name: "enhancement", description: "New feature", color: "a2eeef" },
    ]);
    const { run, calls } = scripted([
      ...remote(github),
      [(program, args) => program === "gh" && args[0] === "label", { out: rows }],
    ]);

    const listed = await listLabels("/repo", {}, run);
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.output).toEqual({
      status: "listed",
      repo: "yriveiro/spectre",
      labels: [
        { name: "bug", description: "Something is not working", color: "d73a4a" },
        { name: "enhancement", description: "New feature", color: "a2eeef" },
      ],
    });

    const call = calls.find((one) => one.program === "gh" && one.args[0] === "label");
    expect(call?.args).toEqual([
      "label",
      "list",
      "--repo",
      "yriveiro/spectre",
      "--limit",
      "100",
      "--json",
      "name,description,color",
    ]);
  });

  test("returns GitLab labels through glab's JSON output", async () => {
    const rows = JSON.stringify([
      { name: "bug", description: "Something is not working", color: "#d73a4a" },
    ]);
    const { run, calls } = scripted([
      ...remote("https://gitlab.com/group/project.git"),
      [(program, args) => program === "glab" && args[0] === "label", { out: rows }],
    ]);

    const listed = await listLabels("/repo", {}, run);
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.output.labels).toEqual([
      { name: "bug", description: "Something is not working", color: "d73a4a" },
    ]);

    const call = calls.find((one) => one.program === "glab" && one.args[0] === "label");
    expect(call?.args).toEqual([
      "label",
      "list",
      "--repo",
      "group/project",
      "--per-page",
      "100",
      "--output",
      "json",
    ]);
  });

  test("reports a failed label read", async () => {
    const { run } = scripted([
      ...remote(github),
      [
        (program, args) => program === "gh" && args[0] === "label",
        { code: 1, err: "gh: no label access" },
      ],
    ]);
    const listed = await listLabels("/repo", {}, run);
    expect(listed.ok).toBe(false);
    if (listed.ok) return;
    expect(listed.problems).toContain("no label access");
  });

  test("reports malformed label output", async () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["not JSON", "{"],
      ["not an array", JSON.stringify({})],
      ["a row without a name", JSON.stringify([{}])],
    ];

    for (const [expected, out] of cases) {
      const { run } = scripted([
        ...remote(github),
        [(program, args) => program === "gh" && args[0] === "label", { out }],
      ]);
      const listed = await listLabels("/repo", {}, run);
      expect(listed.ok, expected).toBe(false);
      if (listed.ok) continue;
      expect(listed.problems).toContain(expected === "a row without a name" ? "no name" : expected);
    }
  });
});

describe("issues tool wiring", () => {
  test("built context serves search from the session directory and records the spawn contract", async () => {
    const moved = "/tmp/issues-wiring-probe";
    const permissionCalls: Array<unknown> = [];
    const ctx = {
      location: { directory: "/boot-directory-should-not-be-used" },
      session: { get: () => Effect.succeed({ location: { directory: moved } }) },
      permission: {
        assert: (input: unknown) => {
          permissionCalls.push(input);
          return Effect.succeed(undefined);
        },
      },
    } as never;
    const seen: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (program) => {
      if (program === "git")
        return { ran: true, out: "git@github.com:yriveiro/spectre.git", err: "", code: 0 };
      return { ran: true, out: "[]", err: "", code: 0 };
    };
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(
            issuesLayer(ctx).pipe(Layer.provideMerge(stubLayer(fake, seen))),
          );
        }),
      ),
    );
    const tool = issues(ctx, built);
    const context = {
      sessionID: "ses_wiring",
      agent: "spectre",
      messageID: "msg_1",
      id: "call_1",
      progress: () => Effect.void,
    } as never;
    const res = await Effect.runPromise(
      tool.execute({ action: "search", query: "layer" }, context),
    );
    expect(res.output).toMatchObject({ status: "searched", repo: "yriveiro/spectre" });
    expect(seen[0]?.cwd).toBe(moved);
    expect(seen[0]?.env?.GH_PROMPT_DISABLED).toBe("1");
    expect(seen[0]?.env?.GH_NO_UPDATE_NOTIFIER).toBe("1");
    expect(seen[0]?.stdin).toBeUndefined();
    expect(permissionCalls).toHaveLength(0);
  });

  test("dry-run skips the permission assert entirely", async () => {
    const home = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-wiring-home-${process.pid}`;
    await Bun.$`mkdir -p ${home}`.quiet();
    const prevHome = process.env.HOME;
    process.env.HOME = home;
    try {
      const ctx = {
        location: { directory: "/repo" },
        permission: {
          assert: () => Effect.die(new Error("permission.assert must not run for dry-run")),
        },
      } as never;
      const fake: FakeSpawn = async () => ({ ran: true, out: "[]", err: "", code: 0 });
      const built = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            return yield* Layer.build(issuesLayer(ctx).pipe(Layer.provideMerge(stubLayer(fake))));
          }),
        ),
      );
      const tool = issues(ctx, built);
      const res = await Effect.runPromise(
        tool.execute(
          {
            action: "dry-run",
            repo: "yriveiro/spectre",
            issues: [
              {
                key: "k",
                title: "t",
                severity: "high",
                category: "tooling",
                symptom: "s",
                rootCause: "r",
                fix: "f",
              },
            ],
          },
          {
            sessionID: "ses_wiring",
            agent: "spectre",
            messageID: "m",
            id: "c",
            progress: () => Effect.void,
          } as never,
        ),
      );
      expect(res.output).toMatchObject({ status: "dry-run", repo: "yriveiro/spectre" });
    } finally {
      if (prevHome === undefined) delete process.env.HOME;
      else process.env.HOME = prevHome;
      await Bun.$`rm -rf ${home}`.quiet();
    }
  });
});
