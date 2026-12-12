import { afterAll, describe, expect, test } from "bun:test";
import type { Tool } from "@opencode/plugin/effect";
import { Cause, Effect, Exit, Fiber, Layer, Schema } from "effect";
import { Process } from "#tools/process";
import { historyAppLayer, historyLayer, historyTool } from "../../tools/definitions/history";
import { Input, Output } from "../../tools/definitions/history/service";
import { type FakeSpawn, type ProcessCall, stubLayer } from "../stub-process";

const toolFor = (directory: string) =>
  historyTool(
    Effect.runSync(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(historyAppLayer(directory));
        }),
      ),
    ),
  );

import { parse, parsePorcelain } from "../../tools/definitions/history/parse";

type Commit = {
  sha: string;
  short: string;
  date: string;
  author: string;
  subject: string;
  body: string;
  reverts: boolean;
};

type Report = {
  path: string;
  found: boolean;
  introducedBy?: Commit;
  commits: ReadonlyArray<Commit>;
  blame?: { line: number; sha: string; author: string; date: string; summary: string };
  reverts: number;
  authors: ReadonlyArray<string>;
  first?: string;
  last?: string;
  bodies: number;
  problems?: string;
};

const TMP = Bun.env.TMPDIR ?? "/tmp";
const roots: Array<string> = [];
let seq = 0;

const context = { progress: () => Effect.void } as unknown as Tool.Context;

describe("history input schema", () => {
  const decode = (payload: unknown) => Schema.decodeUnknownOption(toolFor(".").input)(payload)._tag;

  test("refuses a negative or fractional limit and maxBodyChars", () => {
    expect(decode({ path: "a.ts" })).toBe("Some");
    expect(decode({ path: "a.ts", limit: 1 })).toBe("Some");
    expect(decode({ path: "a.ts", limit: 0 })).toBe("None");
    expect(decode({ path: "a.ts", limit: -1 })).toBe("None");
    expect(decode({ path: "a.ts", limit: 2.7 })).toBe("None");
    expect(decode({ path: "a.ts", maxBodyChars: 0 })).toBe("Some");
    expect(decode({ path: "a.ts", maxBodyChars: -1 })).toBe("None");
    expect(decode({ path: "a.ts", maxBodyChars: 1.5 })).toBe("None");
  });
});

const git = async (cwd: string, args: ReadonlyArray<string>) => {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  await proc.exited;
};

/**
 * Three commits on one file, the last of which reverts the second. The fixture
 * is the input; every assertion below is on what the tool read back.
 */
const repo = async () => {
  const base = `${TMP}/spectre-history-${process.pid}-${seq++}`;
  roots.push(base);
  const root = `${base}/repo`;
  await Bun.write(`${base}/.keep`, "");
  await git(base, ["init", "-q", "-b", "main", root]);
  await git(root, ["config", "user.email", "dev@example.com"]);
  await git(root, ["config", "user.name", "Dev One"]);
  await git(root, ["config", "commit.gpgsign", "false"]);

  await Bun.write(`${root}/a.txt`, "one\n");
  await git(root, ["add", "."]);
  await git(root, ["commit", "-q", "-m", "add a", "-m", "the file the module loads first"]);

  await Bun.write(`${root}/a.txt`, "one\ntwo\n");
  await git(root, ["commit", "-qam", "cache the lookup", "-m", "keeps the file off disk"]);

  await Bun.write(`${root}/a.txt`, "one\n");
  await git(root, ["commit", "-qam", 'Revert "cache the lookup"']);

  return root;
};

const call = async (directory: string, input: Record<string, unknown>) => {
  const result = await Effect.runPromise(toolFor(directory).execute(input as never, context));
  return result.output as Report;
};

afterAll(async () => {
  for (const base of roots) await Bun.$`rm -rf ${base}`.quiet();
});

