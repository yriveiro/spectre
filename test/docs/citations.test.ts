import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { HOST_VERSION } from "#scripts/host-version";

const ROOT = `${import.meta.dir}/../..`;
const SCRIPT = `${ROOT}/scripts/citations.ts`;
const BASE = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-citations-${Bun.randomUUIDv7()}`;
const REPO = `${BASE}/repo`;

const git = (cwd: string, ...args: Array<string>): string => {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString().trim();
};

const file = (count: number, marks: Record<number, string> = {}): string =>
  `${Array.from({ length: count }, (_, index) => marks[index + 1] ?? `export const line${index + 1} = ${index + 1};`).join("\n")}\n`;

const write = (path: string, body: string): Promise<number> => Bun.write(`${REPO}/${path}`, body);

const run = (args: Array<string>) =>
  Bun.spawnSync(["bun", "run", SCRIPT, ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });

const page = (directory: string, name: string, body: string): Promise<number> =>
  Bun.write(`${BASE}/${directory}/${name}`, `# Probe\n\n${body}\n`);

const writeLock = (directory: string, tag: string, root?: string): string => {
  const lock = `${BASE}/${directory}/${directory}.lock.json`;
  const args = [
    "--write",
    "--accept",
    "--dir",
    `${BASE}/${directory}`,
    "--lock",
    lock,
    "--repo",
    REPO,
    "--tag",
    tag,
  ];
  if (root !== undefined) args.push("--root", root);
  const result = run(args);
  expect(result.exitCode).toBe(0);
  return lock;
};

const verify = (directory: string, lock: string, tag: string, root?: string) => {
  const args = ["--dir", `${BASE}/${directory}`, "--lock", lock, "--repo", REPO, "--tag", tag];
  if (root !== undefined) args.push("--root", root);
  return run(args);
};

const relabel = async (lock: string, tag: string): Promise<void> => {
  const parsed = (await Bun.file(lock).json()) as {
    entries: Record<string, string>;
  };
  await Bun.write(lock, `${JSON.stringify({ tag, entries: parsed.entries }, null, 2)}\n`);
};

beforeAll(async () => {
  await mkdir(REPO, { recursive: true });
  git(REPO, "init", "-b", "main");
  git(REPO, "config", "user.name", "Citations Probe");
  git(REPO, "config", "user.email", "probe@example.com");
  git(REPO, "config", "commit.gpgsign", "false");
  git(REPO, "config", "tag.gpgsign", "false");

  await write(
    "packages/core/src/a.ts",
    file(60, { 20: 'export const alpha = "cited";', 21: 'export const omega = "cited";' }),
  );
  await write(
    "packages/core/src/b.ts",
    file(30, { 10: 'export const beta = "old";', 11: 'export const gamma = "old";' }),
  );
  await write("packages/core/src/codemode/tool.ts", file(1302));
  git(REPO, "add", "-A");
  git(REPO, "commit", "-m", "v1");
  git(REPO, "tag", "v1");

  await write(
    "packages/core/src/a.ts",
    file(63, { 23: 'export const alpha = "cited";', 24: 'export const omega = "cited";' }),
  );
  await write(
    "packages/core/src/b.ts",
    file(30, { 10: 'export const beta = "new";', 11: 'export const gamma = "new";' }),
  );
  await write("packages/core/src/d.ts", file(20));
  await write(
    "packages/core/src/codemode/tool.ts",
    file(1400, { 1392: "export function qualifiedName(registration: Info) {" }),
  );
  git(REPO, "add", "-A");
  git(REPO, "commit", "-m", "v2");
  git(REPO, "tag", "v2");
});

afterAll(async () => {
  await rm(BASE, { recursive: true, force: true });
});

