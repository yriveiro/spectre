import { afterAll, describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { pr, prAppLayer, prLayer } from "#tools/definitions/pr";
import {
  branchOk,
  commitChanges,
  type Facts,
  needsPush,
  push,
  type Run,
  read,
  sshRemoteHost,
  write,
} from "#tools/definitions/pr/read";
import { Process, SpawnError } from "#tools/process";
import { Pr } from "../../tools/definitions/pr/service";
import { allowPermission } from "../permission";

type FakeSpawn = (program: string, args: ReadonlyArray<string>, stdin?: string) => Promise<Run>;

const stubProcess = (fake: FakeSpawn, available = true) =>
  Layer.succeed(Process)({
    available: () => Effect.succeed(available),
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

const ask = <A>(program: Effect.Effect<A, never, Process>, fake: FakeSpawn, available = true) =>
  Effect.runPromise(program.pipe(Effect.provide(stubProcess(fake, available))));

const askReal = <A>(program: Effect.Effect<A, never, Process>) =>
  Effect.runPromise(program.pipe(Effect.provide(Process.layer)));

const facts = (over: Partial<Extract<Facts, { readonly ok: true }>> = {}) => ({
  ok: true as const,
  branch: "compose-pr",
  base: "main",
  ahead: 0,
  ...over,
});

describe("what the remote holds decides whether a push happens", () => {
  test("no upstream means the remote holds nothing, so push", () => {
    expect(needsPush(facts())).toBe(true);
  });

  test("the remote holding every commit means no push", () => {
    expect(needsPush(facts({ upstream: "origin", ahead: 0 }))).toBe(false);
  });

  test("commits the remote lacks mean push", () => {
    expect(needsPush(facts({ upstream: "origin", ahead: 2 }))).toBe(true);
  });

  test("a comparison that failed is NaN, which is neither zero nor a count, so push", () => {
    expect(needsPush(facts({ upstream: "origin", ahead: Number.NaN }))).toBe(true);
    expect(Number.isNaN(facts({ upstream: "origin", ahead: Number.NaN }).ahead)).toBe(true);
  });
});

describe("a branch name reaches an argv slot", () => {
  test("an ordinary name is accepted", () => {
    expect(branchOk("compose-pr")).toBe(true);
    expect(branchOk("feature/one-two")).toBe(true);
  });

  test("a leading dash reads as a flag to git and gh, so it is refused", () => {
    expect(branchOk("--repo")).toBe(false);
    expect(branchOk("-x")).toBe(false);
  });

  test("traversal and a traversal run are refused", () => {
    expect(branchOk("..")).toBe(false);
    expect(branchOk("a..b")).toBe(false);
  });

  test("an empty name is refused", () => {
    expect(branchOk("")).toBe(false);
  });
});

describe("SSH remote fallback and REST PR updates", () => {
  test("sshRemoteHost extracts host and rewrite prefix for SCP and ssh:// remotes only", () => {
    expect(sshRemoteHost("user@git.example.com:example/core.git")).toEqual({
      host: "git.example.com",
      prefix: "user@git.example.com:",
    });
    expect(sshRemoteHost("git@github.com:yriveiro/spectre.git")).toEqual({
      host: "github.com",
      prefix: "git@github.com:",
    });
    expect(sshRemoteHost("ssh://git@github.com/yriveiro/spectre.git")).toEqual({
      host: "github.com",
      prefix: "ssh://git@github.com/",
    });
    expect(sshRemoteHost("https://github.com/yriveiro/spectre.git")).toBeUndefined();
  });

  test("push retries over gh HTTPS credentials when ED25519-SK SSH signing fails", async () => {
    const calls: Array<{ program: string; args: ReadonlyArray<string> }> = [];
    const fake: FakeSpawn = async (program, args) => {
      calls.push({ program, args });
      if (program === "git" && args[0] === "push") {
        return {
          ran: true,
          out: "",
          err: 'sign_and_send_pubkey: signing failed for ED25519-SK "/Users/x/.ssh/id_ed25519_sk": invalid format\nuser@git.example.com: Permission denied (publickey).',
          code: 128,
        };
      }
      if (program === "git" && args[0] === "remote") {
        return {
          ran: true,
          out: "user@git.example.com:example/core.git",
          err: "",
          code: 0,
        };
      }
      if (program === "gh" && args[0] === "auth") {
        return { ran: true, out: "Logged in to git.example.com", err: "", code: 0 };
      }
      if (program === "git" && args[0] === "-c") {
        return { ran: true, out: "Everything up-to-date", err: "", code: 0 };
      }
      return { ran: false, err: "unexpected call" };
    };

    const res = await ask(push("/repo", facts({ branch: "fix-tier" })), fake);
    expect(res).toEqual({ pushed: true, problems: "" });
    expect(calls.find((c) => c.program === "git" && c.args[0] === "-c")?.args).toEqual([
      "-c",
      "url.https://git.example.com/.insteadOf=user@git.example.com:",
      "-c",
      "credential.https://git.example.com.helper=!gh auth git-credential",
      "push",
      "--set-upstream",
      "origin",
      "HEAD:refs/heads/fix-tier",
    ]);
  });

  test("updating an open PR uses gh api REST PATCH with stdin JSON rather than gh pr edit", async () => {
    const calls: Array<{ program: string; args: ReadonlyArray<string>; stdin?: string }> = [];
    let updated = false;
    const draft = { title: "fix(pr): update via rest", body: "Literal `{owner}/{repo}` stays." };
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ program, args, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view") {
        return {
          ran: true,
          out: JSON.stringify({
            number: 124,
            url: "https://github.com/yriveiro/spectre/pull/124",
            title: updated ? draft.title : "old title",
            body: updated ? draft.body : "old body",
            isDraft: false,
          }),
          err: "",
          code: 0,
        };
      }
      if (program === "gh" && args[0] === "api") {
        updated = true;
        return { ran: true, out: "{}", err: "", code: 0 };
      }
      return { ran: false, err: "unexpected" };
    };

    const res = await ask(
      write("/repo", draft, "main", {
        kind: "open",
        number: 124,
        title: "old title",
        body: "old body",
      }),
      fake,
    );
    expect(res).toEqual({
      ok: true,
      number: 124,
      url: "https://github.com/yriveiro/spectre/pull/124",
      draft: false,
      changed: true,
      problems: "",
    });
    const patchCall = calls.find((c) => c.args[0] === "api");
    expect(patchCall?.args).toEqual([
      "api",
      "repos/{owner}/{repo}/pulls/124",
      "-X",
      "PATCH",
      "--input",
      "-",
    ]);
    expect(JSON.parse(patchCall?.stdin ?? "{}")).toEqual({
      title: draft.title,
      body: draft.body,
      base: "main",
    });
  });

  test("a composed closing line reaches the PATCH and a second call converges", async () => {
    const draft = {
      title: "fix(pr): close the linked issue on merge",
      body: [
        "## Summary",
        "",
        "A hand-added closing line did not survive the next run.",
        "",
        "## Closes",
        "",
        "Fixes #255",
        "",
        "## Merge Gate",
        "",
        "- [ ] Explicit direct user approval is recorded.",
      ].join("\n"),
    };
    const calls: Array<{ program: string; args: ReadonlyArray<string>; stdin?: string }> = [];
    let live = { title: "old title", body: "old body" };
    const fake: FakeSpawn = async (program, args, stdin) => {
      calls.push({ program, args, stdin });
      if (program === "gh" && args[0] === "pr" && args[1] === "view") {
        return {
          ran: true,
          out: JSON.stringify({
            number: 257,
            url: "https://github.com/yriveiro/spectre/pull/257",
            title: live.title,
            body: live.body,
            isDraft: false,
          }),
          err: "",
          code: 0,
        };
      }
      if (program === "gh" && args[0] === "api") {
        const payload = JSON.parse(stdin ?? "{}") as { title: string; body: string };
        live = { title: payload.title, body: payload.body };
        return { ran: true, out: "{}", err: "", code: 0 };
      }
      return { ran: false, err: "unexpected" };
    };

    const first = await ask(
      write("/repo", draft, "main", {
        kind: "open",
        number: 257,
        title: "old title",
        body: "old body",
      }),
      fake,
    );
    expect(first).toEqual({
      ok: true,
      number: 257,
      url: "https://github.com/yriveiro/spectre/pull/257",
      draft: false,
      changed: true,
      problems: "",
    });
    const patch = calls.find((c) => c.args[0] === "api");
    expect(JSON.parse(patch?.stdin ?? "{}").body).toContain("## Closes\n\nFixes #255");
    expect(JSON.parse(patch?.stdin ?? "{}").base).toBe("main");

    const second = await ask(
      write("/repo", draft, "main", {
        kind: "open",
        number: 257,
        title: draft.title,
        body: draft.body,
      }),
      fake,
    );
    expect(second).toEqual({
      ok: true,
      number: 257,
      url: "https://github.com/yriveiro/spectre/pull/257",
      draft: false,
      changed: false,
      problems: "",
    });
    expect(calls.filter((c) => c.args[0] === "api").length).toBe(1);
  });
});

const TMP = Bun.env.TMPDIR ?? "/tmp";
const scratchDirs: Array<string> = [];

afterAll(async () => {
  for (const dir of scratchDirs) await Bun.$`rm -rf ${dir}`.quiet();
});

describe("convergent commit staging and session directory resolution", () => {
  test("commitChanges stages only named files and converges on retry", async () => {
    const dir = `${TMP}/spectre-pr-commit-${process.pid}-${Date.now()}`;
    scratchDirs.push(dir);
    await Bun.$`mkdir -p ${dir} && git -C ${dir} init -b main`.quiet();
    await Bun.$`git -C ${dir} config user.email test@example.com && git -C ${dir} config user.name Test && git -C ${dir} config commit.gpgsign false`.quiet();
    await Bun.write(`${dir}/tracked.txt`, "one\n");
    await Bun.$`git -C ${dir} add tracked.txt && git -C ${dir} commit -m "initial"`.quiet();
    await Bun.$`git -C ${dir} switch -c feat-x`.quiet();

    await Bun.write(`${dir}/tracked.txt`, "two\n");
    await Bun.write(`${dir}/spectre.json`, '{"untracked":true}\n');

    const msg = [
      "feat(pr): stage named files only",
      "",
      "# Description",
      "Stage only the explicit commit file list and leave untracked files untouched.",
      "",
      "# Changes",
      "- update tracked.txt",
    ].join("\n");

    const first = await askReal(commitChanges(dir, msg, ["tracked.txt"]));
    expect(first).toEqual({ ok: true, committed: true });

    const untracked = (await Bun.$`git -C ${dir} status --porcelain`.text()).trim();
    expect(untracked).toBe("?? spectre.json");

    const second = await askReal(commitChanges(dir, msg, ["tracked.txt"]));
    expect(second).toEqual({ ok: true, committed: false });
  });

  test("pr tool resolves the moved session directory rather than boot ctx.location.directory", async () => {
    const moved = `${TMP}/spectre-pr-moved-${process.pid}-${Date.now()}`;
    scratchDirs.push(moved);
    await Bun.write(`${moved}/not-a-git-repo.txt`, "hello\n");

    const calls: Array<{ program: string; args: ReadonlyArray<string> }> = [];
    const ctx = {
      permission: allowPermission(),
      location: { directory: "/boot-directory-should-not-be-used" },
      session: {
        get: () => Effect.succeed({ location: { directory: moved } }),
      },
    } as never;
    const stub = stubProcess(async (program, args) => {
      calls.push({ program, args });
      return { ran: true, out: "", err: "fatal: not a git repository", code: 128 };
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(prLayer(ctx).pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const tool = pr(ctx, built);

    const res = await Effect.runPromise(
      tool.execute(
        {
          type: "fix",
          scope: "pr",
          subject: "read active session directory",
          summary: "Boot location stayed on main after session_move ran.",
          review: "Does the error name the moved session directory?",
          scopeItems: ["tools/definitions/pr/index.ts"],
          validation: [
            { check: "bun test test/pr", result: "pass" },
            { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
            { check: "ripwire . --affected=tools/definitions/pr/index.ts", result: "tests=2" },
          ],
          risk: "Reads session directory first. Revert restores boot directory.",
        },
        {
          sessionID: "ses_moved",
          agent: "spectre",
          messageID: "msg_1",
          id: "call_1",
          progress: () => Effect.void,
        } as never,
      ),
    );

    const out = res.output;
    expect(out?.status).toBe("failed");
    if (out?.status === "failed") {
      expect(out.problems).toContain(moved);
      expect(out.problems).not.toContain("/boot-directory-should-not-be-used");
    }
    expect(calls[0]?.program).toBe("git");
    expect(calls[0]?.args[0]).toBe("rev-parse");
  });

  test("read refuses before any spawn when gh is not available", async () => {
    const calls: Array<string> = [];
    const fake: FakeSpawn = async (program) => {
      calls.push(program);
      return { ran: true, out: "", err: "", code: 0 };
    };
    const res = await ask(read("/repo"), fake, false);
    expect(res).toEqual({ ok: false, problems: "`gh` is not on PATH" });
    expect(calls).toHaveLength(0);
  });

  test("work answers a failed result for a malformed recorded payload instead of defecting", async () => {
    const ctx = { location: { directory: "/repo" } } as never;
    const out = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const built = yield* Layer.build(prAppLayer(ctx));
          return yield* Effect.gen(function* () {
            const svc = yield* Pr;
            return yield* svc.work({ bogus: true });
          }).pipe(Effect.provideContext(built));
        }),
      ),
    );
    expect(out.status).toBe("failed");
    if (out.status === "failed") {
      expect(out.problems).toContain("the recorded job input could not be read");
      expect(out.pushed).toBe(false);
    }
  });
});
