import { afterEach, describe, expect, test } from "bun:test";
import { Session } from "@opencode/schema/session";
import { Effect, Exit } from "effect";
import { ripwire } from "../../tools/definitions/search";
import { envOf } from "../../tools/definitions/search/apply";
import { CONTRACT, END_OF_WORK, landRefusal } from "../../tools/definitions/search/contract";
import {
  contextRule,
  decide,
  type Health,
  type Memory,
  SPECTRE_DELETE_REFUSAL,
  shellParse,
} from "../../tools/definitions/search/policy";
import { shellAsk } from "../../tools/definitions/search/signals";
import { memoriesOf } from "../../tools/definitions/search/state";
import {
  captureGuard,
  cleanupDirs,
  hostContext,
  makeBin,
  PROJECT,
  READY_BIN,
  readingContext,
  tempDir,
  toolContext,
  toolEvent,
  withBinary,
} from "./host";

/**
 * The landing gate: one refusal for a landing command after edits, until
 * a fresh check covers the last mutation. A doc-only tree, a spent gate and a
 * fully measured tree pass.
 */

const ready: Health = { kind: "ready", binary: "/bin/ripwire", version: "0.7.2" };
const absent: Health = { kind: "absent", why: "ripwire is not on PATH" };

const held = (overrides?: Partial<Memory>): Memory => ({
  search: true,
  touched: 0,
  asked: new Map(),
  reads: 0,
  edited: new Set(),
  editedCode: new Set(),
  mutation: 0,
  measured: { coversSession: false },
  spent: new Set(),
  subagents: 0,
  spawns: 0,
  packed: 0,
  ...overrides,
});

const decideShell = (command: string, overrides?: Partial<Memory>, health: Health = ready) => {
  const ask = shellAsk({ command });
  if (ask === undefined) throw new Error("expected shell ask");
  return decide(ask, held(overrides), envOf(health));
};

describe("the landing command set", () => {
  const landings = [
    "git commit -m land",
    "git push",
    "git push --force-with-lease origin main",
    "gh pr create --title x --body y",
    "git merge feature",
    "git rebase --continue",
    "git add . && git commit -m land",
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=commit.gpgsign GIT_CONFIG_VALUE_0=false git commit -m land",
    'GIT_AUTHOR_NAME="Yago Riveiro" git commit -m land',
    "cd /tmp/repo && git push origin HEAD",
    "bun test && gh pr create --title x --body y",
    "echo land | git commit -F -",
    "true || git push",
    "git -C /tmp/repo commit -m land",
  ];

  for (const command of landings) {
    test(`${command} is a landing`, () => {
      expect(shellParse(command).kind).toBe("landing");
    });
  }

  test("git archaeology, quoted landing text, and a prefixed merge are not landings", () => {
    expect(shellParse("git status").kind).toBe("other");
    expect(shellParse("git merge-base main HEAD").kind).toBe("other");
    expect(shellParse("git commit-tree HEAD").kind).toBe("other");
    expect(shellParse('echo "git commit -m fake && git push"').kind).toBe("other");
  });

  test("recursive rm targeting .spectre or .spectre/brain is destructive and always refused", () => {
    for (const command of [
      "rm -rf .spectre",
      "rm -fr .spectre/brain",
      "cd repo && rm -r ./.spectre/",
      "FOO=1 rm --recursive /work/.spectre/brain",
    ]) {
      expect(shellParse(command).kind).toBe("destructive");
      const verdictReady = decideShell(command).verdict;
      const verdictAbsent = decideShell(command, undefined, absent).verdict;
      expect(verdictReady).toEqual({
        kind: "refuse",
        gate: "spectre",
        message: SPECTRE_DELETE_REFUSAL,
      });
      expect(verdictAbsent).toEqual(verdictReady);
    }
    expect(shellParse("rm .spectre/run.md").kind).toBe("other");
    expect(shellParse('echo "rm -rf .spectre"').kind).toBe("other");
  });
});