describe("docs.citations", () => {
  test("a same-bytes citation passes", async () => {
    await mkdir(`${BASE}/same`, { recursive: true });
    await page("same", "same.md", "See `packages/core/src/a.ts:20-21`.");
    const lock = writeLock("same", "v1");
    const result = verify("same", lock, "v1");
    expect(result.exitCode).toBe(0);
  });

  test("a moved citation fails with moved to <path>:<line>", async () => {
    await mkdir(`${BASE}/moved`, { recursive: true });
    await page("moved", "moved.md", "See `packages/core/src/a.ts:20-21`.");
    const lock = writeLock("moved", "v1");
    await relabel(lock, "v2");
    const result = verify("moved", lock, "v2");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("moved to packages/core/src/a.ts:23");
  });

  test("a changed citation fails", async () => {
    await mkdir(`${BASE}/changed`, { recursive: true });
    await page("changed", "changed.md", "See `packages/core/src/b.ts:10-11`.");
    const lock = writeLock("changed", "v1");
    await relabel(lock, "v2");
    const result = verify("changed", lock, "v2");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("changed");
  });

  test("an unrecorded citation fails", async () => {
    await mkdir(`${BASE}/unrecorded`, { recursive: true });
    await page("unrecorded", "unrecorded.md", "See `packages/core/src/b.ts:20-21`.");
    const lock = `${BASE}/unrecorded/unrecorded.lock.json`;
    await Bun.write(lock, `${JSON.stringify({ tag: "v1", entries: {} }, null, 2)}\n`);
    const result = verify("unrecorded", lock, "v1");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("unrecorded");
  });

  test("a missing citation fails", async () => {
    await mkdir(`${BASE}/missing`, { recursive: true });
    await page("missing", "missing.md", "See `packages/core/src/d.ts:5`.");
    const lock = `${BASE}/missing/missing.lock.json`;
    await Bun.write(
      lock,
      `${JSON.stringify({ tag: "v1", entries: { "missing.md|packages/core/src/d.ts:5": "0".repeat(64) } }, null, 2)}\n`,
    );
    const result = verify("missing", lock, "v1");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("missing");
  });

  test("a stale lock tag fails", async () => {
    await mkdir(`${BASE}/stale`, { recursive: true });
    await page("stale", "stale.md", "See `packages/core/src/a.ts:20-21`.");
    const lock = writeLock("stale", "v1");
    const result = verify("stale", lock, "v2");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("stale");
    expect(result.stderr.toString()).toContain("moved to packages/core/src/a.ts:23");
  });

  test("--write without --accept exits non-zero and leaves the lock byte-identical", async () => {
    await mkdir(`${BASE}/write`, { recursive: true });
    await page("write", "write.md", "See `packages/core/src/a.ts:20-21`.");
    const lock = writeLock("write", "v1");
    const before = await Bun.file(lock).text();
    const result = run([
      "--write",
      "--dir",
      `${BASE}/write`,
      "--lock",
      lock,
      "--repo",
      REPO,
      "--tag",
      "v2",
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(await Bun.file(lock).text()).toBe(before);
  });

  test("a citation past EOF at the old tag passes once the lock records the pin", async () => {
    await mkdir(`${BASE}/probe`, { recursive: true });
    await page("probe", "probe.md", "See `packages/core/src/codemode/tool.ts:1392`.");
    const lock = writeLock("probe", "v2");
    const result = verify("probe", lock, "v2");
    expect(result.exitCode).toBe(0);

    const refused = run([
      "--write",
      "--accept",
      "--dir",
      `${BASE}/probe`,
      "--lock",
      `${BASE}/probe/v1.json`,
      "--repo",
      REPO,
      "--tag",
      "v1",
    ]);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr.toString()).toContain("missing");
  });

  test("a reversed range is refused, not recorded or passed", async () => {
    await mkdir(`${BASE}/reversed`, { recursive: true });
    await page("reversed", "reversed.md", "See `packages/core/src/a.ts:21-20`.");
    const lock = `${BASE}/reversed/reversed.lock.json`;
    const write = run([
      "--write",
      "--accept",
      "--dir",
      `${BASE}/reversed`,
      "--lock",
      lock,
      "--repo",
      REPO,
      "--tag",
      "v2",
    ]);
    expect(write.exitCode).toBe(1);
    expect(write.stderr.toString()).toContain("invalid range");
    expect(await Bun.file(lock).exists()).toBe(false);

    const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    await Bun.write(
      lock,
      `${JSON.stringify(
        {
          tag: "v2",
          entries: { "reversed.md|packages/core/src/a.ts:21-20": empty },
        },
        null,
        2,
      )}\n`,
    );
    const result = verify("reversed", lock, "v2");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("invalid range");
  });

  test("a missing host checkout exits with one actionable line", async () => {
    await mkdir(`${BASE}/no-host`, { recursive: true });
    await page("no-host", "no-host.md", "See `packages/core/src/a.ts:20-21`.");
    const result = Bun.spawnSync(
      ["bun", "run", SCRIPT, "--dir", `${BASE}/no-host`, "--lock", `${BASE}/no-host.lock.json`],
      {
        cwd: ROOT,
        stdout: "pipe",
        stderr: "pipe",
        env: { ...Bun.env, SPECTRE_OPENCODE_REPO: "/nonexistent/host-checkout" },
      },
    );
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe("");
    expect(result.stderr.toString().trim()).toBe(
      `docs citations: set SPECTRE_OPENCODE_REPO to an OpenCode v${HOST_VERSION} checkout`,
    );
  });

  test("a local citation passes against the working tree", async () => {
    await mkdir(`${BASE}/local-same`, { recursive: true });
    await write(
      "skills/local-same.ts",
      file(30, { 10: 'export const same = "a";', 11: 'export const same2 = "b";' }),
    );
    await page("local-same", "local-same.md", "See `skills/local-same.ts:10-11`.");
    const lock = writeLock("local-same", "v1", REPO);
    const result = verify("local-same", lock, "v1", REPO);
    expect(result.exitCode).toBe(0);
  });

  test("a local citation reports moved when the working tree shifts", async () => {
    await mkdir(`${BASE}/local-moved`, { recursive: true });
    await write(
      "skills/local-moved.ts",
      file(30, { 10: 'export const moved = "a";', 11: 'export const moved2 = "b";' }),
    );
    await page("local-moved", "local-moved.md", "See `skills/local-moved.ts:10-11`.");
    const lock = writeLock("local-moved", "v1", REPO);

    await write(
      "skills/local-moved.ts",
      file(32, { 12: 'export const moved = "a";', 13: 'export const moved2 = "b";' }),
    );
    const result = verify("local-moved", lock, "v1", REPO);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("moved to skills/local-moved.ts:12");
  });

  test("a local citation reports changed when the block bytes differ", async () => {
    await mkdir(`${BASE}/local-changed`, { recursive: true });
    await write(
      "skills/local-changed.ts",
      file(30, { 10: 'export const changed = "old";', 11: 'export const next = "old";' }),
    );
    await page("local-changed", "local-changed.md", "See `skills/local-changed.ts:10-11`.");
    const lock = writeLock("local-changed", "v1", REPO);

    await write(
      "skills/local-changed.ts",
      file(30, { 10: 'export const changed = "new";', 11: 'export const next = "new";' }),
    );
    const result = verify("local-changed", lock, "v1", REPO);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("changed");
  });

  test("a local citation with no local row is unrecorded even under entries", async () => {
    await mkdir(`${BASE}/local-unrecorded`, { recursive: true });
    await write("skills/local-unrecorded.ts", file(20));
    await page("local-unrecorded", "local-unrecorded.md", "See `skills/local-unrecorded.ts:10`.");
    const lock = `${BASE}/local-unrecorded/local-unrecorded.lock.json`;
    await Bun.write(
      lock,
      `${JSON.stringify(
        {
          tag: "v1",
          entries: { "local-unrecorded.md|skills/local-unrecorded.ts:10-10": "0".repeat(64) },
          local: {},
        },
        null,
        2,
      )}\n`,
    );
    const result = verify("local-unrecorded", lock, "v1", REPO);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("unrecorded");
  });

  test("a local citation whose file is absent is missing", async () => {
    await mkdir(`${BASE}/local-missing`, { recursive: true });
    await page("local-missing", "local-missing.md", "See `skills/local-absent.ts:5`.");
    const lock = `${BASE}/local-missing/local-missing.lock.json`;
    await Bun.write(
      lock,
      `${JSON.stringify(
        {
          tag: "v1",
          entries: {},
          local: { "local-missing.md|skills/local-absent.ts:5-5": "0".repeat(64) },
        },
        null,
        2,
      )}\n`,
    );
    const result = verify("local-missing", lock, "v1", REPO);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("missing");
  });
});