describe("separating the fields", () => {
  test("a subject and a body holding colons and tabs stay in their own cells", () => {
    const [commit] = parse(
      [
        "a".repeat(40),
        "aaaaaaa",
        "2026-09-01T10:00:00+00:00",
        "Dev One",
        "fix: retry: the\tthing",
        "why: it failed\non: the edge\n\nand then some",
      ].join("\x1f") + "\x1e",
    );

    expect(commit).toEqual({
      sha: "a".repeat(40),
      short: "aaaaaaa",
      date: "2026-09-01T10:00:00+00:00",
      author: "Dev One",
      subject: "fix: retry: the\tthing",
      body: "why: it failed\non: the edge\n\nand then some",
      reverts: false,
    });
  });

  test("a body that holds the field separator does not lose the rest of itself", () => {
    // This is the reason the body is rejoined from the tail rather than read as
    // one field: a commit that quotes a control character in its message.
    const [commit] = parse(
      [
        "b".repeat(40),
        "bbbbbbb",
        "2026-09-01T10:00:00+00:00",
        "Dev One",
        "subject",
        "before",
        "after",
      ].join("\x1f") + "\x1e",
    );

    expect(commit?.body).toBe("before\x1fafter");
  });

  test("a Revert subject is a revert, and Reverted-by is not", () => {
    // Both shas must be real hex of a plausible length or the record is dropped
    // before the subject is ever read, which is the other thing under test here.
    const make = (subject: string) =>
      parse(
        ["c".repeat(40), "ccccccc", "2026-09-01T10:00:00Z", "D", subject].join("\x1f") + "\x1e",
      )[0];

    expect(make('Revert "cache the lookup"')?.reverts).toBe(true);
    expect(make("Reverted-by an earlier commit")?.reverts).toBe(false);
  });

  test("a record with no sha yields nothing rather than a half-built commit", () => {
    expect(parse("")).toEqual([]);
    expect(parse("garbage")).toEqual([]);
  });

  test("fields do not slide: a leading separator shifts nothing into the wrong cell", () => {
    // The empty `%H` is a truncated read, not a real path, so this guards the
    // parser. Repairing it by dropping the first field is what turns a
    // truncated record into six plausible-looking wrong values.
    const truncated =
      ["", "abc1234", "2026-09-01T10:00:00Z", "D", "subject", ""].join("\x1f") + "\x1e";
    expect(parse(truncated).map((one) => one.sha)).not.toContain("abc1234");
  });

  test("a real record keeps every field in its own cell", () => {
    const whole = ["a".repeat(40), "aaaaaaa", "2026-09-01T10:00:00Z", "D", "subject", "body"].join(
      "\x1f",
    );
    expect(parse(whole + "\x1e")[0]).toEqual({
      sha: "a".repeat(40),
      short: "aaaaaaa",
      date: "2026-09-01T10:00:00Z",
      author: "D",
      subject: "subject",
      body: "body",
      reverts: false,
    });
  });
});

describe("blame", () => {
  test("porcelain is key/value, so a name with spaces cannot move a field", () => {
    const raw = [
      "abc1234 42 42 1",
      "author Ana Maria de la Cruz",
      "author-mail <dev@example.com>",
      "author-time 1756684800",
      "summary the actual line",
      "filename a.txt",
      "\tline content",
    ].join("\n");

    expect(parsePorcelain(raw, 42)).toEqual({
      line: 42,
      sha: "abc1234",
      author: "Ana Maria de la Cruz",
      date: "2025-09-01",
      summary: "the actual line",
    });
  });

  test("a non-numeric author-time yields an empty date instead of throwing", () => {
    const raw = ["abc1234 42 42 1", "author Ana", "author-time abc", "summary hi"].join("\n");
    expect(parsePorcelain(raw, 42)?.date).toBe("");
  });
});