describe("decide, the context row above the landing", () => {
  const decideContext = (overrides?: Partial<Memory>) =>
    decide({ surface: "context", tools: ["spectre_search"] }, held(overrides), { health: ready });

  test("an unmeasured code edit carries the end-of-work nudge and the rule", () => {
    const decision = decideContext({ mutation: 2, editedCode: new Set(["src/retry.ts"]) });
    expect(decision.verdict.kind).toBe("prose");
    if (decision.verdict.kind !== "prose") throw new Error("expected prose");
    expect(decision.verdict.key).toBe("end-of-work");
    expect(decision.verdict.text).toContain(END_OF_WORK);
    expect(decision.verdict.text).toContain('tools.spectre.ripwire({ action: "check" })');
    expect(decision.verdict.text).toContain(CONTRACT.rule);
    expect(decision.next.search).toBe(true);
  });

  test("a clean tree and a fully measured tree carry the rule alone", () => {
    for (const memory of [
      {},
      {
        mutation: 2,
        editedCode: new Set(["src/retry.ts"]),
        measured: { delta: 1, testGate: 1, coversSession: true },
      },
    ]) {
      const decision = decideContext(memory);
      if (decision.verdict.kind !== "prose") throw new Error("expected prose");
      expect(decision.verdict.key).toBe("rule");
      expect(decision.verdict.text).toBe(contextRule(ready));
    }
  });

  test("a doc edit alone never nudges", () => {
    const decision = decideContext({ mutation: 1, edited: new Set(["README.md"]) });
    if (decision.verdict.kind !== "prose") throw new Error("expected prose");
    expect(decision.verdict.key).toBe("rule");
  });

  test("a half measurement still carries the nudge", () => {
    const decision = decideContext({
      mutation: 2,
      editedCode: new Set(["src/retry.ts"]),
      measured: { delta: 1, coversSession: true },
    });
    if (decision.verdict.kind !== "prose") throw new Error("expected prose");
    expect(decision.verdict.key).toBe("end-of-work");
  });

  test("END_OF_WORK names only the check tool", () => {
    expect(END_OF_WORK).toContain('tools.spectre.ripwire({ action: "check" })');
    expect(END_OF_WORK).not.toContain("--quality-delta");
    expect(END_OF_WORK).not.toContain("--test-gate");
  });
});

describe("decide, the landing passes", () => {
  const code = new Set(["src/retry.ts"]);

  test("a tree with no code edit passes as nothing-edited", () => {
    expect(decideShell("git commit -m land").verdict).toEqual({
      kind: "pass",
      why: "nothing-edited",
    });
    expect(
      decideShell("git commit -m land", { mutation: 1, edited: new Set(["README.md"]) }).verdict,
    ).toEqual({
      kind: "pass",
      why: "nothing-edited",
    });
  });

  test("a spent gate passes the second call", () => {
    expect(
      decideShell("git commit -m land", { mutation: 2, editedCode: code, spent: new Set(["land"]) })
        .verdict,
    ).toEqual({ kind: "pass", why: "gate-spent" });
  });

  test("both measurements fresh passes as measured", () => {
    expect(
      decideShell("git push", {
        mutation: 2,
        editedCode: code,
        measured: { delta: 1, testGate: 1, coversSession: true },
      }).verdict,
    ).toEqual({ kind: "pass", why: "measured" });
  });

  test("a measurement past the last code edit stays fresh", () => {
    expect(
      decideShell("git push", {
        mutation: 2,
        editedCode: code,
        measured: { delta: 3, testGate: 4, coversSession: true },
      }).verdict,
    ).toEqual({ kind: "pass", why: "measured" });
  });

  test("a doc edit after a measurement does not invalidate it", () => {
    expect(
      decideShell("git push", {
        mutation: 3,
        edited: new Set(["src/retry.ts", "README.md"]),
        editedCode: code,
        measured: { delta: 1, testGate: 1, coversSession: true },
      }).verdict,
    ).toEqual({ kind: "pass", why: "measured" });
  });

  test("an absent instrument passes as no-instrument", () => {
    expect(
      decideShell("git commit -m land", { mutation: 3, editedCode: code }, absent).verdict,
    ).toEqual({
      kind: "pass",
      why: "no-instrument",
    });
  });
});

describe("decide, the landing refusal", () => {
  test("code edits with neither measurement refuse and spend the gate", () => {
    const decision = decideShell("git commit -m land", {
      mutation: 2,
      editedCode: new Set(["src/retry.ts", "src/attach.ts"]),
    });
    expect(decision.verdict.kind).toBe("refuse");
    expect(decision.next.spent.has("land")).toBe(true);
  });

  test("a delta alone refuses", () => {
    expect(
      decideShell("git commit -m land", {
        mutation: 2,
        editedCode: new Set(["src/retry.ts"]),
        measured: { delta: 1, coversSession: true },
      }).verdict.kind,
    ).toBe("refuse");
  });

  test("a testGate alone refuses", () => {
    expect(
      decideShell("git commit -m land", {
        mutation: 2,
        editedCode: new Set(["src/retry.ts"]),
        measured: { testGate: 1, coversSession: true },
      }).verdict.kind,
    ).toBe("refuse");
  });

  test("a delta older than the last code edit refuses", () => {
    expect(
      decideShell("git commit -m land", {
        mutation: 3,
        editedCode: new Set(["src/a.ts", "src/b.ts", "src/c.ts"]),
        measured: { delta: 2, testGate: 3, coversSession: true },
      }).verdict.kind,
    ).toBe("refuse");
  });

  test("the message names the check tool and no shell command", () => {
    const decision = decideShell("git commit -m land", {
      mutation: 3,
      edited: new Set(["README.md", "src/retry.ts", "src/attach.ts"]),
      editedCode: new Set(["src/retry.ts", "src/attach.ts"]),
    });
    if (decision.verdict.kind !== "refuse") throw new Error("expected a refusal");
    expect(decision.verdict.message).toContain('tools.spectre.ripwire({ action: "check" })');
    expect(decision.verdict.message).toContain("pass `range` for a branch");
    expect(decision.verdict.message).toContain("advisory");
    expect(decision.verdict.message).not.toContain("--quality-delta");
    expect(decision.verdict.message).not.toContain("--test-gate");
    expect(decision.verdict.message).not.toContain("README.md");
  });
});

