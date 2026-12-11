import { afterAll, describe, expect, test } from "bun:test";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { update } from "../../commands";
import { pr } from "../../commands/definitions/pr";

const TMP = Bun.env.TMPDIR ?? "/tmp";
const roots: Array<string> = [];

afterAll(async () => {
  for (const dir of roots) await Bun.$`rm -rf ${dir}`.quiet();
});

type Status = "added" | "deleted" | "modified";

type Entry = {
  readonly file: string;
  readonly additions: number;
  readonly deletions: number;
  readonly status: Status;
};

/**
 * The vcs and worktree domains a plugin context carries, with every answer fixed
 * by the test. A call that does not arrive leaves its line missing from `calls`,
 * so the block proves which host read produced each fact.
 */
const fakeHost = (input: {
  readonly directory: string;
  readonly canonical?: string;
  readonly branch?: { readonly current?: string; readonly default?: string };
  readonly base?: {
    readonly name: string;
    readonly ref: string;
    readonly source: "reflog" | "default";
  } | null;
  readonly status?: ReadonlyArray<Entry>;
  readonly worktrees?: ReadonlyArray<{ readonly directory: string }>;
  readonly branchDiff?: ReadonlyArray<Entry>;
  readonly workingDiff?: ReadonlyArray<Entry>;
}) => {
  const calls: Array<string> = [];
  const location = { directory: input.directory };
  const ctx = {
    location: {
      directory: input.directory,
      project: {
        id: "project",
        directory: input.directory,
        canonical: input.canonical ?? input.directory,
      },
    },
    vcs: {
      get: () => {
        calls.push("get");
        return Effect.succeed({ location, data: { branch: input.branch ?? {} } });
      },
      base: () => {
        calls.push("base");
        return Effect.succeed({ location, data: input.base ?? null });
      },
      status: () => {
        calls.push("status");
        return Effect.succeed({ location, data: input.status ?? [] });
      },
      diff: (request: { readonly mode: string }) => {
        calls.push(`diff:${request.mode}`);
        return Effect.succeed({
          location,
          data: request.mode === "branch" ? (input.branchDiff ?? []) : (input.workingDiff ?? []),
        });
      },
    },
    worktree: {
      list: () => {
        calls.push("worktrees");
        return Effect.succeed(input.worktrees ?? [{ directory: input.directory }]);
      },
    },
  };
  return { ctx, calls };
};

const capture = async (typed: string, directory?: string, host?: ReturnType<typeof fakeHost>) => {
  const seen: Array<{
    text: string;
    sessionID: string;
    skills?: ReadonlyArray<{ readonly id: string }>;
  }> = [];
  const ctx = {
    ...(host === undefined ? {} : host.ctx),
    command: {
      transform: (callback: (editor: { add: (definition: unknown) => void }) => void) =>
        Effect.sync(() => callback({ add: () => {} })),
    },
    session: {
      ...(directory === undefined
        ? {}
        : {
            get: () => Effect.succeed({ location: { directory } }),
          }),
      prompt: (input: {
        text: string;
        sessionID: string;
        skills?: ReadonlyArray<{ readonly id: string }>;
      }) =>
        Effect.sync(() => {
          seen.push({ text: input.text, sessionID: input.sessionID, skills: input.skills });
        }),
    },
  };

  const definition = pr(ctx as never);
  await Effect.runPromise(
    definition.execute({
      sessionID: "ses_probe",
      prompt: { text: typed },
      delivery: "async",
    } as never),
  );
  return { seen, definition };
};

const body = join(import.meta.dir, "..", "..", "commands", "definitions", "pr", "prompt.md");
const playbook = join(
  import.meta.dir,
  "..",
  "..",
  "skills",
  "definitions",
  "playbook-opening-a-pr",
  "SKILL.md",
);

