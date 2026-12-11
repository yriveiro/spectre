import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import type { Fields } from "#tools/definitions/issues/fields";
import {
  bodyFor,
  fileIssues as fileIssuesEffect,
  fingerprint,
  labelsFor,
  type Options,
  sanitize,
  titleFor,
} from "#tools/definitions/issues/file";
import type { Run } from "#tools/definitions/issues/spawn";
import { Process, SpawnError } from "#tools/process";

type FakeSpawn = (program: string, args: ReadonlyArray<string>, stdin?: string) => Promise<Run>;

const stubProcess = (fake: FakeSpawn) =>
  Layer.succeed(Process)({
    available: () => Effect.succeed(true),
    run: (input) =>
      Effect.tryPromise({
        try: async () => {
          const ran = await fake(input.command, input.args, input.stdin);
          if (!ran.ran) throw new SpawnError({ message: ran.err });
          return { out: ran.out, err: ran.err, code: ran.code };
        },
        catch: (cause) =>
          cause instanceof SpawnError
            ? cause
            : new SpawnError({
                message: cause instanceof Error ? cause.message : String(cause),
              }),
      }),
  });

const ask = <A>(program: Effect.Effect<A, never, Process>, fake: FakeSpawn) =>
  Effect.runPromise(program.pipe(Effect.provide(stubProcess(fake))));

const fileIssues = (cwd: string, input: Fields, run: FakeSpawn, options: Options = {}) =>
  ask(fileIssuesEffect(cwd, input, options), run);

type Finding = NonNullable<Fields["issues"]>[number];

const finding = (over: Partial<Finding> = {}): Finding => ({
  key: "principle-defect:skills/definitions/foo/SKILL.md#trigger",
  title: "Trigger line fires on a write",
  severity: "high",
  category: "principle",
  symptom: "Session ses_abc123 attached the skill 4 times while editing.",
  rootCause: "skills/definitions/foo/SKILL.md:12 — the trigger names a write request.",
  fix: "Narrow the trigger to edits and re-run the routing eval.",
  evidence: ["4 prompt attachments in /Users/alice/project"],
  ...over,
});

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

const labels = JSON.stringify([
  { name: "nocturna" },
  { name: "severity:high" },
  { name: "severity:medium" },
]);

const happy = (created: ReadonlyArray<string> = []) => {
  let made = 0;
  return scripted([
    [(_program, args) => args[0] === "repo" && args[1] === "view", { out: "yriveiro/spectre\n" }],
    [(_program, args) => args[0] === "label" && args[1] === "list", { out: labels }],
    [(_program, args) => args[0] === "issue" && args[1] === "list", { out: "[]" }],
    [
      (_program, args) => args[0] === "issue" && args[1] === "create",
      { out: created[made++] ?? `https://github.com/yriveiro/spectre/issues/${made}` },
    ],
  ]);
};

describe("sanitize keeps local evidence local", () => {
  test("session IDs and absolute home paths are redacted", () => {
    expect(sanitize("session ses_abc123 at /Users/alice/spectre and /home/alice/x")).toBe(
      "session ses_… at [REDACTED_PATH] and [REDACTED_PATH]",
    );
    expect(sanitize(String.raw`C:\Users\alice\spectre`)).toBe("[REDACTED_PATH]");
  });

  test("a repository-relative root cause stays readable", () => {
    expect(sanitize("skills/definitions/foo/SKILL.md:12")).toBe(
      "skills/definitions/foo/SKILL.md:12",
    );
  });

  test("a relative path that contains a home segment stays intact", () => {
    expect(sanitize("src/home/page.ts")).toBe("src/home/page.ts");
    expect(sanitize("skills/definitions/home/index.ts")).toBe("skills/definitions/home/index.ts");
  });

  test("the whole home path is redacted, not only the user segment", () => {
    const cases: ReadonlyArray<readonly [string, string, string]> = [
      ["path /Users/alice/secret/project/file.ts", "path ", ""],
      ["/Users/alice/file.ts", "", ""],
      ["/home/alice/client/acme/src/index.ts", "", ""],
      [String.raw`C:\Users\alice\secret\file.ts`, "", ""],
      ["see /Users/alice/acme/src/index.ts for details", "see ", " for details"],
    ];

    for (const [input, prefix, suffix] of cases) {
      const out = sanitize(input);
      expect(out.startsWith(prefix)).toBe(true);
      expect(out.endsWith(suffix)).toBe(true);
      expect(out).not.toContain("alice");
      expect(out).not.toContain("secret");
      expect(out).not.toContain("project");
      expect(out).not.toContain("client");
      expect(out).not.toContain("acme");
      expect(out).toContain("[REDACTED_PATH]");
    }
  });

  test("an absolute path outside a home directory stays readable", () => {
    expect(sanitize("/var/log/spectre.log")).toBe("/var/log/spectre.log");
    expect(sanitize("/opt/homebrew/bin/bun")).toBe("/opt/homebrew/bin/bun");
  });
});