describe("landRefusal is deterministic", () => {
  test("it names the check tool and no shell command", () => {
    expect(landRefusal(["b.ts", "a.ts"])).toContain('tools.spectre.ripwire({ action: "check" })');
    expect(landRefusal(["b.ts", "a.ts"])).toContain("pass `range` for a branch");
    expect(landRefusal(["b.ts", "a.ts"])).not.toContain("--quality-delta");
    expect(landRefusal(["b.ts", "a.ts"])).not.toContain("--test-gate");
  });

  test("it does not depend on the path list", () => {
    expect(landRefusal([])).toBe(landRefusal(["b.ts", "a.ts"]));
  });
});

afterEach(cleanupDirs);
const ctx = hostContext();
const memories = memoriesOf(ctx);

const guardOn = (
  assert?: Parameters<typeof captureGuard>[0],
  read?: Parameters<typeof captureGuard>[1],
) => captureGuard(assert, read, ctx);

const readCtx = (
  project: string = PROJECT,
  values?: Parameters<typeof readingContext>[1],
  directory?: string,
  moved?: Parameters<typeof readingContext>[3],
) => {
  Object.assign(ctx as object, readingContext(project, values, directory, moved) as object);
  return ctx;
};

describe("the landing gate on the host", () => {
  test("an edit raises the mutation, a commit refuses once, and the second commit passes", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const name = "ses_land_gate";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, name, "call_land_edit")),
      );
      expect(memories.get(Session.ID.make(name))?.mutation).toBe(1);
      expect(memories.get(Session.ID.make(name))?.editedCode.has("src/retry.ts")).toBe(true);

      const first = await Effect.runPromiseExit(
        callback(toolEvent("shell", { command: "git commit -m land" }, name, "call_land_first")),
      );
      expect(Exit.isFailure(first)).toBe(true);

      const second = toolEvent(
        "shell",
        { command: "git commit -m land" },
        name,
        "call_land_second",
      ) as {
        tool: string;
      };
      await Effect.runPromise(callback(second));
      expect(second.tool).toBe("shell");
      memories.delete(Session.ID.make(name));
    });
  });

  test("a shell pair writes no measurement and the landing refuses", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const name = "ses_land_measured";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, name, "call_land_m_edit")),
      );
      await Effect.runPromise(
        callback(
          toolEvent("shell", { command: "ripwire . --quality-delta" }, name, "call_land_delta"),
        ),
      );
      await Effect.runPromise(
        callback(
          toolEvent(
            "shell",
            { command: "ripwire . --test-gate=src/retry.ts --json" },
            name,
            "call_land_gate",
          ),
        ),
      );
      expect(memories.get(Session.ID.make(name))?.measured).toEqual({ coversSession: false });
      const asked = toolEvent("shell", { command: "git push" }, name, "call_land_push");
      const exit = await Effect.runPromiseExit(callback(asked));
      expect(Exit.isFailure(exit)).toBe(true);
      memories.delete(Session.ID.make(name));
    });
  });

  test("a doc edit and a commit pass the landing gate", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const name = "ses_land_doc";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "README.md" }, name, "call_land_doc_edit")),
      );
      expect(memories.get(Session.ID.make(name))?.mutation).toBe(1);
      expect(memories.get(Session.ID.make(name))?.editedCode.size).toBe(0);
      const commit = toolEvent(
        "shell",
        { command: "git commit -m docs" },
        name,
        "call_land_doc_commit",
      );
      const exit = await Effect.runPromiseExit(callback(commit));
      expect(Exit.isSuccess(exit)).toBe(true);
      memories.delete(Session.ID.make(name));
    });
  });

  test("a shell pair recorded before an edit still refuses at landing", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const name = "ses_land_stale";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, name, "call_land_stale_one")),
      );
      await Effect.runPromise(
        callback(
          toolEvent(
            "shell",
            { command: "ripwire . --quality-delta" },
            name,
            "call_land_stale_delta",
          ),
        ),
      );
      await Effect.runPromise(
        callback(
          toolEvent(
            "shell",
            { command: "ripwire . --test-gate=src/retry.ts --json" },
            name,
            "call_land_stale_aff",
          ),
        ),
      );
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/attach.ts" }, name, "call_land_stale_two")),
      );
      const commit = await Effect.runPromiseExit(
        callback(
          toolEvent("shell", { command: "git commit -m land" }, name, "call_land_stale_commit"),
        ),
      );
      expect(Exit.isFailure(commit)).toBe(true);
      memories.delete(Session.ID.make(name));
    });
  });

  test("a repeated edit invalidates the check's freshness", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--quality-delta"*)
    printf '%s' '<quality-delta baseline="git-HEAD" regressions="0" gating="0" new-symbol="0" at="deadbeef" scope="src/retry.ts"></quality-delta>'
    exit 0
    ;;
  *"--test-gate="*)
    printf '%s' '{"tests_to_run":[]}'
    exit 0
    ;;