describe("the /pr command", () => {
  test("it is named pr, so the palette resolves /pr", async () => {
    const { definition } = await capture("");
    expect(definition.name).toBe("pr");
    expect(definition.description).not.toBe("");
  });

  test("a bare /pr hands the prompt and nothing else", async () => {
    const { seen } = await capture("");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.sessionID).toBe("ses_probe");
    expect(seen[0]?.text).toBe(await Bun.file(body).text());
  });

  test("typed text rides along rather than being dropped", async () => {
    const { seen } = await capture("keep the sharding change out");
    expect(seen[0]?.text.endsWith("The user added: keep the sharding change out")).toBe(true);
    expect(seen[0]?.text.startsWith("Open a pull request")).toBe(true);
  });

  test("whitespace alone is not a user instruction", async () => {
    const { seen } = await capture("   \n  ");
    expect(seen[0]?.text).not.toContain("The user added:");
  });

  test("the prompt delegates PR work to the playbook", async () => {
    const { seen } = await capture("");
    expect(seen[0]?.text).toContain("playbook-opening-a-pr");
    expect(seen[0]?.skills?.map((s) => s.id)).toEqual(["playbook-opening-a-pr"]);
  });

  test("the preflight reads branch, base, status, worktrees and both diffs from the host", async () => {
    const dir = `${TMP}/spectre-cmd-pr-${process.pid}-${Date.now()}`;
    roots.push(dir);
    await Bun.$`mkdir -p ${dir} && git -C ${dir} init -b main`.quiet();
    await Bun.$`git -C ${dir} config user.email t@example.com && git -C ${dir} config user.name T && git -C ${dir} config commit.gpgsign true`.quiet();
    await Bun.$`git -C ${dir} remote add origin git@gitlab.example.com:example/playground.git`.quiet();
    await Bun.write(`${dir}/app.ts`, "export const a = 1;\n");
    await Bun.$`git -C ${dir} add app.ts && git -C ${dir} commit --no-gpg-sign -m "init"`.quiet();

    const host = fakeHost({
      directory: dir,
      branch: { current: "fix-sidecar", default: "main" },
      base: { name: "main", ref: "refs/heads/main", source: "default" },
      status: [{ file: "app.ts", additions: 1, deletions: 0, status: "modified" }],
      branchDiff: [{ file: "src/sidecar.ts", additions: 12, deletions: 3, status: "modified" }],
      workingDiff: [{ file: "app.ts", additions: 1, deletions: 0, status: "modified" }],
    });

    const { seen } = await capture("focus on memory", dir, host);
    const text = seen[0]?.text ?? "";

    expect(text.startsWith("Open a pull request")).toBe(true);
    expect(text).toContain("<pr-preflight>");
    expect(text).toContain(`directory: ${await realpath(dir)}`);
    expect(text).toContain("branch: fix-sidecar");
    expect(text).toContain("main-worktree: true");
    expect(text).toContain("base: main");
    expect(text).toContain("M app.ts");
    expect(text).toContain("src/sidecar.ts | +12 -3");
    expect(text).toContain("app.ts | +1 -0");
    expect(text).toContain("forge: gitlab");
    expect(text).toContain("gpgsign: true");
    expect(text.endsWith("The user added: focus on memory")).toBe(true);
    expect(host.calls).toContain("get");
    expect(host.calls).toContain("base");
    expect(host.calls).toContain("status");
    expect(host.calls).toContain("worktrees");
    expect(host.calls).toContain("diff:branch");
    expect(host.calls).toContain("diff:working");
  });

  test("a linked worktree is not the main-worktree, through the same host reads", async () => {
    const dir = `${TMP}/spectre-cmd-pr-linked-${process.pid}-${Date.now()}`;
    roots.push(dir);
    await Bun.$`mkdir -p ${dir} && git -C ${dir} init -b feat`.quiet();
    await Bun.$`git -C ${dir} config user.email t@example.com && git -C ${dir} config user.name T`.quiet();
    await Bun.write(`${dir}/app.ts`, "export const a = 1;\n");
    await Bun.$`git -C ${dir} add app.ts && git -C ${dir} commit --no-gpg-sign -m "init"`.quiet();

    const host = fakeHost({
      directory: dir,
      canonical: `${dir}-main`,
      branch: { current: "feat", default: "main" },
      base: { name: "main", ref: "refs/heads/main", source: "reflog" },
    });

    const { seen } = await capture("", dir, host);
    const text = seen[0]?.text ?? "";

    expect(text).toContain("main-worktree: false");
    expect(text).toContain("branch: feat");
  });

  test("a preflight with no host branch answer still delivers the prompt without the block", async () => {
    const dir = `${TMP}/spectre-cmd-pr-bare-${process.pid}-${Date.now()}`;
    roots.push(dir);
    await Bun.$`mkdir -p ${dir}`.quiet();

    const { seen } = await capture("", dir);
    const text = seen[0]?.text ?? "";

    expect(text).not.toContain("</pr-preflight>");
    expect(text.startsWith("Open a pull request")).toBe(true);
  });

  test("the playbook routes independent prep before PR composition", async () => {
    const text = await Bun.file(playbook).text();
    const firstPhase = text.match(/^## Phase [A-Z]: (.+)$/m)?.[1];
    const prep = text.indexOf("## Phase D: Parallel preparation");
    const fields = text.indexOf("## Phase E: Title and body");

    expect(firstPhase).toBe("Worktree");
    expect(prep).toBeGreaterThanOrEqual(0);
    expect(fields).toBeGreaterThan(prep);
    expect(text.slice(prep, fields)).toContain("tools.spectre.routing");
    expect(text.slice(prep, fields)).toContain("mechanical");
  });
});

describe("registration", () => {
  test("update adds every definition to the command editor", async () => {
    const added: Array<{ name: string }> = [];
    const ctx = {
      command: {
        transform: (callback: (editor: { add: (definition: { name: string }) => void }) => void) =>
          Effect.sync(() => callback({ add: (definition) => added.push(definition) })),
      },
      session: { prompt: () => Effect.void },
    };

    await Effect.runPromise(Effect.scoped(update(ctx as never)));
    expect(added.map((one) => one.name).toSorted()).toEqual([
      "babysit",
      "brain",
      "drive",
      "effect-align",
      "pr",
      "session-dag",
      "wt",
    ]);
  });
});
