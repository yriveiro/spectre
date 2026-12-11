import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { HOST_VERSION } from "#scripts/host-version";

const ROOT = `${import.meta.dir}/../..`;
const SCRIPT = `${ROOT}/scripts/check-docs.ts`;
const DIRECTORY = `${Bun.env.TMPDIR ?? "/tmp"}/spectre-docs-${Bun.randomUUIDv7()}`;
const HOST = `${DIRECTORY}/host`;

const page = (name: string, extra: string): string => `---
feature: ${name}
title: Probe
description: A valid probe page.
status: built
owner: index.ts
opencode: 2.5.1
verified: 2026-12-08
issues: none
---

# Probe

## At a glance

| | |
| --- | --- |
| Status | built |

## 1. Problem

A page needs a problem.

## 2. Mental model

A page needs a model.

## 3. How it integrates with OpenCode

The tool uses \`ctx.tool.transform\`.

## 4. Using it

Call the tool.

## 5. Contract

The tool takes one field.

## 6. Lifecycle

The tool runs during a session.

## 7. Failure modes

A refusal returns a problem.

## 8. Evidence

\`\`\`sh
bun run typecheck
\`\`\`

${extra}

## 9. Gaps and friction

None measured.

## 10. References

No references.
`;

const run = (path: string, repo: string = HOST) =>
  Bun.spawnSync(["bun", "run", SCRIPT, path], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...Bun.env, SPECTRE_OPENCODE_REPO: repo },
  });

beforeAll(async () => {
  await mkdir(HOST, { recursive: true });
  const git = Bun.spawnSync(["git", "init", "-b", "main"], {
    cwd: HOST,
    stdout: "ignore",
    stderr: "pipe",
  });
  if (git.exitCode !== 0) throw new Error(`git init failed: ${git.stderr.toString()}`);
});

afterAll(async () => {
  await rm(DIRECTORY, { recursive: true, force: true });
});

describe("docs.check", () => {
  test("a valid page passes", async () => {
    await mkdir(DIRECTORY, { recursive: true });
    const path = `${DIRECTORY}/valid.md`;
    await Bun.write(path, page("valid", ""));
    const result = run(path);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("pass");
  });

  test("a bare L reference one past EOF fails", async () => {
    const path = `${DIRECTORY}/l-reference.md`;
    await Bun.write(path, page("l-reference", "A bad reference: `index.ts` L999."));
    const result = run(path);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("past EOF");
  });

  test("an unclosed fence fails", async () => {
    const path = `${DIRECTORY}/unclosed.md`;
    await Bun.write(path, page("unclosed", "```sh\nbun run typecheck"));
    const result = run(path);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("never closed");
  });

  test("a missing heading fails", async () => {
    const path = `${DIRECTORY}/missing-heading.md`;
    await Bun.write(path, page("missing-heading", "").replace("## 5. Contract", "## Five"));
    const result = run(path);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("missing heading");
  });

  test("a missing host checkout exits with one actionable line", async () => {
    const path = `${DIRECTORY}/no-host.md`;
    await Bun.write(path, page("no-host", ""));
    const result = run(path, "/nonexistent/host-checkout");
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe("");
    expect(result.stderr.toString().trim()).toBe(
      `docs.check: set SPECTRE_OPENCODE_REPO to an OpenCode v${HOST_VERSION} checkout`,
    );
  });
});