esac
exit 1
`);
    await withBinary(bin, async () => {
      const { callback } = await guardOn();
      const shellSession = "ses_land_repeat_shell";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, shellSession, "call_rep_s_1")),
      );
      await Effect.runPromise(
        callback(
          toolEvent(
            "shell",
            { command: "ripwire . --quality-delta && ripwire . --test-gate=src/retry.ts --json" },
            shellSession,
            "call_rep_s_meas",
          ),
        ),
      );
      expect(memories.get(Session.ID.make(shellSession))?.measured).toEqual({
        coversSession: false,
      });

      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, shellSession, "call_rep_s_2")),
      );
      expect(memories.get(Session.ID.make(shellSession))?.editedCode.size).toBe(1);
      expect(memories.get(Session.ID.make(shellSession))?.codeMutation).toBe(2);

      const shellCommit = await Effect.runPromiseExit(
        callback(
          toolEvent(
            "shell",
            { command: "git add . && git commit -m land" },
            shellSession,
            "call_rep_s_commit",
          ),
        ),
      );
      expect(Exit.isFailure(shellCommit)).toBe(true);
      memories.delete(Session.ID.make(shellSession));

      const toolSession = "ses_land_repeat_tool";
      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, toolSession, "call_rep_t_1")),
      );
      await Effect.runPromise(
        ripwire(readCtx(PROJECT, new Map(), dir)).execute(
          { action: "check" },
          toolContext(toolSession),
        ),
      );
      expect(memories.get(Session.ID.make(toolSession))?.measured).toEqual({
        delta: 1,
        testGate: 1,
        coversSession: true,
      });

      await Effect.runPromise(
        callback(toolEvent("edit", { path: "src/retry.ts" }, toolSession, "call_rep_t_2")),
      );
      const toolCommit = await Effect.runPromiseExit(
        callback(
          toolEvent(
            "shell",
            { command: "GIT_CONFIG_COUNT=1 git commit -m land" },
            toolSession,
            "call_rep_t_commit",
          ),
        ),
      );
      expect(Exit.isFailure(toolCommit)).toBe(true);
      memories.delete(Session.ID.make(toolSession));
    });
  });

  test("the refusal depends on the reader", async () => {
    const bin = await makeBin(READY_BIN);
    await withBinary(bin, async () => {
      const enforced = await guardOn();
      await Effect.runPromise(
        enforced.callback(
          toolEvent("edit", { path: "src/retry.ts" }, "ses_land_reader_on", "call_land_on_edit"),
        ),
      );
      const refused = await Effect.runPromiseExit(
        enforced.callback(
          toolEvent(
            "shell",
            { command: "git commit -m land" },
            "ses_land_reader_on",
            "call_land_on",
          ),
        ),
      );
      expect(Exit.isFailure(refused)).toBe(true);

      const absent = await guardOn(undefined, () => undefined);
      const passed = await Effect.runPromiseExit(
        absent.callback(
          toolEvent(
            "shell",
            { command: "git commit -m land" },
            "ses_land_reader_off",
            "call_land_off",
          ),
        ),
      );
      expect(Exit.isSuccess(passed)).toBe(true);
      expect(memories.get(Session.ID.make("ses_land_reader_off"))).toBeUndefined();
      memories.delete(Session.ID.make("ses_land_reader_on"));
    });
  });
});