describe("a file with three commits, the last reverting the second", () => {
  test("every commit comes back newest first, with the body intact", async () => {
    const report = await call(await repo(), { path: "a.txt" });

    expect(report.found).toBe(true);
    expect(report.commits.map((one) => one.subject)).toEqual([
      'Revert "cache the lookup"',
      "cache the lookup",
      "add a",
    ]);
    expect(report.commits[1]?.body).toBe("keeps the file off disk");
  });

  test("introducedBy is the commit that created the file, not the newest", async () => {
    const report = await call(await repo(), { path: "a.txt" });

    expect(report.introducedBy?.subject).toBe("add a");
    expect(report.introducedBy?.body).toBe("the file the module loads first");
  });

  test("a revert is counted and flagged, not hidden", async () => {
    const report = await call(await repo(), { path: "a.txt" });

    expect(report.reverts).toBe(1);
    expect(report.commits[0]?.reverts).toBe(true);
  });

  test("contains narrows to the commit whose message matched", async () => {
    const report = await call(await repo(), { path: "a.txt", contains: "keeps the file" });

    expect(report.commits).toHaveLength(1);
    expect(report.commits[0]?.subject).toBe("cache the lookup");
  });

  test("matches finds the commits that touched the text, not the one that named it", async () => {
    // The commit that added `two` says nothing about it, so the message filter
    // cannot reach it. The diff is the only record, and this is the pickaxe.
    // Two commits come back, and both are correct: one added the text and one
    // removed it again, so a pickaxe reports additions and deletions.
    const report = await call(await repo(), { path: "a.txt", matches: "two" });

    expect(report.commits.map((one) => one.subject)).toEqual([
      'Revert "cache the lookup"',
      "cache the lookup",
    ]);
    expect(report.commits[1]?.body).toBe("keeps the file off disk");
  });

  test("matches and contains are different questions, so both can be given", async () => {
    // The revert names `cache the lookup` in its message too, so asking both
    // filters is the message filter. `two` alone would not remove it, and
    // `cache the lookup` alone would not reach the commit that added the line.
    const report = await call(await repo(), {
      path: "a.txt",
      contains: "keeps the file",
      matches: "two",
    });

    expect(report.commits.map((one) => one.subject)).toEqual(["cache the lookup"]);
  });

  test("bodies says whether the history can answer why at all", async () => {
    const withBody = await call(await repo(), { path: "a.txt" });
    expect(withBody.bodies).toBeGreaterThan(0);

    const root = await repo();
    await Bun.write(`${root}/b.txt`, "x\n");
    await git(root, ["add", "."]);
    await git(root, ["commit", "-qm", "subject only"]);

    const bare = await call(root, { path: "b.txt" });
    expect(bare.commits).toHaveLength(1);
    expect(bare.bodies).toBe(0);
  });

  test("blame names the commit that last touched that line", async () => {
    const report = await call(await repo(), { path: "a.txt", line: 1 });

    expect(report.blame?.line).toBe(1);
    expect(report.blame?.author).toBe("Dev One");
  });

  test("authors are listed and the date span has an order", async () => {
    const report = await call(await repo(), { path: "a.txt" });

    expect(report.authors).toEqual(["Dev One"]);
    // Three commits made seconds apart can share a timestamp, so the assertion
    // is the ordering the fields claim, not a strict inequality.
    expect(Date.parse(report.last!)).toBeGreaterThanOrEqual(Date.parse(report.first!));
    expect(report.commits[0]?.date).toBe(report.last);
  });

  test("long commit bodies truncate at 2000 chars by default and honor maxBodyChars", async () => {
    const root = await repo();
    const exactBody = "x".repeat(2000);
    const overBody = "y".repeat(2050);

    await Bun.write(`${root}/long.txt`, "1\n");
    await git(root, ["add", "long.txt"]);
    await git(root, ["commit", "-q", "-m", "initial long", "-m", overBody]);

    await Bun.write(`${root}/long.txt`, "2\n");
    await git(root, ["commit", "-qam", "exact boundary", "-m", exactBody]);

    const defaults = await call(root, { path: "long.txt" });
    expect(defaults.commits[0]?.body).toBe(exactBody);
    expect(defaults.commits[1]?.body).toBe(`${"y".repeat(2000)}… [truncated]`);
    expect(defaults.introducedBy?.body).toBe(`${"y".repeat(2000)}… [truncated]`);
    expect(defaults.bodies).toBe(2);

    const custom = await call(root, { path: "long.txt", maxBodyChars: 12 });
    expect(custom.commits[0]?.body).toBe(`${"x".repeat(12)}… [truncated]`);
    expect(custom.commits[1]?.body).toBe(`${"y".repeat(12)}… [truncated]`);

    const zero = await call(root, { path: "long.txt", maxBodyChars: 0 });
    expect(zero.commits[0]?.body).toBe("… [truncated]");
    expect(zero.bodies).toBe(2);
  });

  test("header-only scan computes ownership, first timestamp, and 90-day churn warning", async () => {
    const root = await repo();
    const oldDate = "2025-01-01T00:00:00Z";
    const recentDate = new Date().toISOString();

    await Bun.write(`${root}/churn.txt`, "v1\n");
    await git(root, ["add", "churn.txt"]);
    await git(root, [
      "-c",
      `user.name=Ada Lovelace`,
      "commit",
      "-q",
      "--date",
      oldDate,
      "-m",
      "ancient commit",
      "-m",
      "body ignored during total scan",
    ]);

    await Bun.write(`${root}/churn.txt`, "v2\n");
    await git(root, ["commit", "-qam", "recent commit", "--date", recentDate]);

    const report = (await call(root, { path: "churn.txt", limit: 1 })) as Report & {
      ownership?: {
        commits: number;
        authors: number;
        major: { author: string; commits: number; share: number };
        minor: number;
      };
    };

    expect(report.authors).toEqual(["Dev One"]);
    expect(report.ownership).toEqual({
      commits: 2,
      authors: 2,
      major: { author: "Ada Lovelace", commits: 1, share: 0.5 },
      minor: 0,
    });
    expect(report.first).toBe(oldDate);
    expect(report.problems).toContain("1 of the last 2 commits to this file are under 90 days old");
  });
});