describe("a key is stable across runs", () => {
  test("case and surrounding whitespace do not change the fingerprint", () => {
    expect(fingerprint("  Principle-Defect:X#Y ")).toBe(fingerprint("principle-defect:x#y"));
  });

  test("different defects get different fingerprints", () => {
    expect(fingerprint("a")).not.toBe(fingerprint("b"));
  });

  test("the fingerprint fits the marker", () => {
    expect(fingerprint("anything")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("the rendered issue", () => {
  test("the title carries one nocturna prefix and stays within 72 characters", () => {
    const title = titleFor(finding({ title: `[nocturna] ${"x".repeat(100)}` }));
    expect(title.startsWith("[nocturna] ")).toBe(true);
    expect(title.match(/\[nocturna\]/g)).toHaveLength(1);
    expect(title.length).toBeLessThanOrEqual(72);
    expect(title.endsWith("…")).toBe(true);
  });

  test("the title redacts session IDs and home paths", () => {
    const title = titleFor(finding({ title: "ses_abc123 at /Users/alice/project is slow" }));
    expect(title).not.toContain("ses_abc123");
    expect(title).not.toContain("/Users/alice");
    expect(title).toContain("ses_…");
    expect(title).toContain("[REDACTED_PATH]");
  });

  test("labels identify the source and the severity", () => {
    expect(labelsFor(finding())).toEqual(["nocturna", "severity:high"]);
    expect(labelsFor(finding({ severity: "medium" }))).toEqual(["nocturna", "severity:medium"]);
  });

  test("the body names the three fields and hides the key marker", () => {
    const body = bodyFor(finding(), "0123456789abcdef", "2026-12-08T00:00:00.000Z");
    expect(body).toContain("## Symptom");
    expect(body).toContain("## Root cause");
    expect(body).toContain("## Proposed fix");
    expect(body).toContain("<!-- nocturna-key: 0123456789abcdef -->");
    expect(body).not.toContain("ses_abc123");
    expect(body).not.toContain("/Users/alice");
  });

  test("a non-nocturna source renders its prefix, label, marker, and sections", async () => {
    const { run } = happy();
    const home = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-source-dry-${process.pid}-${Date.now()}`;
    const filed = await fileIssues(
      "/repo",
      {
        action: "dry-run",
        repo: "yriveiro/spectre",
        source: "wraith",
        issues: [
          finding({
            required: "The parser must reject empty input.",
            proof: "bun test parser",
          }),
        ],
      },
      run,
      { home, now: new Date("2026-12-08T00:00:00.000Z") },
    );

    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    const rendered = filed.output.rendered?.[0];
    expect(rendered?.title.startsWith("[wraith] ")).toBe(true);
    expect(rendered?.labels).toEqual(["wraith", "severity:high"]);
    expect(rendered?.body).toContain("## Required contract");
    expect(rendered?.body).toContain("## Proof");
    expect(rendered?.body).toContain("<!-- wraith-key: ");
    expect(rendered?.body).toContain("the wraith agent");

    await Bun.$`rm -rf ${home}`.quiet();
  });
});

describe("filing", () => {
  test("creates one issue with both labels and returns its URL", async () => {
    const { run, calls } = happy();
    const home = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-${process.pid}-${Date.now()}`;
    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding()] },
      run,
      { home, now: new Date("2026-12-08T00:00:00.000Z") },
    );

    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.status).toBe("filed");
    expect(filed.output.created).toEqual([
      { key: finding().key, number: 1, url: "https://github.com/yriveiro/spectre/issues/1" },
    ]);
    expect(filed.output.skipped).toEqual([]);

    const made = calls.find((call) => call.args[0] === "issue" && call.args[1] === "create");
    expect(made?.args).toContain("nocturna");
    expect(made?.args).toContain("severity:high");

    expect(filed.output.artifact).toBeDefined();
    const artifact = await Bun.file(filed.output.artifact ?? "").json();
    expect(artifact.findings).toHaveLength(1);

    await Bun.$`rm -rf ${home}`.quiet();
  });

  test("a source labels the issue and artifact with that source", async () => {
    const { run, calls } = scripted([
      [(_p, args) => args[0] === "repo", { out: "yriveiro/spectre" }],
      [(_p, args) => args[0] === "label" && args[1] === "list", { out: labels }],
      [(_p, args) => args[0] === "label" && args[1] === "create", { out: "" }],
      [(_p, args) => args[0] === "issue" && args[1] === "list", { out: "[]" }],
      [
        (_p, args) => args[0] === "issue" && args[1] === "create",
        { out: "https://github.com/yriveiro/spectre/issues/1" },
      ],
    ]);
    const home = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-source-${process.pid}-${Date.now()}`;
    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", source: "wraith", issues: [finding()] },
      run,
      { home, now: new Date("2026-12-08T00:00:00.000Z") },
    );

    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    const made = calls.find((call) => call.args[0] === "issue" && call.args[1] === "create");
    expect(made?.args).toContain("wraith");
    expect(made?.args).toContain("severity:high");
    expect(made?.args).not.toContain("nocturna");
    expect(filed.output.artifact).toContain("/wraith/findings/");

    await Bun.$`rm -rf ${home}`.quiet();
  });

  test("an open issue with the same marker is skipped, not duplicated", async () => {
    const { run, calls } = scripted([
      [(_p, args) => args[0] === "repo", { out: "yriveiro/spectre" }],
      [(_p, args) => args[0] === "label", { out: labels }],
      [
        (_p, args) => args[0] === "issue" && args[1] === "list",
        {
          out: JSON.stringify([
            {
              number: 12,
              state: "OPEN",
              url: "https://github.com/yriveiro/spectre/issues/12",
              body: `<!-- nocturna-key: ${fingerprint(finding().key)} -->`,
            },
          ]),
        },
      ],
    ]);

    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding()] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-skip-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.created).toEqual([]);
    expect(filed.output.skipped).toEqual([{ key: finding().key, reason: "exists-open" }]);
    expect(calls.some((call) => call.args[1] === "create")).toBe(false);
  });

  test("a closed issue with the same marker is skipped as exists-closed", async () => {
    const { run } = scripted([
      [(_p, args) => args[0] === "repo", { out: "yriveiro/spectre" }],
      [(_p, args) => args[0] === "label", { out: labels }],
      [
        (_p, args) => args[0] === "issue" && args[1] === "list",
        {
          out: JSON.stringify([
            {
              number: 12,
              state: "CLOSED",
              url: "https://github.com/yriveiro/spectre/issues/12",
              body: `<!-- nocturna-key: ${fingerprint(finding().key)} -->`,
            },
          ]),
        },
      ],
    ]);

    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding()] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-closed-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.skipped).toEqual([{ key: finding().key, reason: "exists-closed" }]);
  });

  test("a duplicate key in one batch files once", async () => {
    const { run, calls } = happy();
    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding(), finding({ title: "Same key again" })] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-dup-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.created).toHaveLength(1);
    expect(filed.output.skipped).toEqual([{ key: finding().key, reason: "duplicate" }]);
    expect(calls.filter((call) => call.args[1] === "create")).toHaveLength(1);
  });

  test("at most five issues are created per run", async () => {
    const { run, calls } = happy();
    const issues = Array.from({ length: 6 }, (_, index) =>
      finding({ key: `key-${index}`, title: `Finding ${index}` }),
    );
    const filed = await fileIssues("/repo", { repo: "yriveiro/spectre", issues }, run, {
      home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-cap-${process.pid}`,
    });
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.created).toHaveLength(5);
    expect(filed.output.skipped).toEqual([{ key: "key-5", reason: "cap" }]);
    expect(calls.filter((call) => call.args[1] === "create")).toHaveLength(5);
  });

  test("dry-run renders without calling gh issue create", async () => {
    const { run, calls } = happy();
    const filed = await fileIssues(
      "/repo",
      { action: "dry-run", repo: "yriveiro/spectre", issues: [finding()] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-dry-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.status).toBe("dry-run");
    expect(filed.output.created).toEqual([]);
    expect(filed.output.rendered).toHaveLength(1);
    expect(filed.output.rendered?.[0]?.labels).toEqual(["nocturna", "severity:high"]);
    expect(calls.some((call) => call.args[1] === "create")).toBe(false);
    expect(calls.some((call) => call.args[0] === "label")).toBe(false);
  });

  test("dry-run renders at most five findings", async () => {
    const { run, calls } = happy();
    const issues = Array.from({ length: 6 }, (_, index) =>
      finding({ key: `dry-${index}`, title: `Dry finding ${index}` }),
    );
    const filed = await fileIssues(
      "/repo",
      { action: "dry-run", repo: "yriveiro/spectre", issues },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-dry-cap-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.output.rendered).toHaveLength(5);
    expect(filed.output.skipped).toEqual([{ key: "dry-5", reason: "cap" }]);
    expect(calls.some((call) => call.args[1] === "create")).toBe(false);
  });

  test("missing labels are created before the first issue", async () => {
    const { run, calls } = scripted([
      [(_p, args) => args[0] === "repo", { out: "yriveiro/spectre" }],
      [(_p, args) => args[0] === "label" && args[1] === "list", { out: JSON.stringify([]) }],
      [(_p, args) => args[0] === "label" && args[1] === "create", { out: "" }],
      [(_p, args) => args[0] === "issue" && args[1] === "list", { out: "[]" }],
      [
        (_p, args) => args[0] === "issue" && args[1] === "create",
        { out: "https://github.com/yriveiro/spectre/issues/3" },
      ],
    ]);

    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding()] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-labels-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
    const created = calls.filter((call) => call.args[0] === "label" && call.args[1] === "create");
    expect(created.map((call) => call.args[2])).toEqual([
      "nocturna",
      "severity:high",
      "severity:medium",
    ]);
  });

  test("an already existing label does not abort the run", async () => {
    const { run } = scripted([
      [(_p, args) => args[0] === "repo", { out: "yriveiro/spectre" }],
      [(_p, args) => args[0] === "label" && args[1] === "list", { out: JSON.stringify([]) }],
      [
        (_p, args) => args[0] === "label" && args[1] === "create" && args[2] === "nocturna",
        { err: "HTTP 422: Validation Failed (already_exists)", code: 1 },
      ],
      [(_p, args) => args[0] === "label" && args[1] === "create", { out: "" }],
      [(_p, args) => args[0] === "issue" && args[1] === "list", { out: "[]" }],
      [
        (_p, args) => args[0] === "issue" && args[1] === "create",
        { out: "https://github.com/yriveiro/spectre/issues/7" },
      ],
    ]);

    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding()] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-exists-${process.pid}` },
    );
    expect(filed.ok).toBe(true);
  });

  test("a mid-run failure keeps the URLs created before it", async () => {
    let made = 0;
    const run: FakeSpawn = async (program, args) => {
      if (program !== "gh") return { ran: false, err: `unexpected ${program}` };
      if (args[0] === "repo") return { ran: true, out: "yriveiro/spectre", err: "", code: 0 };
      if (args[0] === "label") return { ran: true, out: labels, err: "", code: 0 };
      if (args[0] === "issue" && args[1] === "list")
        return { ran: true, out: "[]", err: "", code: 0 };
      if (args[0] === "issue" && args[1] === "create") {
        made += 1;
        return made === 1
          ? {
              ran: true,
              out: "https://github.com/yriveiro/spectre/issues/8",
              err: "",
              code: 0,
            }
          : { ran: true, out: "", err: "rate limited", code: 1 };
      }
      return { ran: false, err: `unexpected gh ${args.join(" ")}` };
    };

    const filed = await fileIssues(
      "/repo",
      { repo: "yriveiro/spectre", issues: [finding({ key: "a" }), finding({ key: "b" })] },
      run,
      { home: `${Bun.env.TMPDIR ?? "/tmp"}/spectre-issues-partial-${process.pid}` },
    );
    expect(filed.ok).toBe(false);
    if (filed.ok) return;
    expect(filed.problems).toContain("rate limited");
    expect(filed.problems).toContain("https://github.com/yriveiro/spectre/issues/8");
  });

  test("a failed repository read fails the call instead of filing elsewhere", async () => {
    const { run } = scripted([
      [(_p, args) => args[0] === "repo" && args[1] === "view", { err: "not logged in", code: 1 }],
    ]);
    const filed = await fileIssues("/repo", { issues: [finding()] }, run);
    expect(filed.ok).toBe(false);
    if (filed.ok) return;
    expect(filed.problems).toContain("gh repo view");
  });

  test("refuses an empty finding list for file and dry-run", async () => {
    const { run } = scripted([]);

    const file = await fileIssues("/repo", { repo: "yriveiro/spectre", issues: [] }, run);
    expect(file.ok).toBe(false);
    if (file.ok) return;
    expect(file.problems).toContain("`file`");

    const dry = await fileIssues(
      "/repo",
      { action: "dry-run", repo: "yriveiro/spectre", issues: [] },
      run,
    );
    expect(dry.ok).toBe(false);
    if (dry.ok) return;
    expect(dry.problems).toContain("`dry-run`");
  });
});