describe("what it cannot read", () => {
  test("a path the repository does not have is a problem, not a throw", async () => {
    const root = await repo();
    const report = await call(root, { path: "nope.txt" });

    expect(report.found).toBe(false);
    expect(report.commits).toEqual([]);
    expect(report.problems).toContain("nope.txt is not in the repository");
  });

  test("an untracked file is reported as untracked, which is a different fact", async () => {
    const root = await repo();
    await Bun.write(`${root}/scratch.txt`, "loose\n");

    const report = await call(root, { path: "scratch.txt" });
    expect(report.problems).toContain(
      "scratch.txt exists but git does not track it, so it has no history",
    );
  });
});

describe("a failed read is not an empty history", () => {
  const REAL_GIT = Bun.which("git") ?? "git";
  const READ = Bun.fileURLToPath(
    new URL("../../tools/definitions/history/read.ts", import.meta.url),
  );
  const PROCESS = Bun.fileURLToPath(new URL("../../tools/process.ts", import.meta.url));

  // Bun gives a `Bun.spawn` child the environment it started with unless `env` is
  // passed, so a PATH shim set here never reaches the reader. The read runs in a
  // fresh Bun process, where the shim sits on PATH from startup.
  const shim = async (script: string): Promise<string> => {
    const dir = `${TMP}/spectre-history-shim-${process.pid}-${seq++}`;
    roots.push(dir);
    await Bun.write(`${dir}/git`, script);
    await Bun.spawn(["chmod", "+x", `${dir}/git`]).exited;
    return dir;
  };

  const readIn = async (
    dir: string,
    root: string,
    input: Record<string, unknown>,
  ): Promise<{ found: boolean; commits: number; problems: ReadonlyArray<string> }> => {
    const script = `const { history } = await import(${JSON.stringify(READ)});
const { Effect } = await import("effect");
const { Process } = await import(${JSON.stringify(PROCESS)});
const report = await Effect.runPromise(history(${JSON.stringify(root)}, ${JSON.stringify(input)}).pipe(Effect.provide(Process.layer)));
console.log(JSON.stringify({ found: report.found, commits: report.commits.length, problems: report.problems }));`;
    const proc = Bun.spawn([process.execPath, "-e", script], {
      cwd: root,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}` },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`shimmed read exited ${code}: ${err}`);
    return JSON.parse(out) as { found: boolean; commits: number; problems: ReadonlyArray<string> };
  };

  test("a failed git log is a problem while the path stays found", async () => {
    const root = await repo();
    const dir = await shim(`#!/bin/sh
if [ "$1" = "log" ]; then
  echo "fatal: shimmed log failure" >&2
  exit 1
fi
exec "${REAL_GIT}" "$@"
`);

    const report = await readIn(dir, root, { path: "a.txt" });
    expect(report.found).toBe(true);
    expect(report.commits).toBe(0);
    expect(report.problems.join("\n")).toContain("the commit log could not be read");
    expect(report.problems.join("\n")).toContain("fatal: shimmed log failure");
  });

  test("a successful read with no commits stays an empty list and no problem", async () => {
    const report = await call(await repo(), { path: "a.txt", contains: "zzz-no-such-text" });

    expect(report.found).toBe(true);
    expect(report.commits).toEqual([]);
    expect(report.problems).toBeUndefined();
  });

  test("a fractional limit is refused before git sees it", async () => {
    const root = await repo();
    const calls = `${root}/git-calls.txt`;
    await Bun.write(calls, "");
    const dir = await shim(`#!/bin/sh
if [ "$1" = "log" ]; then
  printf '%s\\n' "$*" >> "${calls}"
fi
exec "${REAL_GIT}" "$@"
`);

    const report = await readIn(dir, root, { path: "a.txt", limit: 2.7 });
    expect(report.found).toBe(true);
    expect(report.commits).toBe(0);
    expect(report.problems.join("\n")).toContain("limit must be a positive integer");
    expect(await Bun.file(calls).text()).toBe("");
  });
});

describe("optionalKey wire boundary", () => {
  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    expect(Schema.decodeUnknownOption(Input)({ path: "a.ts" })._tag).toBe("Some");
    for (const field of ["line", "contains", "matches", "limit", "maxBodyChars"]) {
      expect(Schema.decodeUnknownOption(Input)({ path: "a.ts", [field]: undefined })._tag).toBe(
        "None",
      );
    }
    const encoded = Schema.encodeSync(Input)({ path: "a.ts" }) as Record<string, unknown>;
    for (const field of ["line", "contains", "matches", "limit", "maxBodyChars"]) {
      expect(field in encoded).toBe(false);
    }
    expect(() => Schema.encodeSync(Input)({ path: "a.ts", limit: undefined } as never)).toThrow();
  });

  test("output optionals encode absent and refuse explicit undefined", () => {
    const out = {
      path: "a.ts",
      found: false,
      commits: [],
      reverts: 0,
      authors: [],
      bodies: 0,
    };
    expect(() => Schema.encodeSync(Output)(out as never)).not.toThrow();
    for (const field of ["introducedBy", "blame", "ownership", "first", "last", "problems"]) {
      expect(() => Schema.encodeSync(Output)({ ...out, [field]: undefined } as never)).toThrow();
    }
  });
});

describe("built context wiring", () => {
  test("history serves through the captured stub Process at the bound directory", async () => {
    const root = await repo();
    const seen: Array<{ command: string; args: ReadonlyArray<string>; cwd: string }> = [];
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(true),
      run: (input) => {
        seen.push({ command: input.command, args: input.args, cwd: input.cwd });
        return Effect.succeed({ out: "", err: "not tracked", code: 1 });
      },
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(historyLayer(root).pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const res = await Effect.runPromise(
      historyTool(built).execute({ path: "missing.txt" } as never, context),
    );
    expect(res.output?.found).toBe(false);
    expect(res.output?.problems).toContain("is not in the repository");
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((call) => call.command === "git" && call.cwd === root)).toBe(true);
  });
});

describe("spawn failure shapes", () => {
  const FIELD = "\x1f";
  const RECORD = "\x1e";
  const commitLine = (subject: string, body = "") =>
    ["a".repeat(40), "abc1234", "2026-01-02T03:04:05+00:00", "Dev One", subject, body].join(FIELD) +
    RECORD;
  const porcelain = [
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 1 1 1",
    "author Dev One",
    "author-mail <dev@example.com>",
    "author-time 1767312245",
    "author-tz +0000",
    "summary add a",
    "\toriginal line",
    "",
  ].join("\n");

  const wiringTool = async (fake: FakeSpawn, seen: Array<ProcessCall> = []) => {
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(
            historyLayer("/repo-work").pipe(Layer.provideMerge(stubLayer(fake, seen))),
          );
        }),
      ),
    );
    return historyTool(built);
  };

  test("a spawn failure at the tracked gate names the failure instead of untracked", async () => {
    const fake: FakeSpawn = async () => ({ ran: false, err: "spawn git ENOENT" });
    const tool = await wiringTool(fake);
    const res = await Effect.runPromise(tool.execute({ path: "a.txt" } as never, context));
    expect(res.output?.found).toBe(false);
    expect(res.output?.problems).toContain("git could not be run:");
    expect(res.output?.problems).toContain("spawn git ENOENT");
    expect(res.output?.problems).not.toContain("does not track");
  });

  test("a spawn failure in the main log is a problem while the path stays found", async () => {
    const fake: FakeSpawn = async (_program, args) => {
      if (args[0] === "ls-files") return { ran: true, out: "a.txt\n", err: "", code: 0 };
      if (args.includes("--diff-filter=A"))
        return { ran: true, out: commitLine("add a"), err: "", code: 0 };
      if (args[0] === "log" && args.some((arg) => arg === "--format=%an%x09%aI"))
        return { ran: true, out: "Dev One\t2026-01-02T03:04:05+00:00\n", err: "", code: 0 };
      return { ran: false, err: "spawn git ENOENT" };
    };
    const tool = await wiringTool(fake);
    const res = await Effect.runPromise(tool.execute({ path: "a.txt" } as never, context));
    expect(res.output?.found).toBe(true);
    expect(res.output?.problems ?? "").toContain("the commit log could not be read");
    expect(res.output?.problems ?? "").toContain("spawn git ENOENT");
  });

  test("full path: every spawn runs through the captured stub with cwd recorded", async () => {
    const seen: Array<ProcessCall> = [];
    const fake: FakeSpawn = async (_program, args) => {
      if (args[0] === "ls-files") return { ran: true, out: "a.txt\n", err: "", code: 0 };
      if (args[0] === "blame") return { ran: true, out: porcelain, err: "", code: 0 };
      if (args.some((arg) => arg === "--format=%an%x09%aI"))
        return { ran: true, out: "Dev One\t2026-01-02T03:04:05+00:00\n", err: "", code: 0 };
      return { ran: true, out: commitLine("add a", "the body"), err: "", code: 0 };
    };
    const tool = await wiringTool(fake, seen);
    const res = await Effect.runPromise(tool.execute({ path: "a.txt", line: 1 } as never, context));
    expect(res.output?.found).toBe(true);
    expect(res.output?.commits).toHaveLength(1);
    expect(res.output?.blame?.sha).toBe("a".repeat(40));
    expect(seen.map((call) => call.args[0])).toEqual(["ls-files", "log", "log", "blame", "log"]);
    expect(seen.every((call) => call.command === "git" && call.cwd === "/repo-work")).toBe(true);
    expect(seen.every((call) => call.stdin === undefined)).toBe(true);
  });

  test("a NUL-containing path reads as not in the repository instead of defecting", async () => {
    const root = await repo();
    const res = await Effect.runPromise(toolFor(root).execute({ path: "a\0b" } as never, context));
    expect(res.output?.found).toBe(false);
    expect(res.output?.problems).toContain("git could not be run:");
  });

  test("interrupting a never-returning spawn surfaces as interruption", async () => {
    const fake: FakeSpawn = () => new Promise(() => {});
    const tool = await wiringTool(fake);
    const fiber = await Effect.runPromise(
      Effect.forkDetach(tool.execute({ path: "a.txt" } as never, context)),
    );
    await Effect.runPromise(Fiber.interrupt(fiber));
    const exit = await Effect.runPromise(Fiber.await(fiber));
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  });
});
